/**
 * SET_SYNC_ENABLED / 增量：真实 alignPreferenceAssets / runIncrementalPreferenceAssetSync
 *（网络层 mock）。覆盖换号竞态丢弃与双边皆空先 remap。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  getSyncPrefsMock,
  patchSyncPrefsMock,
  setSyncPrefsMock,
  getPrivacyPrefsMock,
  isProActiveFromSnapshotMock,
  listAllByOwnerIdMock,
  listByOwnerUpdatedAfterMock,
  aggregateOwnerSyncCountsMock,
  replaceOwnerItemsMock,
  putManyMock,
  pullRemoteMemoryItemsMock,
  pushRemoteMemoryItemsMock,
  fetchRemoteSyncStatusMock,
  replaceRemoteWithLocalItemsMock,
  ensureMemoryCloudSyncAlarmMock,
  patchSyncRuntimeMock,
  requireAccessTokenMock,
  pullRemoteSyncAssetsMock,
  pushRemoteSyncAssetsMock,
  remapLocalProfileMock,
  getForSyncMock,
  listByOwnerPrefsMock,
  putPrefMock,
  hardDeletePrefMock,
  UserPreferenceLimitErrorMock
} = vi.hoisted(() => {
  class UserPreferenceLimitError extends Error {
    errorCode = 'PREFERENCE_TEXT_TOO_LONG'
    constructor() {
      super('PREFERENCE_TEXT_TOO_LONG')
      this.name = 'UserPreferenceLimitError'
    }
  }
  return {
    getAccountBindingMock: vi.fn(),
    getOrCreateLocalProfileMock: vi.fn(),
    getSyncPrefsMock: vi.fn(),
    patchSyncPrefsMock: vi.fn(),
    setSyncPrefsMock: vi.fn(),
    getPrivacyPrefsMock: vi.fn(),
    isProActiveFromSnapshotMock: vi.fn(),
    listAllByOwnerIdMock: vi.fn(),
    listByOwnerUpdatedAfterMock: vi.fn(),
    aggregateOwnerSyncCountsMock: vi.fn(),
    replaceOwnerItemsMock: vi.fn(),
    putManyMock: vi.fn(),
    pullRemoteMemoryItemsMock: vi.fn(),
    pushRemoteMemoryItemsMock: vi.fn(),
    fetchRemoteSyncStatusMock: vi.fn(),
    replaceRemoteWithLocalItemsMock: vi.fn(),
    ensureMemoryCloudSyncAlarmMock: vi.fn(),
    patchSyncRuntimeMock: vi.fn(),
    requireAccessTokenMock: vi.fn(),
    pullRemoteSyncAssetsMock: vi.fn(),
    pushRemoteSyncAssetsMock: vi.fn(),
    remapLocalProfileMock: vi.fn(),
    getForSyncMock: vi.fn(),
    listByOwnerPrefsMock: vi.fn(),
    putPrefMock: vi.fn(),
    hardDeletePrefMock: vi.fn(),
    UserPreferenceLimitErrorMock: UserPreferenceLimitError
  }
})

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
  resetSyncPrefsToDefault: vi.fn(async () => ({ enabled: false }))
}))

vi.mock('@/infrastructure/identity/sync-runtime-service', () => ({
  getSyncRuntime: vi.fn(async () => ({ state: 'idle' as const })),
  patchSyncRuntime: patchSyncRuntimeMock,
  settleSyncRuntimeSuccess: vi.fn(async () => {
    await patchSyncRuntimeMock({
      state: 'running',
      progressProcessed: 1,
      progressTotal: 1
    })
    const idle = {
      state: 'idle' as const,
      lastCompletedAt: new Date().toISOString()
    }
    await patchSyncRuntimeMock(idle)
    return idle
  }),
  setSyncRuntime: vi.fn(),
  resetSyncRuntimeToDefault: vi.fn(async () => ({ state: 'idle' as const })),
  watchSyncRuntimeStorage: vi.fn(() => () => undefined)
}))

vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  getPrivacyPrefs: getPrivacyPrefsMock
}))

vi.mock('@/infrastructure/identity/subscription-service', () => ({
  clearSubscriptionSnapshot: vi.fn(),
  isProActiveFromSnapshot: isProActiveFromSnapshotMock,
  refreshSubscriptionSnapshot: vi.fn()
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: vi.fn(async () => ({
    deviceToken: 'ydt_' + 'a'.repeat(64),
    deviceId: '33333333-3333-4333-8333-333333333333',
    userId: '22222222-2222-4222-8222-222222222222',
    createdAt: '2026-01-01T00:00:00.000Z'
  })),
  clearDeviceSession: vi.fn(),
  setDeviceSession: vi.fn()
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    remapOwnerId: vi.fn(async () => 0),
    listAllByOwnerId: listAllByOwnerIdMock,
    listByOwnerUpdatedAfter: listByOwnerUpdatedAfterMock,
    aggregateOwnerSyncCounts: aggregateOwnerSyncCountsMock,
    replaceOwnerItems: replaceOwnerItemsMock,
    putMany: putManyMock,
    getById: vi.fn(async () => null)
  }
}))

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  UserPreferenceLimitError: UserPreferenceLimitErrorMock,
  userPreferencesRepository: {
    listDistinctOwnerIds: vi.fn(async () => []),
    countByOwner: vi.fn(async () => 0),
    getForSync: (...args: unknown[]) => getForSyncMock(...args),
    listByOwner: (...args: unknown[]) => listByOwnerPrefsMock(...args),
    put: (...args: unknown[]) => putPrefMock(...args),
    hardDeleteById: (...args: unknown[]) => hardDeletePrefMock(...args)
  }
}))

vi.mock('@/infrastructure/indexeddb/bookmark-note-annotation-repository', () => ({
  backfillBookmarkNoteAnnotationsFromBookmarks: vi.fn(async () => ({ written: 0, skipped: 0 })),
  bookmarkNoteAnnotationRepository: {
    getByUrlKey: vi.fn(async () => null),
    listUpdatedAfter: vi.fn(async () => []),
    listByOwner: vi.fn(async () => []),
    hasBackfillPendingPush: vi.fn(async () => false),
    listDistinctOwnerIds: vi.fn(async () => []),
    put: vi.fn(async (r: unknown) => r),
    hardDeleteById: vi.fn(async () => undefined),
    hardDeleteTombstonesByOwner: vi.fn(async () => 0),
    remapOwnerId: vi.fn(async () => 0),
    upsertAliveNote: vi.fn(async (r: unknown) => r),
    writeTombstone: vi.fn(async (r: unknown) => r)
  }
}))

vi.mock('@/application/memory/ensure-bookmark-note-annotation-backfill', () => ({
  ensureBookmarkNoteAnnotationBackfill: vi.fn(async () => ({ written: 0, skipped: 0 }))
}))

vi.mock('@/application/memory/note-timeline-service', () => ({
  ensureNoteEntriesBackfill: vi.fn(async () => ({ written: 0, skipped: 0 }))
}))

vi.mock('@/infrastructure/indexeddb/note-entry-repository', () => ({
  noteEntryRepository: {
    getById: vi.fn(async () => null),
    listByOwner: vi.fn(async () => []),
    listUpdatedAfter: vi.fn(async () => []),
    listDistinctOwnerIds: vi.fn(async () => []),
    put: vi.fn(async (r: unknown) => r),
    hardDeleteById: vi.fn(async () => undefined),
    hasBackfillPendingPush: vi.fn(async () => false),
    putBackfillMeta: vi.fn(async () => undefined),
    getBackfillMeta: vi.fn(async () => null)
  }
}))

vi.mock('@/application/memory/project-bookmark-note-annotation', () => ({
  projectAnnotationToBookmarks: vi.fn(async () => 0)
}))

vi.mock('@/infrastructure/indexeddb/memory-media-repository', () => ({
  memoryMediaRepository: {
    countDistinctReadySha256ForItems: vi.fn(async () => 0),
    listRefsByOwner: vi.fn(async () => []),
    listBlobsByOwner: vi.fn(async () => [])
  }
}))

vi.mock('@/application/sync/media-byte-sync', () => ({
  clearMediaUploadBackoffForUserRetry: vi.fn(async () => undefined),
  isMediaQuotaBlocked: vi.fn(() => false)
}))

vi.mock('@/application/sync/media-byte-sync-pull', () => ({
  runMediaRefPullRound: vi.fn()
}))

vi.mock('@/application/sync/media-upload-queue', () => ({
  kickMediaUploadQueue: vi.fn(),
  snapshotMediaUploadingSha256: vi.fn(() => new Set())
}))

vi.mock('@/application/sync/media-download-queue', () => ({
  kickMediaDownloadQueue: vi.fn()
}))

vi.mock('@/application/sync/wait-media-queues-for-sync', () => ({
  waitMediaQueuesForUserSync: vi.fn(async () => ({ ok: true, initialTotal: 0 }))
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

vi.mock('@/application/identity/login-migration', () => ({
  remapLocalProfileToAccountIfNoPendingExcerpts: (...args: unknown[]) =>
    remapLocalProfileMock(...args)
}))

// 不 mock preference-asset-sync —— 走真实函数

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
  pullRemoteSyncAssets: (...args: unknown[]) => pullRemoteSyncAssetsMock(...args),
  pushRemoteSyncAssets: (...args: unknown[]) => pushRemoteSyncAssetsMock(...args)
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

vi.mock('@/infrastructure/sync/memory-cloud-sync-alarm', () => ({
  ensureMemoryCloudSyncAlarm: ensureMemoryCloudSyncAlarmMock
}))

vi.mock('@/infrastructure/browser/browser-online', () => ({
  readBrowserOnline: () => true
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

vi.mock('@/background/handlers/account-sync-shared', async () => {
  const actual = await vi.importActual<typeof import('@/background/handlers/account-sync-shared')>(
    '@/background/handlers/account-sync-shared'
  )
  return {
    ...actual,
    requireAccessToken: requireAccessTokenMock,
    parseCloudItems: actual.parseCloudItems
  }
})

import { PRIVACY_NOTICE_VERSION } from '@/core/identity/privacy-prefs'
import { bumpSessionEpoch, resetSessionEpochForTests } from '@/core/identity/session-epoch'
import {
  handleIncrementalMemorySync,
  handleSetSyncEnabled,
  resetMemorySyncLifecycleForTests
} from '@/background/handlers/account-sync-handler'

const accountId = '22222222-2222-4222-8222-222222222222'
const localProfileId = '11111111-1111-4111-8111-111111111111'

/** 可变 syncPrefs：承接 patch，让首轮增量真实走到 asset 段（不再 sync_disabled 早退） */
let syncPrefsState: Record<string, unknown> = { enabled: false }

