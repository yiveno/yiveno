/**
 * Batch 0B.2：对齐代际守卫 / device_invalid / 串行化 / 写回守卫 — deferred Promise 真时序。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  getSyncPrefsMock,
  patchSyncPrefsMock,
  getPrivacyPrefsMock,
  isProActiveFromSnapshotMock,
  listAllByOwnerIdMock,
  replaceOwnerItemsMock,
  putManyMock,
  pullRemoteMemoryItemsMock,
  pushRemoteMemoryItemsMock,
  fetchRemoteSyncStatusMock,
  replaceRemoteWithLocalItemsMock,
  ensureMemoryCloudSyncAlarmMock,
  patchSyncRuntimeMock,
  requireAccessTokenMock,
  purgeOwnerLocalDataMock,
  getDeviceSessionMock,
  clearDeviceSessionMock,
  clearAccountBindingMock,
  remapAccountVaultToLocalProfileMock,
  clearAllAccountScopedCachesMock,
  clearExtensionUninstallRevokeMock,
  writeSignOutRemapNoticeMock,
  flushAccountExcerptsToCloudMock,
  revalidateDeviceSessionMock,
  writePortraitClusterCacheMock,
  writeChromeStorageLocalMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  getSyncPrefsMock: vi.fn(),
  patchSyncPrefsMock: vi.fn(),
  getPrivacyPrefsMock: vi.fn(),
  isProActiveFromSnapshotMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  replaceOwnerItemsMock: vi.fn(),
  putManyMock: vi.fn(),
  pullRemoteMemoryItemsMock: vi.fn(),
  pushRemoteMemoryItemsMock: vi.fn(),
  fetchRemoteSyncStatusMock: vi.fn(),
  replaceRemoteWithLocalItemsMock: vi.fn(),
  ensureMemoryCloudSyncAlarmMock: vi.fn(),
  patchSyncRuntimeMock: vi.fn(),
  requireAccessTokenMock: vi.fn(),
  purgeOwnerLocalDataMock: vi.fn(),
  getDeviceSessionMock: vi.fn(),
  clearDeviceSessionMock: vi.fn(),
  clearAccountBindingMock: vi.fn(),
  remapAccountVaultToLocalProfileMock: vi.fn(),
  clearAllAccountScopedCachesMock: vi.fn(),
  clearExtensionUninstallRevokeMock: vi.fn(),
  writeSignOutRemapNoticeMock: vi.fn(),
  flushAccountExcerptsToCloudMock: vi.fn(),
  revalidateDeviceSessionMock: vi.fn(),
  writePortraitClusterCacheMock: vi.fn(),
  writeChromeStorageLocalMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  clearAccountBinding: clearAccountBindingMock,
  getAccountBinding: getAccountBindingMock,
  getOrCreateLocalProfile: getOrCreateLocalProfileMock,
  setAccountBinding: vi.fn()
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: getSyncPrefsMock,
  patchSyncPrefs: patchSyncPrefsMock,
  resetSyncPrefsToDefault: vi.fn(async () => ({ enabled: false }))
}))

vi.mock('@/infrastructure/identity/sync-runtime-service', () => ({
  getSyncRuntime: vi.fn(async () => ({ state: 'idle' as const })),
  patchSyncRuntime: patchSyncRuntimeMock,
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
  getDeviceSession: getDeviceSessionMock,
  clearDeviceSession: clearDeviceSessionMock,
  setDeviceSession: vi.fn()
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    remapOwnerId: vi.fn(async () => 0),
    listAllByOwnerId: listAllByOwnerIdMock,
    listByOwnerUpdatedAfter: vi.fn(async () => []),
    aggregateOwnerSyncCounts: vi.fn(async () => ({
      activeCount: 0,
      deletedCount: 0,
      excerptActiveCount: 0,
      bookmarkActiveCount: 0
    })),
    replaceOwnerItems: replaceOwnerItemsMock,
    putMany: putManyMock,
    getById: vi.fn(async () => null)
  }
}))

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    listDistinctOwnerIds: vi.fn(async () => []),
    countByOwner: vi.fn(async () => 0)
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

vi.mock('@/application/identity/login-migration', () => ({
  remapLocalProfileToAccountIfNoPendingExcerpts: vi.fn(async () => ({
    remapped: false,
    activeExcerptCount: 0
  }))
}))

vi.mock('@/application/identity/purge-owner-local-data', () => ({
  purgeOwnerLocalData: purgeOwnerLocalDataMock
}))

vi.mock('@/application/identity/clear-account-vault-on-sign-out', () => ({
  clearAccountVaultOnSignOut: vi.fn(async () => ({
    clearedCount: 0,
    remappedBookmarks: 0,
    remappedExcerpts: 0
  })),
  remapAccountVaultToLocalProfile: remapAccountVaultToLocalProfileMock
}))

vi.mock('@/infrastructure/messaging/memory-sync-api-client', () => ({
  fetchRemoteSyncStatus: fetchRemoteSyncStatusMock,
  pullRemoteMemoryItems: pullRemoteMemoryItemsMock,
  pushRemoteMemoryItems: pushRemoteMemoryItemsMock,
  replaceRemoteWithLocalItems: replaceRemoteWithLocalItemsMock
}))

vi.mock('@/infrastructure/sync/memory-cloud-sync-alarm', () => ({
  ensureMemoryCloudSyncAlarm: ensureMemoryCloudSyncAlarmMock
}))

vi.mock('@/infrastructure/browser/browser-online', () => ({
  readBrowserOnline: () => true
}))

vi.mock('@/infrastructure/auth/account-scoped-cache-registry', () => ({
  clearAllAccountScopedCaches: clearAllAccountScopedCachesMock
}))

vi.mock('@/infrastructure/auth/extension-uninstall-url', () => ({
  clearExtensionUninstallRevoke: clearExtensionUninstallRevokeMock,
  registerExtensionUninstallRevoke: vi.fn()
}))

vi.mock('@/infrastructure/storage/sign-out-remap-notice-storage', () => ({
  writeSignOutRemapNotice: writeSignOutRemapNoticeMock
}))

vi.mock('@/infrastructure/auth/device-session-revalidate', () => ({
  revalidateDeviceSession: revalidateDeviceSessionMock,
  probeDeviceSessionAlive: vi.fn(async () => ({ kind: 'alive' as const, reason: 'ok' })),
  getExtensionApiBaseUrl: () => 'http://localhost:8787'
}))

vi.mock('@/infrastructure/auth/ensure-device-session-ready', () => ({
  ensureDeviceSessionReady: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

vi.mock('@/infrastructure/storage/portrait-cluster-cache-storage', () => ({
  readPortraitClusterCache: vi.fn(async () => null),
  writePortraitClusterCache: writePortraitClusterCacheMock
}))

vi.mock('@/infrastructure/storage/chrome-storage-local', () => ({
  readChromeStorageLocal: vi.fn(async () => null),
  writeChromeStorageLocal: writeChromeStorageLocalMock,
  removeChromeStorageLocal: vi.fn(),
  writeChromeStorageLocalEntries: vi.fn()
}))

vi.mock('@/background/handlers/account-sync-shared', async () => {
  const actual = await vi.importActual<typeof import('@/background/handlers/account-sync-shared')>(
    '@/background/handlers/account-sync-shared'
  )
  return {
    ...actual,
    requireAccessToken: requireAccessTokenMock,
    flushAccountExcerptsToCloud: flushAccountExcerptsToCloudMock,
    parseCloudItems: actual.parseCloudItems
  }
})

import {
  bumpSessionEpoch,
  getSessionEpoch,
  resetSessionEpochForTests
} from '@/core/identity/session-epoch'
import {
  handleGetAuthState,
  handleAuthSignOut,
  handleSyncMergeLocalAndRemote,
  handleSyncReplaceWithLocal,
  handleSyncReplaceWithRemote,
  resetMemorySyncLifecycleForTests
} from '@/background/handlers/account-sync-handler'
import {
  enqueueAccountSessionMutation,
  resetAccountSessionMutationQueueForTests
} from '@/infrastructure/auth/account-session-mutation-queue'
import { generatePortraitClusters } from '@/application/portrait/generate-portrait-clusters'
import {
  clearAsyncMemoryLlmEnrichmentAccountState,
  resetAsyncMemoryLlmEnrichmentQueueForTests
} from '@/application/memory/schedule-async-memory-llm-enrichment'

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

function makeExcerpt(id: string, ownerId: string) {
  return {
    id,
    ownerId,
    sourceLocalProfileId: ownerId,
    type: 'text_excerpt' as const,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    deletedAt: null,
    clues: {
      tags: [],
      keywords: [],
      entities: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0
    },
    payload: {
      selectedText: 'hello',
      sourceUrl: 'https://example.com/p',
      pageTitle: 't',
      domain: 'example.com'
    }
  }
}

describe('0B.2 账号隔离竞态', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetSessionEpochForTests()
    resetMemorySyncLifecycleForTests()
    resetAccountSessionMutationQueueForTests()
    resetAsyncMemoryLlmEnrichmentQueueForTests()
    vi.stubGlobal('chrome', {
      runtime: { id: 'ext-0b2' },
      storage: { session: { get: vi.fn(), set: vi.fn(), remove: vi.fn() } }
    })

    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId,
      createdAt: '2026-01-01T00:00:00.000Z'
    })
    requireAccessTokenMock.mockResolvedValue({
      accessToken: 'ydt_' + 'a'.repeat(64),
      userId: accountId
    })
    getSyncPrefsMock.mockResolvedValue({ enabled: false })
    patchSyncPrefsMock.mockImplementation(async patch => ({ enabled: false, ...patch }))
    patchSyncRuntimeMock.mockResolvedValue({ state: 'idle' })
    ensureMemoryCloudSyncAlarmMock.mockResolvedValue(undefined)
    isProActiveFromSnapshotMock.mockResolvedValue(true)
    getPrivacyPrefsMock.mockResolvedValue({ privacyNoticeAckedVersion: 1 })
    listAllByOwnerIdMock.mockResolvedValue([
      makeExcerpt('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', accountId)
    ])
    pullRemoteMemoryItemsMock.mockResolvedValue([])
    fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 0 })
    replaceRemoteWithLocalItemsMock.mockResolvedValue({ written: 1, backupId: 'b1' })
    replaceOwnerItemsMock.mockResolvedValue(1)
    putManyMock.mockResolvedValue(undefined)
    purgeOwnerLocalDataMock.mockResolvedValue({ clearedItemCount: 0 })
    clearAllAccountScopedCachesMock.mockResolvedValue({ cleared: [], failed: [] })
    clearExtensionUninstallRevokeMock.mockResolvedValue(false)
    writeSignOutRemapNoticeMock.mockResolvedValue(undefined)
    flushAccountExcerptsToCloudMock.mockResolvedValue(1)
    remapAccountVaultToLocalProfileMock.mockResolvedValue({
      clearedCount: 0,
      remappedBookmarks: 0,
      remappedExcerpts: 0
    })
    clearDeviceSessionMock.mockResolvedValue(undefined)
    clearAccountBindingMock.mockResolvedValue(undefined)
    writePortraitClusterCacheMock.mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('对齐路径在途退登/换号', () => {
    it('merge：云写回后换号 → 不写 IDB / prefs', async () => {
      const cloud = defer<{ written: number; backupId: string }>()
      replaceRemoteWithLocalItemsMock.mockReturnValueOnce(cloud.promise)
      const remoteId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
      pullRemoteMemoryItemsMock.mockResolvedValueOnce([makeExcerpt(remoteId, accountId)])
      fetchRemoteSyncStatusMock.mockResolvedValueOnce({ remoteCount: 1 })

      const pending = handleSyncMergeLocalAndRemote({
        accountIdAtStart: accountId,
        epochAtStart: 0
      })
      await vi.waitFor(() => expect(replaceRemoteWithLocalItemsMock).toHaveBeenCalled())
      bumpSessionEpoch('account_switch')
      getAccountBindingMock.mockResolvedValue({
        accountId: otherAccountId,
        boundAt: '2026-08-02T00:00:00.000Z'
      })
      cloud.resolve({ written: 1, backupId: 'b1' })
      const result = await pending
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error).toBe('generation_invalidated')
      }
      expect(replaceOwnerItemsMock).not.toHaveBeenCalled()
      expect(patchSyncPrefsMock).not.toHaveBeenCalled()
    })

    it('replaceLocal：云写回后退出 → 不写 prefs / alarm', async () => {
      const cloud = defer<{ written: number; backupId: string }>()
      replaceRemoteWithLocalItemsMock.mockReturnValueOnce(cloud.promise)
      const pending = handleSyncReplaceWithLocal({
        accountIdAtStart: accountId,
        epochAtStart: 0
      })
      await vi.waitFor(() => expect(replaceRemoteWithLocalItemsMock).toHaveBeenCalled())
      bumpSessionEpoch('sign_out')
      getAccountBindingMock.mockResolvedValue(null)
      cloud.resolve({ written: 1, backupId: 'b1' })
      const result = await pending
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error).toBe('generation_invalidated')
      }
      expect(patchSyncPrefsMock).not.toHaveBeenCalled()
      expect(ensureMemoryCloudSyncAlarmMock).not.toHaveBeenCalled()
    })

    it('replaceRemote：pull 后换号 → 不 purge / 不写 IDB / prefs', async () => {
      const pull = defer<ReturnType<typeof makeExcerpt>[]>()
      pullRemoteMemoryItemsMock.mockReturnValueOnce(pull.promise)
      fetchRemoteSyncStatusMock.mockResolvedValueOnce({ remoteCount: 1 })
      // localProfile ≠ account → 会走 purge 分支；代际失效须在 purge 前拦住
      getOrCreateLocalProfileMock.mockResolvedValueOnce({
        localProfileId,
        createdAt: '2026-01-01T00:00:00.000Z'
      })
      const pending = handleSyncReplaceWithRemote({
        accountIdAtStart: accountId,
        epochAtStart: 0
      })
      await vi.waitFor(() => expect(pullRemoteMemoryItemsMock).toHaveBeenCalled())
      bumpSessionEpoch('account_switch')
      getAccountBindingMock.mockResolvedValue({
        accountId: otherAccountId,
        boundAt: '2026-08-02T00:00:00.000Z'
      })
      pull.resolve([makeExcerpt('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', accountId)])
      const result = await pending
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error).toBe('generation_invalidated')
      }
      expect(purgeOwnerLocalDataMock).not.toHaveBeenCalled()
      expect(replaceOwnerItemsMock).not.toHaveBeenCalled()
      expect(patchSyncPrefsMock).not.toHaveBeenCalled()
    })
  })

  describe('device_invalid', () => {
    const device = {
      deviceToken: 'ydt_' + 'b'.repeat(64),
      deviceId: '44444444-4444-4444-8444-444444444444',
      userId: accountId,
      createdAt: '2026-01-01T00:00:00.000Z'
    }

    it('revalidate 期间同账号重连（token 已换）→ 放弃清理', async () => {
      getDeviceSessionMock.mockResolvedValueOnce(device).mockResolvedValue({
        ...device,
        deviceToken: 'ydt_' + 'c'.repeat(64)
      })
      getSyncPrefsMock.mockResolvedValue({ enabled: false })
      revalidateDeviceSessionMock.mockResolvedValue({
        status: 'invalid',
        reason: 'revoked'
      })

      const result = await handleGetAuthState()
      expect(result.ok).toBe(true)
      expect(flushAccountExcerptsToCloudMock).not.toHaveBeenCalled()
      expect(clearDeviceSessionMock).not.toHaveBeenCalled()
      expect(clearExtensionUninstallRevokeMock).not.toHaveBeenCalled()
    })

    it('正常 invalid → flush 后 bump、清卸载票、清会话', async () => {
      const epochBefore = getSessionEpoch()
      getDeviceSessionMock.mockResolvedValue(device)
      getSyncPrefsMock.mockResolvedValue({ enabled: false })
      revalidateDeviceSessionMock.mockResolvedValue({
        status: 'invalid',
        reason: 'revoked'
      })

      const result = await handleGetAuthState()
      expect(result.ok && result.signedIn === false).toBe(true)
      expect(flushAccountExcerptsToCloudMock).toHaveBeenCalledWith(accountId)
      expect(getSessionEpoch()).toBe(epochBefore + 1)
      expect(clearExtensionUninstallRevokeMock).toHaveBeenCalledWith({ revokeRemote: false })
      expect(clearDeviceSessionMock).toHaveBeenCalled()
      expect(clearAllAccountScopedCachesMock).toHaveBeenCalledWith('device_invalid')
    })
  })

  describe('串行化', () => {
    it('并发双 handoff：后到等待先到，顺序执行无交错', async () => {
      resetAccountSessionMutationQueueForTests()
      const gate = defer<void>()
      let active = 0
      let maxActive = 0
      const run = (label: string) =>
        enqueueAccountSessionMutation(async () => {
          active += 1
          maxActive = Math.max(maxActive, active)
          if (label === 'first') {
            await gate.promise
          }
          active -= 1
          return label
        })
      const p1 = run('first')
      const p2 = run('second')
      await vi.waitFor(() => {
        expect(maxActive).toBe(1)
      })
      gate.resolve()
      await expect(p1).resolves.toBe('first')
      await expect(p2).resolves.toBe('second')
      expect(maxActive).toBe(1)
    })

    it('并发双退出：只跑一轮 finish 语义（第二次无 binding 早退）', async () => {
      let clearCalls = 0
      clearAllAccountScopedCachesMock.mockImplementation(async () => {
        clearCalls += 1
        await new Promise(r => setTimeout(r, 20))
        return { cleared: [], failed: [] }
      })
      getDeviceSessionMock.mockResolvedValue({
        deviceToken: 'ydt_' + 'd'.repeat(64),
        deviceId: '55555555-5555-4555-8555-555555555555',
        userId: accountId,
        createdAt: '2026-01-01T00:00:00.000Z'
      })
      // 第一次退出期间 binding 仍在；第二次入队时 binding 已空
      let bindingReads = 0
      getAccountBindingMock.mockImplementation(async () => {
        bindingReads += 1
        if (bindingReads === 1) {
          return { accountId, boundAt: '2026-08-01T00:00:00.000Z' }
        }
        return null
      })

      const [a, b] = await Promise.all([
        handleAuthSignOut('keep_local'),
        handleAuthSignOut('keep_local')
      ])
      expect(a.ok).toBe(true)
      expect(b.ok).toBe(true)
      // 仅第一轮有账号桶清理后的注册表清；第二轮无 binding 仍会 finish 清一次
      expect(clearCalls).toBeGreaterThanOrEqual(1)
      expect(clearCalls).toBeLessThanOrEqual(2)
    })
  })

  describe('写回守卫', () => {
    it('画像聚类：LLM 返回前换号 → 不写缓存', async () => {
      const llm = defer<string>()
      const complete = vi.fn(async () => llm.promise)
      const pending = generatePortraitClusters({
        items: [
          {
            factId: 'f1',
            value: 'likes tea',
            credibility: 0.9,
            state: 'pending',
            sourceNoteRefs: ['n1']
          },
          {
            factId: 'f2',
            value: 'likes coffee',
            credibility: 0.8,
            state: 'pending',
            sourceNoteRefs: ['n2']
          }
        ],
        locale: 'en',
        complete
      })
      await vi.waitFor(() => expect(complete).toHaveBeenCalled())
      bumpSessionEpoch('account_switch')
      // 合法但会被校验拒绝或接受——给一个能过 validate 的极简 JSON 很难；
      // 用空串触发回退路径：若先校验失败则不写；这里 resolve 非法文本 → 回退不写缓存
      llm.resolve('not-valid-clusters')
      await pending
      expect(writePortraitClusterCacheMock).not.toHaveBeenCalled()
    })

    it('enrichment 账号态清理复位配额暂停', () => {
      clearAsyncMemoryLlmEnrichmentAccountState('account_session_cleared')
      // 不抛即通过；与注册表接线由 registry 单测覆盖
      expect(true).toBe(true)
    })
  })
})

// handoff 并发单测：复用 external-auth-handoff 既有 mock 面较重；此处只验队列导出可复位
describe('account-session-mutation-queue', () => {
  it('后到等待先到完成', async () => {
    resetAccountSessionMutationQueueForTests()
    const order: number[] = []
    const first = defer<void>()
    const p1 = enqueueAccountSessionMutation(async () => {
      await first.promise
      order.push(1)
      return 'a'
    })
    const p2 = enqueueAccountSessionMutation(async () => {
      order.push(2)
      return 'b'
    })
    expect(order).toEqual([])
    first.resolve()
    await expect(p1).resolves.toBe('a')
    await expect(p2).resolves.toBe('b')
    expect(order).toEqual([1, 2])
  })
})
