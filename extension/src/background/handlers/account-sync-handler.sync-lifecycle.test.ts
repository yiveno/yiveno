/**
 * 同步生命周期串行化 / epoch / remoteStatusUnknown / 关同步不写 runtime。
 * 对齐中关闭排队终态关；增量成功后抛错保留 idle；账号切换丢弃回写。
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
  requireAccessTokenMock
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
  requireAccessTokenMock: vi.fn()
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

vi.mock('@/application/sync/preference-asset-sync', () => ({
  alignPreferenceAssets: vi.fn(async () => ({ ok: true })),
  runIncrementalPreferenceAssetSync: vi.fn(async () => ({ ok: true })),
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

const flowOkMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: (...args: unknown[]) => flowOkMock(...args),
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
const otherAccountId = '33333333-3333-4333-8333-333333333333'
const localProfileId = '11111111-1111-4111-8111-111111111111'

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

describe('同步生命周期串行化与守卫', () => {
  let syncPrefsState: {
    enabled: boolean
    lastPulledAt?: string
    lastPushedAt?: string
  }
  let runtimeWrites: Array<Record<string, unknown>>

  beforeEach(() => {
    vi.clearAllMocks()
    resetSessionEpochForTests()
    resetMemorySyncLifecycleForTests()
    vi.stubGlobal('chrome', { runtime: { id: 'ext-sync-lifecycle' } })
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
    requireAccessTokenMock.mockResolvedValue({ accessToken: 'at' })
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
  })

  it('对齐中关闭排队：终态 enabled=false', async () => {
    const gate = defer<void>()
    fetchRemoteSyncStatusMock.mockImplementation(async () => {
      await gate.promise
      return { remoteCount: 0, latestUpdatedAt: null }
    })

    const enablePending = handleSetSyncEnabled(true)
    // 等开启进入对齐探测
    await vi.waitFor(() => expect(fetchRemoteSyncStatusMock).toHaveBeenCalled())
    expect(syncPrefsState.enabled).toBe(false)

    const disablePending = handleSetSyncEnabled(false)
    gate.resolve()
    const [enableResult, disableResult] = await Promise.all([enablePending, disablePending])

    expect(enableResult.ok).toBe(true)
    expect(disableResult.ok).toBe(true)
    expect(syncPrefsState.enabled).toBe(false)
    expect(ensureMemoryCloudSyncAlarmMock).toHaveBeenCalledWith(false)
  })

  it('增量 in-flight 时关再开：串行且终态开', async () => {
    syncPrefsState = { enabled: true }
    const gate = defer<unknown[]>()
    pullRemoteMemoryItemsMock.mockImplementation(async () => gate.promise)

    const incrementalPending = handleIncrementalMemorySync()
    await vi.waitFor(() => expect(pullRemoteMemoryItemsMock).toHaveBeenCalled())

    const disablePending = handleSetSyncEnabled(false)
    const enablePending = handleSetSyncEnabled(true)

    gate.resolve([])
    const [inc, disableResult, enableResult] = await Promise.all([
      incrementalPending,
      disablePending,
      enablePending
    ])

    expect(inc.ok).toBe(true)
    expect(disableResult.ok).toBe(true)
    expect(enableResult.ok).toBe(true)
    expect(syncPrefsState.enabled).toBe(true)
    expect(ensureMemoryCloudSyncAlarmMock.mock.calls.map(c => c[0])).toEqual(
      expect.arrayContaining([false, true])
    )
  })

  it('remoteStatusUnknown → 未写 running 即失败，不得误开', async () => {
    fetchRemoteSyncStatusMock.mockRejectedValue(new Error('remote_down'))
    const result = await handleSetSyncEnabled(true)
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errorCode).toBe('SYNC_STATUS_FAILED')
    }
    expect(syncPrefsState.enabled).toBe(false)
    // status 在 running 之前失败：无 failOpen 回滚副作用，且不得留下 running
    expect(runtimeWrites.some(w => w.state === 'running')).toBe(false)
    expect(ensureMemoryCloudSyncAlarmMock).not.toHaveBeenCalledWith(true)
  })

  it('增量成功后后续抛错：保留 idle+lastCompletedAt', async () => {
    flowOkMock.mockImplementation((scope: unknown, name: unknown) => {
      const idleWritten = runtimeWrites.some(w => w.state === 'idle')
      if (idleWritten && scope === 'MemorySync' && name === 'SET_SYNC_ENABLED') {
        throw new Error('post_incremental_flow_boom')
      }
    })

    const result = await handleSetSyncEnabled(true)
    expect(result.ok).toBe(true)
    const idleWrite = [...runtimeWrites].reverse().find(w => w.state === 'idle')
    expect(idleWrite).toMatchObject({ state: 'idle' })
    expect(typeof idleWrite?.lastCompletedAt).toBe('string')
    const idleIndex = runtimeWrites.findIndex(w => w === idleWrite)
    const afterIdle = runtimeWrites.slice(idleIndex + 1)
    expect(afterIdle.some(w => w.state === 'error')).toBe(false)
  })

  it('alarm 触发但 sync_disabled：不写 runtime', async () => {
    syncPrefsState = { enabled: false }
    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(false)
    expect(result).toMatchObject({ error: 'sync_disabled' })
    expect(runtimeWrites).toHaveLength(0)
  })

  it('读 binding 间隙 bump → 不写 running', async () => {
    syncPrefsState = { enabled: true }
    let resolveBinding!: (value: { accountId: string; boundAt: string }) => void
    getAccountBindingMock.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveBinding = resolve
        })
    )

    const pending = handleIncrementalMemorySync()
    await vi.waitFor(() => {
      expect(typeof resolveBinding).toBe('function')
    })
    bumpSessionEpoch('account_switch')
    resolveBinding({
      accountId: accountId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    const result = await pending
    expect(result.ok).toBe(false)
    expect(result).toMatchObject({ error: 'generation_invalidated' })
    expect(runtimeWrites).toHaveLength(0)
  })

  it('账号切换后旧增量不回写 runtime', async () => {
    syncPrefsState = { enabled: true }
    pullRemoteMemoryItemsMock.mockImplementation(async () => {
      getAccountBindingMock.mockResolvedValue({
        accountId: otherAccountId,
        boundAt: '2026-09-01T00:00:00.000Z'
      })
      return []
    })

    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(false)
    expect(runtimeWrites.some(w => w.state === 'running')).toBe(true)
    expect(runtimeWrites.some(w => w.state === 'idle')).toBe(false)
    expect(runtimeWrites.some(w => w.state === 'error')).toBe(false)
    expect(patchSyncPrefsMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ lastPulledAt: expect.any(String) })
    )
  })

  it('session epoch bump（退出）后旧增量不写 IDB / 水位', async () => {
    syncPrefsState = { enabled: true }
    pullRemoteMemoryItemsMock.mockImplementation(async () => {
      // 镜像 memorySyncEnableEpoch（模块加载时 onSessionEpochBump）
      bumpSessionEpoch('sign_out')
      return []
    })

    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(false)
    expect(result).toMatchObject({ error: 'generation_invalidated' })
    expect(putManyMock).not.toHaveBeenCalled()
    expect(patchSyncPrefsMock).not.toHaveBeenCalledWith(
      expect.objectContaining({ lastPulledAt: expect.any(String) })
    )
  })

  it('同账号不 bump session epoch：在途增量仍可推进水位', async () => {
    syncPrefsState = { enabled: true, lastPulledAt: '2026-01-01T00:00:00.000Z' }
    pullRemoteMemoryItemsMock.mockResolvedValue([])
    pushRemoteMemoryItemsMock.mockResolvedValue({ written: 0 })

    const result = await handleIncrementalMemorySync()
    expect(result.ok).toBe(true)
    // 空 pull 保留既有 lastPulledAt；空 push 且无旧 lastPushedAt → 不墙钟快进（连续前缀）
    expect(setSyncPrefsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        enabled: true,
        lastPulledAt: '2026-01-01T00:00:00.000Z'
      })
    )
    expect(setSyncPrefsMock.mock.calls.some(call => 'lastPushedAt' in (call[0] ?? {}))).toBe(false)
  })
})