function defer<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (error?: unknown) => void
} {
  let resolve!: (value: T) => void
  let reject!: (error?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function assetWatermarkPatchCalls(): unknown[] {
  return patchSyncPrefsMock.mock.calls
    .map(([arg]) => arg)
    .filter(
      arg =>
        arg != null &&
        typeof arg === 'object' &&
        ('assetLastPulledAt' in arg || 'assetLastPushedAt' in arg)
    )
}

describe('account-sync-handler preference asset guards（真实 asset 函数）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetMemorySyncLifecycleForTests()
    resetSessionEpochForTests()
    syncPrefsState = { enabled: false }
    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-01-01T00:00:00.000Z'
    })
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId,
      createdAt: '2026-01-01T00:00:00.000Z'
    })
    getPrivacyPrefsMock.mockResolvedValue({ noticeAckedVersion: PRIVACY_NOTICE_VERSION })
    isProActiveFromSnapshotMock.mockResolvedValue(true)
    getSyncPrefsMock.mockImplementation(async () => ({ ...syncPrefsState }))
    patchSyncPrefsMock.mockImplementation(async (p: object) => {
      syncPrefsState = { ...syncPrefsState, ...p }
      return { ...syncPrefsState }
    })
    setSyncPrefsMock.mockImplementation(async (prefs: object) => {
      syncPrefsState = { ...prefs }
      return { ...syncPrefsState }
    })
    patchSyncRuntimeMock.mockResolvedValue({ state: 'running' })
    ensureMemoryCloudSyncAlarmMock.mockResolvedValue(undefined)
    // 与生产 aggregateOwnerSyncCounts shape 一致
    aggregateOwnerSyncCountsMock.mockResolvedValue({
      total: 0,
      syncable: 0,
      pendingPush: 0,
      bookmarkNote: 0,
      oldestPendingUpdatedAt: null
    })
    listAllByOwnerIdMock.mockResolvedValue([])
    listByOwnerUpdatedAfterMock.mockResolvedValue([])
    putManyMock.mockResolvedValue(undefined)
    fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 0 })
    pullRemoteMemoryItemsMock.mockResolvedValue([])
    pushRemoteMemoryItemsMock.mockResolvedValue({ written: 0 })
    requireAccessTokenMock.mockResolvedValue({
      accessToken: 'ydt_test_token',
      userId: accountId
    })
    remapLocalProfileMock.mockResolvedValue({ remapped: true, activeExcerptCount: 0 })
    getForSyncMock.mockResolvedValue(null)
    listByOwnerPrefsMock.mockResolvedValue([])
    putPrefMock.mockImplementation(async (r: unknown) => r)
    hardDeletePrefMock.mockResolvedValue(undefined)
    pushRemoteSyncAssetsMock.mockResolvedValue({
      written: { writtenPreferences: 0, writtenBookmarkNotes: 0 }
    })
    pullRemoteSyncAssetsMock.mockResolvedValue({
      preference: null,
      bookmarkNotes: [],
      noteEntries: []
    })
  })

  it('双边皆空：先 remapLocalProfile 再跑真实 alignPreferenceAssets', async () => {
    const order: string[] = []
    remapLocalProfileMock.mockImplementation(async () => {
      order.push('remap')
      return { remapped: true, activeExcerptCount: 0 }
    })
    pullRemoteSyncAssetsMock.mockImplementation(async () => {
      order.push('pull_asset')
      return { preference: null, bookmarkNotes: [], noteEntries: [] }
    })

    const result = await handleSetSyncEnabled(true)
    expect(result.ok).toBe(true)
    expect(remapLocalProfileMock).toHaveBeenCalledWith(localProfileId, accountId)
    expect(pullRemoteSyncAssetsMock).toHaveBeenCalled()
    expect(order.indexOf('remap')).toBeLessThan(order.indexOf('pull_asset'))
    // 首对齐已跑 → 增量经 skipPreferenceAssetSync 跳过 asset；删掉 skip 会二次 pull 致红
    expect(pullRemoteSyncAssetsMock).toHaveBeenCalledTimes(1)
    expect(syncPrefsState.enabled).toBe(true)
    // P1-4：双空无观测不墙钟快进 asset 水位
    expect(assetWatermarkPatchCalls()).toHaveLength(0)
    // 摘录增量已跑（未 sync_disabled 早退）；空库不墙钟发明 lastPulledAt/lastPushedAt
    expect(pullRemoteMemoryItemsMock).toHaveBeenCalled()
    expect(setSyncPrefsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        enabled: true
      })
    )
  })

  it('P2-2：未 ack 隐私 → 摘录照跑、asset 零 pull', async () => {
    getPrivacyPrefsMock.mockResolvedValue({})
    syncPrefsState = { enabled: true }
    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(true)
    expect(pullRemoteSyncAssetsMock).not.toHaveBeenCalled()
    expect(pullRemoteMemoryItemsMock).toHaveBeenCalled()
  })

  it('P2-2：bookmarkNotes 非空 → merge 落盘/投影/水位；摘录照推', async () => {
    const { bookmarkNoteAnnotationRepository } =
      await import('@/infrastructure/indexeddb/bookmark-note-annotation-repository')
    const { projectAnnotationToBookmarks } =
      await import('@/application/memory/project-bookmark-note-annotation')
    syncPrefsState = {
      enabled: true,
      assetLastPulledAt: '2026-01-15T00:00:00.000Z',
      assetLastPushedAt: '2026-01-15T00:00:00.000Z'
    }
    pullRemoteSyncAssetsMock.mockResolvedValue({
      preference: null,
      bookmarkNotes: [
        {
          ownerId: accountId,
          urlKey: 'https://example.com/note',
          url: 'https://example.com/note',
          note: 'from-remote',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-02-01T00:00:00.000Z',
          deletedAt: null
        }
      ],
      noteEntries: []
    })
    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(true)
    expect(pullRemoteSyncAssetsMock).toHaveBeenCalled()
    expect(pullRemoteMemoryItemsMock).toHaveBeenCalled()
    // handler 吞 asset 失败不得假绿：远端附注须 put + 投影 + 推进 asset 水位
    expect(bookmarkNoteAnnotationRepository.put).toHaveBeenCalled()
    expect(projectAnnotationToBookmarks).toHaveBeenCalled()
    expect(typeof syncPrefsState.assetLastPulledAt).toBe('string')
    expect(syncPrefsState.assetLastPulledAt! >= '2026-02-01T00:00:00.000Z').toBe(true)
  })

  it('noticeAckedVersion=5（非当前 v6）→ asset 零 pull/push', async () => {
    getPrivacyPrefsMock.mockResolvedValue({ noticeAckedVersion: 5 })
    syncPrefsState = {
      enabled: true,
      assetLastPulledAt: '2026-01-15T00:00:00.000Z',
      assetLastPushedAt: '2026-01-15T00:00:00.000Z'
    }
    getForSyncMock.mockResolvedValue({
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      ownerId: accountId,
      kind: 'statement',
      text: 'should not push',
      source: 'manual',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-03-01T00:00:00.000Z'
    })
    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(true)
    expect(pullRemoteSyncAssetsMock).not.toHaveBeenCalled()
    expect(pushRemoteSyncAssetsMock).not.toHaveBeenCalled()
    expect(pullRemoteMemoryItemsMock).toHaveBeenCalled()
  })

  it('双边皆空 remap 超限：ASSET_MERGE_BLOCKED 保持、水位不推进、摘录增量仍成功', async () => {
    remapLocalProfileMock.mockRejectedValue(new UserPreferenceLimitErrorMock())

    const result = await handleSetSyncEnabled(true)
    expect(result.ok).toBe(true)

    // align 未跑 → 无 asset pull
    expect(pullRemoteSyncAssetsMock).not.toHaveBeenCalled()
    expect(assetWatermarkPatchCalls()).toHaveLength(0)

    // 阻断态写入且未被 empty_empty align 清零
    expect(syncPrefsState.assetPreferenceMergeBlocked).toBe(true)
    expect(syncPrefsState.assetLastPulledAt).toBeUndefined()
    expect(syncPrefsState.assetLastPushedAt).toBeUndefined()

    // 摘录增量成功（不因 remap 抛错返回 SYNC_INCREMENTAL_FAILED）；空库不墙钟发明水位
    expect(syncPrefsState.enabled).toBe(true)
    expect(pullRemoteMemoryItemsMock).toHaveBeenCalled()
    expect(setSyncPrefsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        enabled: true,
        assetPreferenceMergeBlocked: true
      })
    )

    // 再跑独立增量：超限捕获后仍 ok，不写 asset
    pullRemoteSyncAssetsMock.mockClear()
    const incremental = await handleIncrementalMemorySync()
    expect(incremental.ok).toBe(true)
    expect(pullRemoteSyncAssetsMock).not.toHaveBeenCalled()
    expect(syncPrefsState.assetPreferenceMergeBlocked).toBe(true)
    expect(assetWatermarkPatchCalls()).toHaveLength(0)
  })

  it('换号竞态：asset pull 返回后 generation 失效 → 不写水位/IDB', async () => {
    const pulled = defer<{
      preference: {
        id: string
        ownerId: string
        text: string
        source: string
        createdAt: string
        updatedAt: string
        deletedAt: null
      }
      bookmarkNotes: never[]
      noteEntries: never[]
    }>()
    pullRemoteSyncAssetsMock.mockReturnValue(pulled.promise)

    const setEnabledPromise = handleSetSyncEnabled(true)
    // 等进入 asset pull
    await vi.waitFor(() => {
      expect(pullRemoteSyncAssetsMock).toHaveBeenCalled()
    })

    // 模拟换号：bump 会话代际，作废 memorySyncEnableEpoch
    bumpSessionEpoch('test_account_switch')
    getAccountBindingMock.mockResolvedValue({
      accountId: '33333333-3333-4333-8333-333333333333',
      boundAt: '2026-01-02T00:00:00.000Z'
    })
    // 非空远端偏好：无代际守卫时会 putPref；失效后必须拦截
    pulled.resolve({
      preference: {
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        ownerId: accountId,
        text: 'stale remote preference',
        source: 'manual',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-03-01T00:00:00.000Z',
        deletedAt: null
      },
      bookmarkNotes: [],
      noteEntries: []
    })

    await setEnabledPromise
    // asset 水位/IDB 不得被旧账号在途结果推进
    expect(assetWatermarkPatchCalls()).toHaveLength(0)
    expect(putPrefMock).not.toHaveBeenCalled()
  })

  it('requireAccessToken 后 userId ≠ binding → 中止 asset、不 pull asset', async () => {
    requireAccessTokenMock.mockResolvedValue({
      accessToken: 'ydt_other',
      userId: '33333333-3333-4333-8333-333333333333'
    })
    await handleSetSyncEnabled(true)
    expect(pullRemoteSyncAssetsMock).not.toHaveBeenCalled()
  })

  it('handleIncrementalMemorySync：token.userId ≠ binding.accountId → 不写 asset、不推进水位', async () => {
    syncPrefsState = { enabled: true }
    requireAccessTokenMock.mockResolvedValue({
      accessToken: 'ydt_other',
      userId: '33333333-3333-4333-8333-333333333333'
    })

    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(true)
    expect(pullRemoteSyncAssetsMock).not.toHaveBeenCalled()
    expect(assetWatermarkPatchCalls()).toHaveLength(0)
    expect(putPrefMock).not.toHaveBeenCalled()
  })

  it('handleIncrementalMemorySync：generation 失效 → 不写 asset、不推进水位', async () => {
    syncPrefsState = {
      enabled: true,
      assetLastPulledAt: '2026-01-01T00:00:00.000Z',
      assetLastPushedAt: '2026-01-01T00:00:00.000Z'
    }
    const pulled = defer<{
      preference: {
        id: string
        ownerId: string
        text: string
        source: string
        createdAt: string
        updatedAt: string
        deletedAt: null
      }
      bookmarkNotes: never[]
      noteEntries: never[]
    }>()
    pullRemoteSyncAssetsMock.mockReturnValue(pulled.promise)

    const incrementalPromise = handleIncrementalMemorySync()
    await vi.waitFor(() => {
      expect(pullRemoteSyncAssetsMock).toHaveBeenCalled()
    })

    bumpSessionEpoch('test_incremental_generation')
    getAccountBindingMock.mockResolvedValue({
      accountId: '33333333-3333-4333-8333-333333333333',
      boundAt: '2026-01-02T00:00:00.000Z'
    })
    pulled.resolve({
      preference: {
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        ownerId: accountId,
        text: 'incremental stale remote',
        source: 'manual',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-03-01T00:00:00.000Z',
        deletedAt: null
      },
      bookmarkNotes: [],
      noteEntries: []
    })

    await incrementalPromise
    expect(assetWatermarkPatchCalls()).toHaveLength(0)
    expect(putPrefMock).not.toHaveBeenCalled()
  })

  it('增量已有 asset 水位：走增量 LWW 分支，摘录 pull 与摘录水位仍推进', async () => {
    const remoteUpdatedAt = '2026-02-10T12:00:00.000Z'
    syncPrefsState = {
      enabled: true,
      lastPulledAt: '2026-01-01T00:00:00.000Z',
      lastPushedAt: '2026-01-01T00:00:00.000Z',
      assetLastPulledAt: '2026-01-15T00:00:00.000Z',
      assetLastPushedAt: '2026-01-15T00:00:00.000Z'
    }
    pullRemoteMemoryItemsMock.mockResolvedValue([
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        ownerId: accountId,
        sourceLocalProfileId: accountId,
        type: 'text_excerpt',
        payload: {
          selectedText: 'excerpt body',
          sourceUrl: 'https://example.com/a',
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
        createdAt: '2026-02-01T00:00:00.000Z',
        updatedAt: remoteUpdatedAt,
        deletedAt: null
      }
    ])
    pullRemoteSyncAssetsMock.mockResolvedValue({
      preference: null,
      bookmarkNotes: [],
      noteEntries: []
    })

    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(true)
    expect(pullRemoteMemoryItemsMock).toHaveBeenCalled()
    expect(pullRemoteSyncAssetsMock).toHaveBeenCalled()
    expect(putManyMock).toHaveBeenCalled()
    // 摘录水位经 setSyncPrefs 整写（清退避/死信键），不再走 patchSyncPrefs
    const excerptWrites = setSyncPrefsMock.mock.calls
      .map(c => c[0] as Record<string, unknown>)
      .filter(p => 'lastPulledAt' in p || 'lastPushedAt' in p)
    expect(excerptWrites.length).toBeGreaterThan(0)
    expect(
      excerptWrites.some(
        p => typeof p.lastPulledAt === 'string' && (p.lastPulledAt as string) >= remoteUpdatedAt
      )
    ).toBe(true)
  })

  it('增量已有 asset 水位 + 远端较新偏好：LWW 落盘且摘录水位推进', async () => {
    syncPrefsState = {
      enabled: true,
      lastPulledAt: '2026-01-01T00:00:00.000Z',
      lastPushedAt: '2026-01-01T00:00:00.000Z',
      assetLastPulledAt: '2026-01-15T00:00:00.000Z',
      assetLastPushedAt: '2026-01-15T00:00:00.000Z'
    }
    getForSyncMock.mockResolvedValue({
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      ownerId: accountId,
      kind: 'statement',
      text: 'local older',
      source: 'manual',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-10T00:00:00.000Z'
    })
    pullRemoteMemoryItemsMock.mockResolvedValue([])
    pullRemoteSyncAssetsMock.mockResolvedValue({
      preference: {
        id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        ownerId: accountId,
        text: 'remote newer',
        source: 'manual',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-02-01T00:00:00.000Z',
        deletedAt: null
      },
      bookmarkNotes: [],
      noteEntries: []
    })

    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(true)
    expect(putPrefMock).toHaveBeenCalledWith(expect.objectContaining({ text: 'remote newer' }))
    expect(pullRemoteMemoryItemsMock).toHaveBeenCalled()
    const excerptWrites = setSyncPrefsMock.mock.calls
      .map(c => c[0] as Record<string, unknown>)
      .filter(p => 'lastPulledAt' in p || 'lastPushedAt' in p)
    expect(excerptWrites.length).toBeGreaterThan(0)
  })
})
