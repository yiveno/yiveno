/**
 * 开启序列 runtime 写入：对齐+增量成功 / 增量失败保开 / 对齐失败回滚；
 * 增量成功/失败写 runtime；对齐提交前异常回滚；增量成功但 status 读失败保开。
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
  settleSyncRuntimeSuccessMock,
  requireAccessTokenMock,
  alignPreferenceAssetsMock,
  runIncrementalPreferenceAssetSyncMock
} = vi.hoisted(() => ({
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
  settleSyncRuntimeSuccessMock: vi.fn(async () => {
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
  requireAccessTokenMock: vi.fn(),
  alignPreferenceAssetsMock: vi.fn(
    async (): Promise<{ ok: true } | { ok: false; errorCode: string; error?: string }> => ({
      ok: true
    })
  ),
  runIncrementalPreferenceAssetSyncMock: vi.fn(
    async (): Promise<{ ok: true } | { ok: false; errorCode: string; error?: string }> => ({
      ok: true
    })
  )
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
  resetSyncPrefsToDefault: vi.fn(async () => ({ enabled: false })),
  clearPushBackoffAndDeadLettersForUserRetry: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/identity/sync-runtime-service', () => ({
  getSyncRuntime: vi.fn(async () => ({ state: 'idle' as const })),
  patchSyncRuntime: patchSyncRuntimeMock,
  settleSyncRuntimeSuccess: settleSyncRuntimeSuccessMock,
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

// ADR-034：GET_SYNC_STATUS 并入 note entry；空库替身（SET 路径亦依赖）
vi.mock('@/infrastructure/indexeddb/note-entry-repository', () => ({
  noteEntryRepository: {
    listByOwner: vi.fn(async () => [])
  }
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

const kickMediaUploadQueueMock = vi.hoisted(() => vi.fn())
const kickMediaDownloadQueueMock = vi.hoisted(() => vi.fn())

vi.mock('@/application/sync/media-upload-queue', () => ({
  kickMediaUploadQueue: kickMediaUploadQueueMock,
  snapshotMediaUploadingSha256: vi.fn(() => new Set())
}))

vi.mock('@/application/sync/media-download-queue', () => ({
  kickMediaDownloadQueue: kickMediaDownloadQueueMock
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

/** 本批 asset 对齐/增量：默认成功；部分失败用例可改桩 */
vi.mock('@/application/sync/preference-asset-sync', () => ({
  alignPreferenceAssets: alignPreferenceAssetsMock,
  runIncrementalPreferenceAssetSync: runIncrementalPreferenceAssetSyncMock,
  hasAssetPrivacyAck: vi.fn(async () => true)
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
import { waitMediaQueuesForUserSync } from '@/application/sync/wait-media-queues-for-sync'
import {
  handleIncrementalMemorySync,
  handleSetSyncEnabled,
  resetMemorySyncLifecycleForTests
} from '@/background/handlers/account-sync-handler'

const accountId = '22222222-2222-4222-8222-222222222222'
const localProfileId = '11111111-1111-4111-8111-111111111111'

describe('SET_SYNC_ENABLED / 增量 sync_runtime 写入', () => {
  let syncPrefsState: {
    enabled: boolean
    lastPulledAt?: string
    lastPushedAt?: string
    assetLastPulledAt?: string
    assetLastPushedAt?: string
  }
  let runtimeWrites: Array<Record<string, unknown>>

  beforeEach(() => {
    vi.clearAllMocks()
    resetMemorySyncLifecycleForTests()
    vi.stubGlobal('chrome', { runtime: { id: 'ext-sync-runtime' } })
    syncPrefsState = { enabled: false }
    runtimeWrites = []

    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId,
      createdAt: '2026-08-01T00:00:00.000Z',
      schemaVersion: 1
    })
    requireAccessTokenMock.mockResolvedValue({ accessToken: 'at', userId: accountId })
    getPrivacyPrefsMock.mockResolvedValue({ noticeAckedVersion: PRIVACY_NOTICE_VERSION })
    isProActiveFromSnapshotMock.mockResolvedValue(true)
    getSyncPrefsMock.mockImplementation(async () => ({ ...syncPrefsState }))
    patchSyncPrefsMock.mockImplementation(async patch => {
      syncPrefsState = { ...syncPrefsState, ...patch }
      return { ...syncPrefsState }
    })
    setSyncPrefsMock.mockImplementation(async prefs => {
      syncPrefsState = { ...prefs }
      return { ...syncPrefsState }
    })
    patchSyncRuntimeMock.mockImplementation(async (patch: Record<string, unknown>) => {
      runtimeWrites.push({ ...patch })
      return { state: 'idle', ...patch }
    })
    listAllByOwnerIdMock.mockResolvedValue([])
    listByOwnerUpdatedAfterMock.mockResolvedValue([])
    aggregateOwnerSyncCountsMock.mockResolvedValue({
      total: 0,
      syncable: 0,
      pendingPush: 0,
      bookmarkNote: 0
    })
    replaceOwnerItemsMock.mockResolvedValue(0)
    putManyMock.mockResolvedValue(undefined)
    pullRemoteMemoryItemsMock.mockResolvedValue([])
    pushRemoteMemoryItemsMock.mockResolvedValue({ written: 0 })
    fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 0, latestUpdatedAt: null })
    replaceRemoteWithLocalItemsMock.mockResolvedValue({ written: 0, backupId: 'b1' })
    ensureMemoryCloudSyncAlarmMock.mockResolvedValue(undefined)
    alignPreferenceAssetsMock.mockResolvedValue({ ok: true })
    runIncrementalPreferenceAssetSyncMock.mockResolvedValue({ ok: true })
  })

  it('用户主动增量：媒体未排空 → 失败且 error=media_timeout', async () => {
    vi.mocked(waitMediaQueuesForUserSync).mockResolvedValueOnce({
      ok: false,
      reason: 'timeout',
      remaining: 2,
      initialTotal: 5
    })
    syncPrefsState = { enabled: true }
    const result = await handleIncrementalMemorySync({ userInitiated: true })
    expect(result.ok).toBe(false)
    if (result.ok) {
      throw new Error('expected media_timeout failure')
    }
    expect(result.error).toBe('media_timeout')
    expect(waitMediaQueuesForUserSync).toHaveBeenCalled()
    expect(runtimeWrites.at(-1)).toMatchObject({
      state: 'error',
      progressPhase: 'media'
    })
  })

  it('非用户路径增量：不等待媒体队列', async () => {
    vi.mocked(waitMediaQueuesForUserSync).mockClear()
    kickMediaUploadQueueMock.mockClear()
    syncPrefsState = { enabled: true }
    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(true)
    expect(waitMediaQueuesForUserSync).not.toHaveBeenCalled()
    expect(kickMediaUploadQueueMock).toHaveBeenCalled()
  })

  it('用户主动增量：摘录成功后不 kick 后台媒体（由 wait 同步排空）', async () => {
    kickMediaUploadQueueMock.mockClear()
    kickMediaDownloadQueueMock.mockClear()
    syncPrefsState = { enabled: true }
    const result = await handleIncrementalMemorySync({ userInitiated: true })
    expect(result.ok).toBe(true)
    expect(kickMediaUploadQueueMock).not.toHaveBeenCalled()
    expect(kickMediaDownloadQueueMock).not.toHaveBeenCalled()
    expect(waitMediaQueuesForUserSync).toHaveBeenCalled()
  })

  it('增量成功（空工作）：running 首帧无阶段专名 → settle → idle+lastCompletedAt', async () => {
    syncPrefsState = { enabled: true }
    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(true)
    expect(runtimeWrites[0]).toMatchObject({
      state: 'running'
    })
    // 空工作：首帧不抢写 pull；全程不得挂 SCALE 合成分母
    expect(runtimeWrites[0]?.progressPhase).toBeUndefined()
    expect(runtimeWrites.some(w => w.progressTotal === 1000)).toBe(false)
    expect(runtimeWrites.at(-1)).toMatchObject({ state: 'idle' })
    expect(typeof runtimeWrites.at(-1)?.lastCompletedAt).toBe('string')
  })

  it('增量失败：写 error+lastErrorCode，保留开关', async () => {
    syncPrefsState = { enabled: true }
    pullRemoteMemoryItemsMock.mockRejectedValue(new Error('boom'))
    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(false)
    expect(runtimeWrites.at(-1)).toMatchObject({
      state: 'error',
      lastErrorCode: expect.any(String)
    })
    expect(syncPrefsState.enabled).toBe(true)
  })

  it('增量：摘录成功但 asset pull 失败 → 部分失败落定 error，不 idle 冒充全成功', async () => {
    // 水位非空 → 走 runIncrementalPreferenceAssetSync（非首对齐）
    syncPrefsState = {
      enabled: true,
      lastPulledAt: '2026-01-01T00:00:00.000Z',
      lastPushedAt: '2026-01-01T00:00:00.000Z',
      assetLastPulledAt: '2026-01-01T00:00:00.000Z',
      assetLastPushedAt: '2026-01-01T00:00:00.000Z'
    }
    runIncrementalPreferenceAssetSyncMock.mockResolvedValue({
      ok: false as const,
      errorCode: 'ASSET_PULL_FAILED' as const,
      error: 'asset_pull_failed'
    })
    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(false)
    expect(result).toMatchObject({
      errorCode: 'SYNC_INCREMENTAL_FAILED',
      error: 'ASSET_PULL_FAILED'
    })
    expect(runtimeWrites.at(-1)).toMatchObject({
      state: 'error',
      lastErrorCode: 'SYNC_INCREMENTAL_FAILED'
    })
    expect(syncPrefsState.enabled).toBe(true)
    // 本轮仅一次 asset 调用（无紧循环重试）
    expect(runIncrementalPreferenceAssetSyncMock).toHaveBeenCalledTimes(1)
    expect(alignPreferenceAssetsMock).not.toHaveBeenCalled()
  })

  it('开启：对齐+增量皆成功 → SET ok；末态 idle', async () => {
    const result = await handleSetSyncEnabled(true)
    expect(result.ok).toBe(true)
    expect(syncPrefsState.enabled).toBe(true)
    expect(ensureMemoryCloudSyncAlarmMock).toHaveBeenCalledWith(true)
    expect(runtimeWrites.some(w => w.state === 'running')).toBe(true)
    expect(runtimeWrites.at(-1)).toMatchObject({ state: 'idle' })
  })

  it('开启：对齐后增量失败 → 保开、SET ok、runtime error', async () => {
    pullRemoteMemoryItemsMock.mockRejectedValue(new Error('inc_fail'))
    const result = await handleSetSyncEnabled(true)
    expect(result.ok).toBe(true)
    expect(syncPrefsState.enabled).toBe(true)
    expect(ensureMemoryCloudSyncAlarmMock).toHaveBeenCalledWith(true)
    expect(runtimeWrites.at(-1)).toMatchObject({ state: 'error' })
  })

  it('开启：摘录对齐成功但 asset 首对齐失败 → 保开、SET ok、runtime 部分失败', async () => {
    alignPreferenceAssetsMock.mockResolvedValue({
      ok: false as const,
      errorCode: 'ASSET_PULL_FAILED' as const,
      error: 'asset_pull_failed'
    })
    const result = await handleSetSyncEnabled(true)
    expect(result.ok).toBe(true)
    expect(syncPrefsState.enabled).toBe(true)
    expect(ensureMemoryCloudSyncAlarmMock).toHaveBeenCalledWith(true)
    expect(alignPreferenceAssetsMock).toHaveBeenCalledTimes(1)
    // 首对齐已失败 → 增量 skip asset，不得二次拉
    expect(runIncrementalPreferenceAssetSyncMock).not.toHaveBeenCalled()
    // 增量摘录成功也不得 settle 写完成时间（否则覆盖失败态）
    expect(settleSyncRuntimeSuccessMock).not.toHaveBeenCalled()
    expect(runtimeWrites.at(-1)).toMatchObject({
      state: 'error',
      lastErrorCode: 'SYNC_INCREMENTAL_FAILED'
    })
    expect(runtimeWrites.at(-1)?.lastCompletedAt).toBeUndefined()
    // 末次 error 落定须清完成时间
    const errorPatchCalls = patchSyncRuntimeMock.mock.calls.filter(
      (c: unknown[]) => (c[0] as { state?: string })?.state === 'error'
    )
    expect(errorPatchCalls.length).toBeGreaterThan(0)
    const lastErrorOpts = errorPatchCalls.at(-1)?.[1] as
      { clearLastCompletedAt?: boolean } | undefined
    expect(lastErrorOpts?.clearLastCompletedAt).toBe(true)
  })

  it('开启：asset 失败后增量摘录成功 → 不得用 idle+lastCompletedAt 冒充全成功', async () => {
    // 双边非空 → merge 对齐；asset 失败；增量仍 ok
    listAllByOwnerIdMock.mockResolvedValue([
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        ownerId: accountId,
        sourceLocalProfileId: accountId,
        type: 'text_excerpt',
        payload: {
          selectedText: 'x',
          sourceUrl: 'https://example.com/p',
          pageTitle: 't',
          domain: 'example.com'
        },
        clues: {
          note: '',
          keywords: [],
          entities: [],
          tags: [],
          openCount: 0,
          settledCount: 0,
          dismissCount: 0
        },
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-02-01T00:00:00.000Z',
        deletedAt: null
      }
    ])
    aggregateOwnerSyncCountsMock.mockResolvedValue({
      total: 1,
      syncable: 1,
      pendingPush: 1,
      bookmarkNote: 0
    })
    fetchRemoteSyncStatusMock.mockResolvedValue({
      remoteCount: 1,
      latestUpdatedAt: '2026-02-01T00:00:00.000Z'
    })
    pullRemoteMemoryItemsMock.mockResolvedValue([
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        ownerId: accountId,
        sourceLocalProfileId: accountId,
        type: 'text_excerpt',
        payload: {
          selectedText: 'y',
          sourceUrl: 'https://example.com/q',
          pageTitle: 'q',
          domain: 'example.com'
        },
        clues: {
          note: '',
          keywords: [],
          entities: [],
          tags: [],
          openCount: 0,
          settledCount: 0,
          dismissCount: 0
        },
        createdAt: '2026-01-02T00:00:00.000Z',
        updatedAt: '2026-02-02T00:00:00.000Z',
        deletedAt: null
      }
    ])
    replaceRemoteWithLocalItemsMock.mockResolvedValue({ written: 2, backupId: 'bak' })
    alignPreferenceAssetsMock.mockResolvedValue({
      ok: false as const,
      errorCode: 'ASSET_PULL_FAILED' as const,
      error: 'asset_pull_failed'
    })

    const result = await handleSetSyncEnabled(true)
    expect(result.ok).toBe(true)
    expect(syncPrefsState.enabled).toBe(true)
    expect(settleSyncRuntimeSuccessMock).not.toHaveBeenCalled()
    const idleAfterError = runtimeWrites.some(
      w => w.state === 'idle' && typeof w.lastCompletedAt === 'string'
    )
    // 允许对齐过程中的 running 帧；禁止成功 settle 的 idle+完成时间
    expect(idleAfterError).toBe(false)
    expect(runtimeWrites.at(-1)).toMatchObject({
      state: 'error',
      lastErrorCode: 'SYNC_INCREMENTAL_FAILED'
    })
  })

  it('开启：对齐提交前失败 → failOpen 回滚 enabled=false', async () => {
    // 本机有、云端空 → replace-with-local；推送失败须在对齐提交前 failOpen
    listAllByOwnerIdMock.mockResolvedValue([
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        ownerId: accountId,
        sourceLocalProfileId: accountId,
        type: 'text_excerpt',
        payload: {
          selectedText: 'x',
          sourceUrl: 'https://example.com/p',
          pageTitle: 't',
          domain: 'example.com'
        },
        clues: {
          note: '',
          keywords: [],
          entities: [],
          tags: [],
          openCount: 0,
          settledCount: 0,
          dismissCount: 0
        },
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-02-01T00:00:00.000Z',
        deletedAt: null
      }
    ])
    aggregateOwnerSyncCountsMock.mockResolvedValue({
      total: 1,
      syncable: 1,
      pendingPush: 1,
      bookmarkNote: 0
    })
    fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 0, latestUpdatedAt: null })
    replaceRemoteWithLocalItemsMock.mockRejectedValue(new Error('align_push_failed'))

    const result = await handleSetSyncEnabled(true)
    expect(result.ok).toBe(false)
    expect(syncPrefsState.enabled).toBe(false)
    expect(ensureMemoryCloudSyncAlarmMock).toHaveBeenCalledWith(false)
    expect(runtimeWrites.at(-1)).toMatchObject({ state: 'error' })
  })

  it('开启：增量成功但随后 status 读失败 → 保开且保留完成时间', async () => {
    // GET_SYNC_STATUS 远端探测失败仍 ok（remoteStatusUnknown）；
    // 用 aggregate 在收口读抛错，模拟「增量已成功、status 整包失败」
    let aggCalls = 0
    aggregateOwnerSyncCountsMock.mockImplementation(async () => {
      aggCalls += 1
      // 对齐前 status 两次桶聚合 + 增量后收口再聚合
      if (aggCalls > 4) {
        throw new Error('status_after_ok')
      }
      return { total: 0, syncable: 0, pendingPush: 0, bookmarkNote: 0 }
    })
    const result = await handleSetSyncEnabled(true)
    expect(result.ok).toBe(true)
    expect(syncPrefsState.enabled).toBe(true)
    const idleWrite = [...runtimeWrites].reverse().find(w => w.state === 'idle')
    expect(idleWrite).toMatchObject({ state: 'idle' })
    expect(typeof idleWrite?.lastCompletedAt).toBe('string')
    // 不得在成功后把 runtime 改写成 error
    const idleIndex = runtimeWrites.findIndex(
      w =>
        w === idleWrite || (w.state === 'idle' && w.lastCompletedAt === idleWrite?.lastCompletedAt)
    )
    const afterIdle = runtimeWrites.slice(idleIndex + 1)
    expect(afterIdle.some(w => w.state === 'error')).toBe(false)
  })
})
