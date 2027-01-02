/**
 * 云端拉回写 IDB 后须 bumpMemoryVaultRevision（merge / 增量 putMany）。
 * replace-with-remote 覆盖见 replace-remote.test.ts。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { MemoryItem } from '@/core/memory/memory-item'
import { PRIVACY_NOTICE_VERSION } from '@/core/identity/privacy-prefs'

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  getDeviceSessionMock,
  getPrivacyPrefsMock,
  getSyncPrefsMock,
  patchSyncPrefsMock,
  listAllByOwnerIdMock,
  listByOwnerUpdatedAfterMock,
  replaceOwnerItemsMock,
  putManyMock,
  getByIdMock,
  pullRemoteMemoryItemsMock,
  pushRemoteMemoryItemsMock,
  fetchRemoteSyncStatusMock,
  replaceRemoteWithLocalItemsMock,
  bumpMemoryVaultRevisionMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  getDeviceSessionMock: vi.fn(),
  getPrivacyPrefsMock: vi.fn(),
  getSyncPrefsMock: vi.fn(),
  patchSyncPrefsMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  listByOwnerUpdatedAfterMock: vi.fn(),
  replaceOwnerItemsMock: vi.fn(),
  putManyMock: vi.fn(),
  getByIdMock: vi.fn(),
  pullRemoteMemoryItemsMock: vi.fn(),
  pushRemoteMemoryItemsMock: vi.fn(),
  fetchRemoteSyncStatusMock: vi.fn(),
  replaceRemoteWithLocalItemsMock: vi.fn(),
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
  getSyncPrefs: getSyncPrefsMock,
  patchSyncPrefs: patchSyncPrefsMock,
  setSyncPrefs: vi.fn(),
  resetSyncPrefsToDefault: vi.fn(async () => ({ enabled: false }))
}))

vi.mock('@/infrastructure/identity/sync-runtime-service', () => ({
  getSyncRuntime: vi.fn(async () => ({ state: 'idle' as const })),
  patchSyncRuntime: vi.fn(async (patch: Record<string, unknown>) => ({
    state: 'idle' as const,
    ...patch
  })),
  settleSyncRuntimeSuccess: vi.fn(async () => ({
    state: 'idle' as const,
    lastCompletedAt: new Date().toISOString()
  })),
  setSyncRuntime: vi.fn(),
  resetSyncRuntimeToDefault: vi.fn(async () => ({ state: 'idle' as const })),
  watchSyncRuntimeStorage: vi.fn(() => () => undefined)
}))

vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  getPrivacyPrefs: getPrivacyPrefsMock
}))

vi.mock('@/infrastructure/identity/subscription-service', () => ({
  clearSubscriptionSnapshot: vi.fn(),
  isProActiveFromSnapshot: vi.fn(async () => true),
  refreshSubscriptionSnapshot: vi.fn()
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    remapOwnerId: vi.fn(async () => 0),
    listAllByOwnerId: listAllByOwnerIdMock,
    listByOwnerUpdatedAfter: listByOwnerUpdatedAfterMock,
    aggregateOwnerSyncCounts: vi.fn(async () => ({
      total: 0,
      syncable: 0,
      pendingPush: 0,
      bookmarkNote: 0
    })),
    replaceOwnerItems: replaceOwnerItemsMock,
    putMany: putManyMock,
    getById: getByIdMock
  }
}))

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    listDistinctOwnerIds: vi.fn(async () => []),
    countByOwner: vi.fn(async () => 0),
    getForSync: vi.fn(async () => null)
  }
}))

vi.mock('@/infrastructure/indexeddb/bookmark-note-annotation-repository', () => ({
  bookmarkNoteAnnotationRepository: {
    listByOwner: vi.fn(async () => [])
  }
}))

vi.mock('@/infrastructure/indexeddb/note-entry-repository', () => ({
  noteEntryRepository: {
    listByOwner: vi.fn(async () => [])
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-media-repository', () => ({
  memoryMediaRepository: {
    countDistinctReadySha256ForItems: vi.fn(async () => 0)
  }
}))

vi.mock('@/application/identity/orphan-owner-buckets', () => ({
  summarizeOrphanOwnerBuckets: vi.fn(async () => ({
    orphanBucketCount: 0,
    orphanActiveCount: 0,
    orphanTotalCount: 0,
    orphanOwnerIds: []
  }))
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
    remappedMediaBlobs: 0,
    remappedUserPreferences: 0,
    remappedBookmarkNoteAnnotations: 0
  }))
}))

vi.mock('@/application/identity/purge-owner-local-data', () => ({
  purgeOwnerLocalData: vi.fn(async () => ({ clearedItemCount: 0 }))
}))

vi.mock('@/application/sync/preference-asset-sync', () => ({
  alignPreferenceAssets: vi.fn(async () => ({ ok: true })),
  runIncrementalPreferenceAssetSync: vi.fn(async () => ({ ok: true })),
  hasAssetPrivacyAck: vi.fn(async () => true)
}))

vi.mock('@/application/memory/ensure-memory-embedding-maintenance', () => ({
  scheduleEmbeddingMaintenanceAfterCloudPull: vi.fn()
}))

vi.mock('@/infrastructure/messaging/memory-sync-api-client', () => ({
  fetchRemoteSyncStatus: fetchRemoteSyncStatusMock,
  pullRemoteMemoryItems: pullRemoteMemoryItemsMock,
  pullRemoteMemoryItemsPage: async (...args: unknown[]) => ({
    items: await pullRemoteMemoryItemsMock(...args),
    nextCursor: null,
    hasMore: false
  }),
  pushRemoteMemoryItems: pushRemoteMemoryItemsMock,
  replaceRemoteWithLocalItems: replaceRemoteWithLocalItemsMock,
  pullRemoteSyncAssets: vi.fn(async () => ({ preference: null, bookmarkNotes: [] })),
  pushRemoteSyncAssets: vi.fn(async () => ({
    written: { writtenPreferences: 0, writtenBookmarkNotes: 0 }
  }))
}))

vi.mock('@/infrastructure/messaging/memory-sync-push-resilient', async () => {
  const actual = await vi.importActual<
    typeof import('@/infrastructure/messaging/memory-sync-push-resilient')
  >('@/infrastructure/messaging/memory-sync-push-resilient')
  return {
    ...actual,
    pushRemoteMemoryItemsResilient: async (
      accessToken: string,
      items: unknown[],
      options?: unknown
    ) => {
      const result = (await pushRemoteMemoryItemsMock(accessToken, items, options)) as {
        written: number
      }
      return {
        written: result.written,
        pushedItems: [...(items as object[])],
        isolated: []
      }
    }
  }
})

vi.mock('@/infrastructure/browser/browser-online', () => ({
  readBrowserOnline: () => true
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

import {
  handleIncrementalMemorySync,
  handleSyncMergeLocalAndRemote
} from '@/background/handlers/account-sync-handler'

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

describe('云端拉回写 IDB 后 bump 库修订', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('chrome', { runtime: { id: 'ext-pull-vault-revision' } })
    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId,
      createdAt: '2026-08-01T00:00:00.000Z',
      schemaVersion: 1
    })
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_' + 'a'.repeat(64),
      deviceId: '33333333-3333-4333-8333-333333333333',
      userId: accountId,
      createdAt: '2026-08-01T00:00:00.000Z'
    })
    getPrivacyPrefsMock.mockResolvedValue({ noticeAckedVersion: PRIVACY_NOTICE_VERSION })
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      lastPulledAt: '2026-01-01T00:00:00.000Z',
      lastPushedAt: '2026-01-01T00:00:00.000Z'
    })
    patchSyncPrefsMock.mockImplementation(async patch => ({
      enabled: true,
      ...patch
    }))
    listAllByOwnerIdMock.mockResolvedValue([])
    listByOwnerUpdatedAfterMock.mockResolvedValue([])
    replaceOwnerItemsMock.mockImplementation(
      async (_ownerId: string, items: MemoryItem[]) => items.length
    )
    putManyMock.mockResolvedValue(undefined)
    getByIdMock.mockResolvedValue(null)
    replaceRemoteWithLocalItemsMock.mockResolvedValue({ backupId: 'bak-1' })
    pushRemoteMemoryItemsMock.mockResolvedValue({ written: 0 })
    fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 0, latestUpdatedAt: null })
    bumpMemoryVaultRevisionMock.mockResolvedValue(1)
  })

  it('双边合并 putMany 后 bump', async () => {
    const localItem = excerpt(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      accountId,
      '2026-02-01T00:00:00.000Z',
      'local'
    )
    const remoteItem = excerpt(
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      accountId,
      '2026-03-01T00:00:00.000Z',
      'remote'
    )
    listAllByOwnerIdMock.mockResolvedValue([localItem])
    pullRemoteMemoryItemsMock.mockResolvedValue([remoteItem])
    fetchRemoteSyncStatusMock.mockResolvedValue({
      remoteCount: 1,
      latestUpdatedAt: '2026-03-01T00:00:00.000Z'
    })

    const result = await handleSyncMergeLocalAndRemote()
    expect(result.ok).toBe(true)
    expect(putManyMock).toHaveBeenCalledOnce()
    expect(replaceOwnerItemsMock).not.toHaveBeenCalled()
    expect(bumpMemoryVaultRevisionMock).toHaveBeenCalledOnce()
  })

  it('增量 putMany 有本机变化时 bump', async () => {
    const localOlder = excerpt(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      accountId,
      '2026-02-01T00:00:00.000Z',
      'old'
    )
    const remoteNewer = excerpt(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      accountId,
      '2026-03-01T00:00:00.000Z',
      'new'
    )
    listByOwnerUpdatedAfterMock.mockResolvedValue([])
    getByIdMock.mockResolvedValue(localOlder)
    pullRemoteMemoryItemsMock.mockResolvedValue([remoteNewer])
    fetchRemoteSyncStatusMock.mockResolvedValue({
      remoteCount: 1,
      latestUpdatedAt: '2026-03-01T00:00:00.000Z'
    })

    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(true)
    expect(putManyMock).toHaveBeenCalledOnce()
    expect(bumpMemoryVaultRevisionMock).toHaveBeenCalledOnce()
  })

  it('增量无本机变化时不 bump', async () => {
    const same = excerpt(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      accountId,
      '2026-02-01T00:00:00.000Z',
      'same'
    )
    listByOwnerUpdatedAfterMock.mockResolvedValue([])
    getByIdMock.mockResolvedValue(same)
    pullRemoteMemoryItemsMock.mockResolvedValue([same])
    fetchRemoteSyncStatusMock.mockResolvedValue({
      remoteCount: 1,
      latestUpdatedAt: '2026-02-01T00:00:00.000Z'
    })

    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(true)
    expect(putManyMock).not.toHaveBeenCalled()
    expect(bumpMemoryVaultRevisionMock).not.toHaveBeenCalled()
  })
})
