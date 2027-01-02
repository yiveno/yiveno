/**
 * P0-13：退登 flush 走 pull 合并再 push，保留云端他端条目，禁止 replace 缩容。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getDeviceSessionMock,
  getSyncPrefsMock,
  patchSyncPrefsMock,
  listAllByOwnerIdMock,
  putManyMock,
  pullRemoteMemoryItemsMock,
  pushRemoteMemoryItemsMock,
  replaceRemoteWithLocalItemsMock,
  runIncrementalPreferenceAssetSyncMock
} = vi.hoisted(() => ({
  getDeviceSessionMock: vi.fn(),
  getSyncPrefsMock: vi.fn(),
  patchSyncPrefsMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  putManyMock: vi.fn(),
  pullRemoteMemoryItemsMock: vi.fn(),
  pushRemoteMemoryItemsMock: vi.fn(),
  replaceRemoteWithLocalItemsMock: vi.fn(),
  runIncrementalPreferenceAssetSyncMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: getSyncPrefsMock,
  patchSyncPrefs: patchSyncPrefsMock
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    listAllByOwnerId: listAllByOwnerIdMock,
    putMany: putManyMock
  }
}))

vi.mock('@/infrastructure/messaging/memory-sync-api-client', () => ({
  pullRemoteMemoryItems: pullRemoteMemoryItemsMock,
  pullRemoteMemoryItemsPage: async (...args: unknown[]) => ({
    items: await pullRemoteMemoryItemsMock(...args),
    nextCursor: null,
    hasMore: false
  }),
  pushRemoteMemoryItems: pushRemoteMemoryItemsMock,
  replaceRemoteWithLocalItems: replaceRemoteWithLocalItemsMock
}))

vi.mock('@/application/sync/preference-asset-sync', () => ({
  runIncrementalPreferenceAssetSync: runIncrementalPreferenceAssetSyncMock
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

import { flushAccountExcerptsToCloud } from '@/application/auth/flush-account-excerpts-to-cloud'
import type { MemoryItem } from '@/core/memory/memory-item'

const accountId = '22222222-2222-4222-8222-222222222222'

function excerpt(idSuffix: string, updatedAt: string, selectedText: string): MemoryItem {
  return {
    id: `00000000-0000-4000-8000-${idSuffix}`,
    ownerId: accountId,
    sourceLocalProfileId: accountId,
    type: 'text_excerpt',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    clues: {
      keywords: [],
      entities: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0,
      tags: []
    },
    payload: {
      selectedText,
      sourceUrl: 'https://example.com',
      pageTitle: 't',
      domain: 'example.com'
    }
  }
}

describe('flushAccountExcerptsToCloud · P0-13', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_' + 'a'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      createdAt: '2026-01-01T00:00:00.000Z'
    })
    getSyncPrefsMock.mockResolvedValue({ enabled: true })
    patchSyncPrefsMock.mockImplementation(async patch => ({ enabled: true, ...patch }))
    putManyMock.mockResolvedValue(undefined)
    runIncrementalPreferenceAssetSyncMock.mockResolvedValue({ ok: true })
    pushRemoteMemoryItemsMock.mockImplementation(async (_token: string, items: MemoryItem[]) => ({
      written: items.length
    }))
  })

  it('云端 10 条 + 本机 2 条 → push 并集 12，不调用 replace', async () => {
    const remote = Array.from({ length: 10 }, (_, i) =>
      excerpt(
        String(i + 1).padStart(12, '0'),
        `2026-02-01T00:00:${String(i).padStart(2, '0')}.000Z`,
        `r${i}`
      )
    )
    const localOnly = [
      excerpt('000000000101', '2026-02-02T00:00:00.000Z', 'l1'),
      excerpt('000000000102', '2026-02-02T01:00:00.000Z', 'l2')
    ]
    listAllByOwnerIdMock.mockResolvedValue(localOnly)
    pullRemoteMemoryItemsMock.mockResolvedValue(remote)

    const written = await flushAccountExcerptsToCloud(accountId)
    expect(written).toBe(12)
    expect(replaceRemoteWithLocalItemsMock).not.toHaveBeenCalled()
    expect(pushRemoteMemoryItemsMock).toHaveBeenCalledOnce()
    const pushed = pushRemoteMemoryItemsMock.mock.calls[0]?.[1] as MemoryItem[]
    expect(pushed).toHaveLength(12)
    expect(new Set(pushed.map(i => i.id)).size).toBe(12)
    expect(runIncrementalPreferenceAssetSyncMock).toHaveBeenCalledOnce()
  })
})
