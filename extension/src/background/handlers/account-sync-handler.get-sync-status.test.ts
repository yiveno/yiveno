/**
 * GET_SYNC_STATUS：pendingPushCount / localSyncableCount 口径。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  getSyncPrefsMock,
  getPrivacyPrefsMock,
  getDeviceSessionMock,
  listAllByOwnerIdMock,
  listByOwnerUpdatedAfterMock,
  countByOwnerIdMock,
  fetchRemoteSyncStatusMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  getSyncPrefsMock: vi.fn(),
  getPrivacyPrefsMock: vi.fn(),
  getDeviceSessionMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  listByOwnerUpdatedAfterMock: vi.fn(),
  countByOwnerIdMock: vi.fn(),
  fetchRemoteSyncStatusMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock,
  getOrCreateLocalProfile: getOrCreateLocalProfileMock,
  setAccountBinding: vi.fn(),
  clearAccountBinding: vi.fn()
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: getSyncPrefsMock,
  patchSyncPrefs: vi.fn()
}))

vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  getPrivacyPrefs: getPrivacyPrefsMock
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock,
  setDeviceSession: vi.fn(),
  clearDeviceSession: vi.fn()
}))

vi.mock('@/infrastructure/identity/auth-session-service', () => ({
  getAuthSession: vi.fn(async () => null),
  setAuthSession: vi.fn(),
  clearAuthSession: vi.fn()
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    listAllByOwnerId: listAllByOwnerIdMock,
    listByOwnerUpdatedAfter: listByOwnerUpdatedAfterMock,
    countByOwnerId: countByOwnerIdMock
  }
}))

vi.mock('@/infrastructure/messaging/memory-sync-api-client', () => ({
  fetchRemoteSyncStatus: fetchRemoteSyncStatusMock,
  pullRemoteMemoryItems: vi.fn(),
  pushRemoteMemoryItems: vi.fn(),
  replaceRemoteWithLocalItems: vi.fn()
}))

vi.mock('@/infrastructure/auth/extension-uninstall-url', () => ({
  clearExtensionUninstallRevoke: vi.fn(),
  registerExtensionUninstallRevoke: vi.fn()
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

import { handleGetSyncStatus } from '@/background/handlers/account-sync-handler'
import type { MemoryItem } from '@/core/memory/memory-item'

const accountId = '22222222-2222-4222-8222-222222222222'
const localProfileId = '11111111-1111-4111-8111-111111111111'

function excerpt(id: string, ownerId: string, updatedAt: string): MemoryItem {
  return {
    id,
    ownerId,
    sourceLocalProfileId: ownerId,
    type: 'text_excerpt',
    payload: {
      selectedText: 'x',
      sourceUrl: 'https://example.com/p',
      pageTitle: 't',
      domain: 'example.com'
    },
    clues: {
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    deletedAt: null
  }
}

function bookmark(id: string, ownerId: string, updatedAt: string): MemoryItem {
  return {
    id,
    ownerId,
    sourceLocalProfileId: ownerId,
    type: 'bookmark',
    payload: {
      title: 't',
      url: 'https://example.com/b',
      domain: 'example.com',
      chromeBookmarkId: '1'
    },
    clues: {
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    deletedAt: null
  }
}

/** 按 listAll 结果驱动 count / 增量，模拟仓库口径。 */
function wireOwnerListMocks(
  listImpl: (ownerId: string) => MemoryItem[] | Promise<MemoryItem[]>
): void {
  listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => listImpl(ownerId))
  countByOwnerIdMock.mockImplementation(
    async (ownerId: string, options: { type?: string } = {}) => {
      const items = await listImpl(ownerId)
      if (options.type) {
        return items.filter(item => item.type === options.type).length
      }
      return items.length
    }
  )
  listByOwnerUpdatedAfterMock.mockImplementation(async (ownerId: string, after: string) => {
    const items = await listImpl(ownerId)
    return items.filter(item => item.updatedAt > after)
  })
}

