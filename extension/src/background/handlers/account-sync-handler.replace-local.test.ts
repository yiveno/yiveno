import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  getDeviceSessionMock,
  patchSyncPrefsMock,
  remapOwnerIdMock,
  listAllByOwnerIdMock,
  replaceRemoteWithLocalItemsMock,
  fetchRemoteSyncStatusMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  getDeviceSessionMock: vi.fn(),
  patchSyncPrefsMock: vi.fn(),
  remapOwnerIdMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  replaceRemoteWithLocalItemsMock: vi.fn(),
  fetchRemoteSyncStatusMock: vi.fn()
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
    replaceOwnerItems: vi.fn()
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

vi.mock('@/infrastructure/messaging/memory-sync-api-client', () => ({
  fetchRemoteSyncStatus: fetchRemoteSyncStatusMock,
  pullRemoteMemoryItems: vi.fn(),
  pullRemoteMemoryItemsPage: vi.fn(async () => ({ items: [], nextCursor: null, hasMore: false })),
  replaceRemoteWithLocalItems: replaceRemoteWithLocalItemsMock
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

import { handleSyncReplaceWithLocal } from '@/background/handlers/account-sync-handler'

const accountId = '22222222-2222-4222-8222-222222222222'
const localProfileId = '11111111-1111-4111-8111-111111111111'

describe('handleSyncReplaceWithLocal', () => {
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
  })

  it('本机有摘录时覆盖云端（出站仅摘录 · ADR-017）', async () => {
    const items = [
      { id: 'a', ownerId: accountId, type: 'text_excerpt' },
      { id: 'b', ownerId: accountId, type: 'bookmark' }
    ]
    listAllByOwnerIdMock.mockResolvedValue(items)
    replaceRemoteWithLocalItemsMock.mockResolvedValue({ written: 1, backupId: 'bak' })
    fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 1, latestUpdatedAt: null })

    const result = await handleSyncReplaceWithLocal()
    expect(result).toEqual({ ok: true, written: 1, backupId: 'bak' })
    expect(replaceRemoteWithLocalItemsMock).toHaveBeenCalledWith(
      'ydt_' + 't'.repeat(64),
      [{ id: 'a', ownerId: accountId, type: 'text_excerpt' }],
      {}
    )
    expect(fetchRemoteSyncStatusMock).toHaveBeenCalledTimes(2)
  })

  it('本机仅书签（无同步面）且云端有数 → SYNC_REPLACE_LOCAL_EMPTY', async () => {
    listAllByOwnerIdMock.mockResolvedValue([{ id: 'b', ownerId: accountId, type: 'bookmark' }])
    fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 3, latestUpdatedAt: null })

    const result = await handleSyncReplaceWithLocal()
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errorCode).toBe('SYNC_REPLACE_LOCAL_EMPTY')
    }
    expect(replaceRemoteWithLocalItemsMock).not.toHaveBeenCalled()
  })

  it('本机空且云端有数 → SYNC_REPLACE_LOCAL_EMPTY', async () => {
    listAllByOwnerIdMock.mockResolvedValue([])
    fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 3, latestUpdatedAt: null })

    const result = await handleSyncReplaceWithLocal()
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errorCode).toBe('SYNC_REPLACE_LOCAL_EMPTY')
    }
    expect(replaceRemoteWithLocalItemsMock).not.toHaveBeenCalled()
  })

  it('本机空且云端空 → 跳过写云仍成功', async () => {
    listAllByOwnerIdMock.mockResolvedValue([])
    fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 0, latestUpdatedAt: null })

    const result = await handleSyncReplaceWithLocal()
    expect(result).toEqual({ ok: true, written: 0, backupId: '' })
    expect(replaceRemoteWithLocalItemsMock).not.toHaveBeenCalled()
    expect(patchSyncPrefsMock).toHaveBeenCalledWith({ enabled: true })
  })

  it('P1-1：replace 前云端条数漂移 → 拒绝缩量 replace', async () => {
    listAllByOwnerIdMock.mockResolvedValue([{ id: 'a', ownerId: accountId, type: 'text_excerpt' }])
    fetchRemoteSyncStatusMock
      .mockResolvedValueOnce({ remoteCount: 5, latestUpdatedAt: null })
      .mockResolvedValueOnce({ remoteCount: 6, latestUpdatedAt: null })
    const result = await handleSyncReplaceWithLocal()
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errorCode).toBe('SYNC_REPLACE_LOCAL_FAILED')
      expect(result.error).toBe('remote_count_raced')
    }
    expect(replaceRemoteWithLocalItemsMock).not.toHaveBeenCalled()
  })

  it('Worker 返回 empty_local_replace_denied → 映射为空库错误码', async () => {
    listAllByOwnerIdMock.mockResolvedValue([{ id: 'race', type: 'text_excerpt' }])
    replaceRemoteWithLocalItemsMock.mockRejectedValue(new Error('empty_local_replace_denied'))

    const result = await handleSyncReplaceWithLocal()
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errorCode).toBe('SYNC_REPLACE_LOCAL_EMPTY')
    }
  })
})
