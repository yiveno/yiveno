import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { MemoryItem } from '@/core/memory/memory-item'

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  getDeviceSessionMock,
  patchSyncPrefsMock,
  remapOwnerIdMock,
  listAllByOwnerIdMock,
  replaceOwnerItemsMock,
  purgeOwnerLocalDataMock,
  pullRemoteMemoryItemsMock,
  fetchRemoteSyncStatusMock,
  bumpMemoryVaultRevisionMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  getDeviceSessionMock: vi.fn(),
  patchSyncPrefsMock: vi.fn(),
  remapOwnerIdMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  replaceOwnerItemsMock: vi.fn(),
  purgeOwnerLocalDataMock: vi.fn(),
  pullRemoteMemoryItemsMock: vi.fn(),
  fetchRemoteSyncStatusMock: vi.fn(),
  bumpMemoryVaultRevisionMock: vi.fn()
}))

vi.mock('@/infrastructure/storage/memory-vault-revision-storage', () => ({
  bumpMemoryVaultRevision: bumpMemoryVaultRevisionMock
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock,
  clearDeviceSession: vi.fn(),
  setDeviceSession: vi.fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  clearAccountBinding: vi.fn(),
  getAccountBinding: getAccountBindingMock,
  getOrCreateLocalProfile: getOrCreateLocalProfileMock,
  setAccountBinding: vi.fn()
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: vi.fn(async () => ({ enabled: false })),
  patchSyncPrefs: patchSyncPrefsMock
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    remapOwnerId: remapOwnerIdMock,
    listAllByOwnerId: listAllByOwnerIdMock,
    replaceOwnerItems: replaceOwnerItemsMock
  }
}))

vi.mock('@/application/identity/owner-bucket-migration-service', () => ({
  remapOwnerBucket: vi.fn(async () => ({
    remappedItems: 0,
    remappedRegionPreviews: 0,
    remappedPortraitFacts: 0,
    remappedPagePreviews: 0,
    remappedBehaviorStats: 0,
    remappedMemoryNotes: 0,
    remappedMemoryNotesMeta: 0,
    remappedMemoryNoteEmbeddings: 0,
    clearedDreamingDuplicateGroups: 0,
    clearedMemoryLinkStatus: 0,
    remappedMediaRefs: 0,
    remappedMediaBlobs: 0
  }))
}))

vi.mock('@/application/identity/purge-owner-local-data', () => ({
  purgeOwnerLocalData: purgeOwnerLocalDataMock
}))

vi.mock('@/infrastructure/messaging/memory-sync-api-client', () => ({
  fetchRemoteSyncStatus: fetchRemoteSyncStatusMock,
  pullRemoteMemoryItems: pullRemoteMemoryItemsMock,
  pullRemoteMemoryItemsPage: async (...args: unknown[]) => ({
    items: await pullRemoteMemoryItemsMock(...args),
    nextCursor: null,
    hasMore: false
  }),
  replaceRemoteWithLocalItems: vi.fn()
}))

vi.mock('@/infrastructure/auth/auth-validation-timestamp', () => ({
  clearAuthValidationTimestamp: vi.fn()
}))

vi.mock('@/infrastructure/auth/clear-legacy-auth-session', () => ({
  clearLegacyAuthSessionIfNeeded: vi.fn(async () => ({ cleared: false }))
}))