describe('handleGetSyncStatus · pendingPushCount / localSyncableCount', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('chrome', { runtime: { id: 'ext-sync-status' } })
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId,
      createdAt: '2026-01-01T00:00:00.000Z',
      schemaVersion: 1
    })
    getPrivacyPrefsMock.mockResolvedValue({ noticeAckedVersion: 4 })
    getSyncPrefsMock.mockResolvedValue({
      enabled: false,
      lastPushedAt: '2026-02-01T12:00:00.000Z'
    })
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_' + 'a'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      isAnonymous: false,
      createdAt: '2026-01-01T00:00:00.000Z'
    })
    fetchRemoteSyncStatusMock.mockResolvedValue({
      remoteCount: 0,
      latestUpdatedAt: null
    })
  })

  it('书签不计入 pendingPushCount 与 localSyncableCount', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    wireOwnerListMocks(ownerId => {
      if (ownerId === accountId) {
        return [
          bookmark('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', accountId, '2026-03-01T00:00:00.000Z'),
          excerpt('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', accountId, '2026-03-01T00:00:00.000Z')
        ]
      }
      return []
    })

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pendingPushCount).toBe(1)
    expect(result.localSyncableCount).toBe(1)
    expect(result.localCount).toBe(2)
    expect(listByOwnerUpdatedAfterMock).toHaveBeenCalledWith(accountId, '2026-02-01T12:00:00.000Z')
  })

  it('updatedAt 晚于 lastPushedAt 的更新计入 pendingPushCount', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    wireOwnerListMocks(ownerId => {
      if (ownerId === accountId) {
        return [
          excerpt('11111111-1111-4111-8111-111111111111', accountId, '2026-02-01T00:00:00.000Z'),
          excerpt('22222222-2222-4222-8222-222222222222', accountId, '2026-02-01T12:00:01.000Z')
        ]
      }
      return []
    })

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pendingPushCount).toBe(1)
    expect(result.localSyncableCount).toBe(2)
  })

  it('软删不计：count / 增量默认不含软删行', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    wireOwnerListMocks(() => [])

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pendingPushCount).toBe(0)
    expect(result.localSyncableCount).toBe(0)
    expect(listByOwnerUpdatedAfterMock).toHaveBeenCalledWith(accountId, '2026-02-01T12:00:00.000Z')
    expect(listAllByOwnerIdMock).not.toHaveBeenCalled()
  })

  it('无水位时 pending 回退全量 listAllByOwnerId', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    getSyncPrefsMock.mockResolvedValue({ enabled: false })
    wireOwnerListMocks(ownerId => {
      if (ownerId === accountId) {
        return [
          excerpt('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', accountId, '2026-03-01T00:00:00.000Z')
        ]
      }
      return []
    })

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.pendingPushCount).toBe(1)
    expect(listAllByOwnerIdMock).toHaveBeenCalledWith(accountId)
    expect(listByOwnerUpdatedAfterMock).not.toHaveBeenCalled()
  })

  it('localProfile 桶摘录计入 localSyncableCount 不计入 pendingPushCount', async () => {
    getAccountBindingMock.mockResolvedValue({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
    wireOwnerListMocks(ownerId => {
      if (ownerId === accountId) {
        return [
          excerpt('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', accountId, '2026-01-01T00:00:00.000Z')
        ]
      }
      if (ownerId === localProfileId) {
        return [
          excerpt(
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
            localProfileId,
            '2026-03-01T00:00:00.000Z'
          )
        ]
      }
      return []
    })

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    // 账号桶摘录早于水位 → pending 0；localProfile 摘录仍进 localSyncable
    expect(result.pendingPushCount).toBe(0)
    expect(result.localSyncableCount).toBe(2)
  })

  it('未登录：pendingPushCount=0，localSyncableCount 计 localProfile 摘录', async () => {
    getAccountBindingMock.mockResolvedValue(null)
    wireOwnerListMocks(() => [
      excerpt('cccccccc-cccc-4ccc-8ccc-cccccccccccc', localProfileId, '2026-03-01T00:00:00.000Z'),
      bookmark('dddddddd-dddd-4ddd-8ddd-dddddddddddd', localProfileId, '2026-03-01T00:00:00.000Z')
    ])

    const result = await handleGetSyncStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.signedIn).toBe(false)
    expect(result.pendingPushCount).toBe(0)
    expect(result.localSyncableCount).toBe(1)
  })
})
