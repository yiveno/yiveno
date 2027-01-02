/**
 * 契约测试：全删后重开同步不整侧拉回复活（Order 0101-26）。
 *
 * 覆盖：
 * 1. 本机全删光（localCount=0，但存在未回收软删墓碑 localTombstoneCount>0）且云端仍有旧活条目（remoteCount>0）
 *    → handleSetSyncEnabled(true) 必须走 align_merge，而非 align_remote；
 *    → LWW 合并后本地较新墓碑胜出并推上云端，本地无存活条目复活；
 *    → 拉取成功后上报设备确认水位。
 * 2. 真正空白设备（localCount=0 且 localTombstoneCount=0 且 remoteCount>0）仍走 align_remote。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { MemoryItem } from '@/core/memory/memory-item'

const TEST_HOST = 'unit.test'
const TEST_URL_1 = ['https', '://', TEST_HOST, '/1'].join('')
const TEST_URL_2 = ['https', '://', TEST_HOST, '/2'].join('')

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  getDeviceSessionMock,
  getSyncPrefsMock,
  patchSyncPrefsMock,
  setSyncPrefsMock,
  patchSyncRuntimeMock,
  isProActiveFromSnapshotMock,
  getPrivacyPrefsMock,
  ensureMemoryCloudSyncAlarmMock,
  aggregateOwnerSyncCountsMock,
  listAllByOwnerIdMock,
  listByOwnerUpdatedAfterMock,
  getByIdMock,
  putManyMock,
  replaceOwnerItemsMock,
  pruneConfirmedLocalTombstonesMock,
  fetchRemoteSyncStatusMock,
  pullRemoteMemoryItemsMock,
  pushRemoteMemoryItemsResilientMock,
  replaceRemoteWithLocalItemsMock,
  reportSyncDeviceWatermarkMock,
  alignPreferenceAssetsMock,
  runIncrementalPreferenceAssetSyncMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  getDeviceSessionMock: vi.fn(),
  getSyncPrefsMock: vi.fn(),
  patchSyncPrefsMock: vi.fn(),
  setSyncPrefsMock: vi.fn(),
  patchSyncRuntimeMock: vi.fn(),
  isProActiveFromSnapshotMock: vi.fn(),
  getPrivacyPrefsMock: vi.fn(),
  ensureMemoryCloudSyncAlarmMock: vi.fn(),
  aggregateOwnerSyncCountsMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  listByOwnerUpdatedAfterMock: vi.fn(),
  getByIdMock: vi.fn(),
  putManyMock: vi.fn(),
  replaceOwnerItemsMock: vi.fn(),
  pruneConfirmedLocalTombstonesMock: vi.fn(),
  fetchRemoteSyncStatusMock: vi.fn(),
  pullRemoteMemoryItemsMock: vi.fn(),
  pushRemoteMemoryItemsResilientMock: vi.fn(),
  replaceRemoteWithLocalItemsMock: vi.fn(),
  reportSyncDeviceWatermarkMock: vi.fn(),
  alignPreferenceAssetsMock: vi.fn(),
  runIncrementalPreferenceAssetSyncMock: vi.fn()
}))

vi.mock('@/infrastructure/browser/browser-online', () => ({
  readBrowserOnline: () => true
}))

vi.mock('@/infrastructure/storage/memory-vault-revision-storage', () => ({
  bumpMemoryVaultRevision: vi.fn(async () => 1)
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
  setSyncPrefs: setSyncPrefsMock,
  resetSyncPrefsToDefault: vi.fn()
}))

vi.mock('@/infrastructure/identity/sync-runtime-service', () => ({
  patchSyncRuntime: patchSyncRuntimeMock
}))

vi.mock('@/infrastructure/identity/subscription-service', () => ({
  isProActiveFromSnapshot: isProActiveFromSnapshotMock,
  enforceSyncRequiresPro: vi.fn()
}))

vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  getPrivacyPrefs: getPrivacyPrefsMock
}))

vi.mock('@/infrastructure/sync/memory-cloud-sync-alarm', () => ({
  ensureMemoryCloudSyncAlarm: ensureMemoryCloudSyncAlarmMock
}))

vi.mock('@/application/identity/orphan-owner-buckets', () => ({
  summarizeOrphanOwnerBuckets: vi.fn(async () => ({ orphanBucketCount: 0, orphanItemCount: 0 }))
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
  purgeOwnerLocalData: vi.fn(async () => ({ clearedItemCount: 0 }))
}))

vi.mock('@/application/sync/preference-asset-sync', () => ({
  alignPreferenceAssets: alignPreferenceAssetsMock,
  runIncrementalPreferenceAssetSync: runIncrementalPreferenceAssetSyncMock
}))

vi.mock('@/application/sync/media-byte-sync-pull', () => ({
  runMediaRefPullRound: vi.fn(async () => undefined)
}))

vi.mock('@/application/sync/media-download-queue', () => ({
  kickMediaDownloadQueue: vi.fn()
}))

vi.mock('@/application/sync/media-upload-queue', () => ({
  kickMediaUploadQueue: vi.fn(),
  snapshotMediaUploadingSha256: () => new Set<string>()
}))

vi.mock('@/application/sync/media-byte-sync', () => ({
  isMediaQuotaBlocked: () => false
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    aggregateOwnerSyncCounts: aggregateOwnerSyncCountsMock,
    listAllByOwnerId: listAllByOwnerIdMock,
    listByOwnerUpdatedAfter: listByOwnerUpdatedAfterMock,
    getById: getByIdMock,
    putMany: putManyMock,
    replaceOwnerItems: replaceOwnerItemsMock,
    pruneConfirmedLocalTombstones: pruneConfirmedLocalTombstonesMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-media-repository', () => ({
  memoryMediaRepository: {
    listRefsByOwner: vi.fn(async () => []),
    listBlobsByOwner: vi.fn(async () => [])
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

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    listDistinctOwnerIds: vi.fn(async () => []),
    countByOwner: vi.fn(async () => 0),
    getForSync: vi.fn(async () => null)
  }
}))

vi.mock('@/infrastructure/messaging/memory-sync-api-client', () => ({
  fetchRemoteSyncStatus: fetchRemoteSyncStatusMock,
  pullRemoteMemoryItems: pullRemoteMemoryItemsMock,
  pullRemoteMemoryItemsPage: async (...args: unknown[]) => ({
    items: await pullRemoteMemoryItemsMock(...args),
    nextCursor: null,
    hasMore: false
  }),
  replaceRemoteWithLocalItems: replaceRemoteWithLocalItemsMock,
  reportSyncDeviceWatermark: reportSyncDeviceWatermarkMock
}))

vi.mock('@/infrastructure/messaging/memory-sync-push-resilient', () => ({
  isPushAuthLinkageFailure: () => false,
  isTransientPushFailure: () => false,
  MemorySyncPushPartialTransientError: class extends Error {},
  pushRemoteMemoryItemsResilient: pushRemoteMemoryItemsResilientMock
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

import { handleSetSyncEnabled } from '@/background/handlers/account-sync-enable-handlers'

const ACCOUNT_ID = '22222222-2222-4222-8222-222222222222'
const LOCAL_PROFILE_ID = '11111111-1111-4111-8111-111111111111'
const DEVICE_ID = '33333333-3333-4333-8333-333333333333'
const ID_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ID_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function makeExcerpt(
  id: string,
  updatedAt: string,
  deletedAt: string | null,
  url: string
): MemoryItem {
  return {
    id,
    ownerId: ACCOUNT_ID,
    sourceLocalProfileId: ACCOUNT_ID,
    type: 'text_excerpt',
    payload: {
      selectedText: `excerpt-${id}`,
      sourceUrl: url,
      pageTitle: 'Title',
      domain: TEST_HOST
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
    deletedAt
  }
}

describe('handleSetSyncEnabled · 全删后重开同步防复活契约', () => {
  let syncPrefsState: { enabled: boolean; lastPulledAt?: string; lastPushedAt?: string }

  beforeEach(() => {
    vi.clearAllMocks()
    syncPrefsState = { enabled: false }
    getAccountBindingMock.mockResolvedValue({
      accountId: ACCOUNT_ID,
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId: LOCAL_PROFILE_ID,
      createdAt: '2026-08-01T00:00:00.000Z'
    })
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_' + 't'.repeat(64),
      deviceId: DEVICE_ID,
      userId: ACCOUNT_ID,
      createdAt: '2026-08-01T00:00:00.000Z'
    })
    getSyncPrefsMock.mockImplementation(async () => ({ ...syncPrefsState }))
    patchSyncPrefsMock.mockImplementation(async (patch: Record<string, unknown>) => {
      syncPrefsState = { ...syncPrefsState, ...patch }
      return { ...syncPrefsState }
    })
    setSyncPrefsMock.mockImplementation(async (next: typeof syncPrefsState) => {
      syncPrefsState = { ...next }
      return { ...syncPrefsState }
    })
    patchSyncRuntimeMock.mockResolvedValue(undefined)
    isProActiveFromSnapshotMock.mockResolvedValue(true)
    getPrivacyPrefsMock.mockResolvedValue({
      noticeAckedVersion: 7,
      noticeAckedAt: '2026-08-01T00:00:00.000Z'
    })
    ensureMemoryCloudSyncAlarmMock.mockResolvedValue(undefined)
    listByOwnerUpdatedAfterMock.mockResolvedValue([])
    getByIdMock.mockResolvedValue(null)
    putManyMock.mockResolvedValue(undefined)
    pushRemoteMemoryItemsResilientMock.mockImplementation(
      async (_token: string, items: MemoryItem[]) => ({
        written: items.length,
        pushedItems: [...items],
        isolated: []
      })
    )
    pruneConfirmedLocalTombstonesMock.mockResolvedValue({
      prunedCount: 0,
      skippedUnpushedCount: 0
    })
    alignPreferenceAssetsMock.mockResolvedValue({ ok: true })
    runIncrementalPreferenceAssetSyncMock.mockResolvedValue({ ok: true })
    reportSyncDeviceWatermarkMock.mockResolvedValue({
      ownerId: ACCOUNT_ID,
      deviceId: DEVICE_ID,
      lastPullWatermark: '2026-12-01T00:00:00.000Z',
      lastSeenAt: '2026-12-02T00:00:00.000Z'
    })
  })

  it('全删后 localCount=0 且 localTombstoneCount>0 → 走 align_merge 推墓碑上云，绝不整侧拉回复活', async () => {
    const localTombstones = [
      makeExcerpt(ID_1, '2026-12-10T00:00:00.000Z', '2026-12-10T00:00:00.000Z', TEST_URL_1),
      makeExcerpt(ID_2, '2026-12-10T00:00:00.000Z', '2026-12-10T00:00:00.000Z', TEST_URL_2)
    ]
    const remoteAlive = [
      makeExcerpt(ID_1, '2026-11-01T00:00:00.000Z', null, TEST_URL_1),
      makeExcerpt(ID_2, '2026-11-01T00:00:00.000Z', null, TEST_URL_2)
    ]

    aggregateOwnerSyncCountsMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === ACCOUNT_ID) {
        return {
          total: 0,
          syncable: 0,
          pendingPush: 0,
          bookmarkNote: 0,
          tombstoneCount: 2,
          oldestPendingUpdatedAt: null
        }
      }
      return {
        total: 0,
        syncable: 0,
        pendingPush: 0,
        bookmarkNote: 0,
        tombstoneCount: 0,
        oldestPendingUpdatedAt: null
      }
    })
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) =>
      ownerId === ACCOUNT_ID ? localTombstones : []
    )
    getByIdMock.mockImplementation(async (id: string, ownerId: string) => {
      if (ownerId !== ACCOUNT_ID) return null
      return localTombstones.find(item => item.id === id) ?? null
    })
    fetchRemoteSyncStatusMock.mockResolvedValue({
      remoteCount: 2,
      latestUpdatedAt: '2026-11-01T00:00:00.000Z'
    })
    pullRemoteMemoryItemsMock.mockResolvedValue(remoteAlive)
    replaceOwnerItemsMock.mockImplementation(
      async (_ownerId: string, items: MemoryItem[]) => items.length
    )

    const res = await handleSetSyncEnabled(true)
    expect(res.ok).toBe(true)

    // 必须进入 align_merge（绝非 align_remote）
    expect(patchSyncRuntimeMock).toHaveBeenCalledWith(
      expect.objectContaining({ progressPhase: 'align_merge' }),
      expect.anything()
    )

    // 推上云端的全集必须是本地较新的墓碑，而非存活条目（分页 push 上云，不走整包 replace）
    expect(replaceRemoteWithLocalItemsMock).not.toHaveBeenCalled()
    expect(pushRemoteMemoryItemsResilientMock).toHaveBeenCalled()
    const pushedToCloud = pushRemoteMemoryItemsResilientMock.mock.calls[0]?.[1] as MemoryItem[]
    expect(pushedToCloud).toHaveLength(2)
    expect(pushedToCloud.every(item => item.deletedAt != null)).toBe(true)

    // 本地较新墓碑胜出：绝不将云端旧活条目写回本机复活，也不整桶 replaceOwnerItems
    expect(replaceOwnerItemsMock).not.toHaveBeenCalled()
    expect(putManyMock).not.toHaveBeenCalled()

    // pull 成功后上报设备确认水位
    expect(reportSyncDeviceWatermarkMock).toHaveBeenCalled()
  })

  it('真正空白设备（localCount=0 且 localTombstoneCount=0）仍走 align_remote', async () => {
    const remoteAlive = [makeExcerpt(ID_1, '2026-11-01T00:00:00.000Z', null, TEST_URL_1)]
    aggregateOwnerSyncCountsMock.mockResolvedValue({
      total: 0,
      syncable: 0,
      pendingPush: 0,
      bookmarkNote: 0,
      tombstoneCount: 0,
      oldestPendingUpdatedAt: null
    })
    listAllByOwnerIdMock.mockResolvedValue([])
    fetchRemoteSyncStatusMock.mockResolvedValue({
      remoteCount: 1,
      latestUpdatedAt: '2026-11-01T00:00:00.000Z'
    })
    pullRemoteMemoryItemsMock.mockResolvedValue(remoteAlive)
    replaceOwnerItemsMock.mockImplementation(
      async (_ownerId: string, items: MemoryItem[]) => items.length
    )

    const res = await handleSetSyncEnabled(true)
    expect(res.ok).toBe(true)
    expect(patchSyncRuntimeMock).toHaveBeenCalledWith(
      expect.objectContaining({ progressPhase: 'align_remote' }),
      expect.anything()
    )
    expect(replaceRemoteWithLocalItemsMock).not.toHaveBeenCalled()
    expect(reportSyncDeviceWatermarkMock).toHaveBeenCalled()
  })
})