vi.mock('@/infrastructure/browser/website-page', () => ({
  getWebsiteBaseUrl: () => 'https://yiveno.com',
  openWebsiteLoginPage: vi.fn()
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

import { handleSyncReplaceWithRemote } from '@/background/handlers/account-sync-handler'

const accountId = '22222222-2222-4222-8222-222222222222'
const localProfileId = '11111111-1111-4111-8111-111111111111'

function excerpt(id: string, ownerId: string, updatedAt: string, selectedText = 'x'): MemoryItem {
  return {
    id,
    ownerId,
    sourceLocalProfileId: ownerId,
    type: 'text_excerpt',
    payload: {
      selectedText,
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
    updatedAt
  }
}

describe('handleSyncReplaceWithRemote', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId,
      createdAt: '2026-08-01T00:00:00.000Z'
    })
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_' + 't'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      createdAt: '2026-08-01T00:00:00.000Z'
    })
    patchSyncPrefsMock.mockResolvedValue({ enabled: true })
    remapOwnerIdMock.mockResolvedValue(0)
    listAllByOwnerIdMock.mockResolvedValue([])
    replaceOwnerItemsMock.mockImplementation(
      async (_ownerId: string, items: MemoryItem[]) => items.length
    )
    purgeOwnerLocalDataMock.mockResolvedValue({ clearedItemCount: 0 })
    bumpMemoryVaultRevisionMock.mockResolvedValue(1)
  })

  it('云端有数但解析为空 → pull_empty_mismatch，不写本机', async () => {
    pullRemoteMemoryItemsMock.mockResolvedValue([{ id: 'not-a-memory-item' }])
    fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 3, latestUpdatedAt: null })

    const result = await handleSyncReplaceWithRemote()
    expect(result).toEqual({
      ok: false,
      errorCode: 'SYNC_REPLACE_REMOTE_FAILED',
      error: 'pull_empty_mismatch'
    })
    expect(replaceOwnerItemsMock).not.toHaveBeenCalled()
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
    expect(bumpMemoryVaultRevisionMock).not.toHaveBeenCalled()
  })

  it('原始条数多于解析条数 → pull_parse_dropped，不写本机', async () => {
    const good = excerpt(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      accountId,
      '2026-02-01T00:00:00.000Z'
    )
    pullRemoteMemoryItemsMock.mockResolvedValue([good, { id: 'broken' }])
    fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 2, latestUpdatedAt: null })

    const result = await handleSyncReplaceWithRemote()
    expect(result).toEqual({
      ok: false,
      errorCode: 'SYNC_REPLACE_REMOTE_FAILED',
      error: 'pull_parse_dropped:1'
    })
    expect(replaceOwnerItemsMock).not.toHaveBeenCalled()
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
    expect(bumpMemoryVaultRevisionMock).not.toHaveBeenCalled()
  })

  it('正常并集拉回且 lastPulledAt 等于云端同步面最大 updatedAt', async () => {
    const localId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const remoteOlderId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    const remoteNewerId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    const olderAt = '2026-02-01T00:00:00.000Z'
    const newerAt = '2026-03-15T12:00:00.000Z'
    const localOnly = excerpt(localId, accountId, '2026-02-10T00:00:00.000Z', 'local-only')
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) {
        return []
      }
      return [localOnly]
    })
    pullRemoteMemoryItemsMock.mockResolvedValue([
      excerpt(remoteOlderId, accountId, olderAt, 'remote-old'),
      excerpt(remoteNewerId, accountId, newerAt, 'remote-new')
    ])
    fetchRemoteSyncStatusMock.mockResolvedValue({
      remoteCount: 2,
      latestUpdatedAt: newerAt
    })

    const result = await handleSyncReplaceWithRemote()
    expect(result).toEqual({ ok: true, written: 3 })
    expect(purgeOwnerLocalDataMock).toHaveBeenCalledWith(localProfileId, {
      clearGlobalPrivacyCaches: false
    })
    expect(replaceOwnerItemsMock).toHaveBeenCalledTimes(1)
    const mergedArg = replaceOwnerItemsMock.mock.calls[0]?.[1] as MemoryItem[]
    expect(mergedArg).toHaveLength(3)
    expect(new Set(mergedArg.map(item => item.id))).toEqual(
      new Set([localId, remoteOlderId, remoteNewerId])
    )
    expect(patchSyncPrefsMock).toHaveBeenCalledWith({
      enabled: true,
      lastPulledAt: newerAt
    })
    expect(bumpMemoryVaultRevisionMock).toHaveBeenCalledOnce()
  })

  it('云端空 → 成功，启用同步且推进 lastPulledAt / lastPushedAt', async () => {
    const before = Date.now()
    pullRemoteMemoryItemsMock.mockResolvedValue([])
    fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 0, latestUpdatedAt: null })

    const result = await handleSyncReplaceWithRemote()
    const after = Date.now()
    expect(result).toEqual({ ok: true, written: 0 })
    expect(purgeOwnerLocalDataMock).toHaveBeenCalledWith(localProfileId, {
      clearGlobalPrivacyCaches: false
    })
    expect(replaceOwnerItemsMock).toHaveBeenCalledTimes(1)
    expect(patchSyncPrefsMock).toHaveBeenCalledTimes(1)
    const prefsArg = patchSyncPrefsMock.mock.calls[0]?.[0] as {
      enabled: boolean
      lastPulledAt: string
      lastPushedAt: string
    }
    expect(prefsArg.enabled).toBe(true)
    const pulledMs = Date.parse(prefsArg.lastPulledAt)
    const pushedMs = Date.parse(prefsArg.lastPushedAt)
    expect(pulledMs).toBeGreaterThanOrEqual(before)
    expect(pulledMs).toBeLessThanOrEqual(after)
    expect(pushedMs).toBeGreaterThanOrEqual(before)
    expect(pushedMs).toBeLessThanOrEqual(after)
    expect(bumpMemoryVaultRevisionMock).toHaveBeenCalledOnce()
  })

  it('本机空云端有数 → 拉回后推进 lastPushedAt（出站为空）', async () => {
    const remoteAt = '2026-03-15T12:00:00.000Z'
    const remoteId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    const before = Date.now()
    pullRemoteMemoryItemsMock.mockResolvedValue([excerpt(remoteId, accountId, remoteAt)])
    fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 1, latestUpdatedAt: remoteAt })

    const result = await handleSyncReplaceWithRemote()
    const after = Date.now()
    expect(result).toEqual({ ok: true, written: 1 })
    const prefsArg = patchSyncPrefsMock.mock.calls[0]?.[0] as {
      enabled: boolean
      lastPulledAt: string
      lastPushedAt: string
    }
    expect(prefsArg).toMatchObject({
      enabled: true,
      lastPulledAt: remoteAt
    })
    const pushedMs = Date.parse(prefsArg.lastPushedAt)
    expect(pushedMs).toBeGreaterThanOrEqual(before)
    expect(pushedMs).toBeLessThanOrEqual(after)
    expect(bumpMemoryVaultRevisionMock).toHaveBeenCalledOnce()
  })

  it('localProfile 有 pending 摘录时不 remap、不清空桶', async () => {
    const pending = excerpt(
      'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      localProfileId,
      '2026-02-01T00:00:00.000Z',
      'pending-local'
    )
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) {
        return [pending]
      }
      return []
    })
    pullRemoteMemoryItemsMock.mockResolvedValue([])
    fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 0, latestUpdatedAt: null })

    const result = await handleSyncReplaceWithRemote()
    expect(result).toEqual({ ok: true, written: 0 })
    expect(remapOwnerIdMock).not.toHaveBeenCalled()
    expect(purgeOwnerLocalDataMock).not.toHaveBeenCalledWith(localProfileId, {
      clearGlobalPrivacyCaches: false
    })
  })
})
