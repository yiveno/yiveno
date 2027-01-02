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
  resolveAccountContextMock,
  shouldRevalidateAuthSessionMock,
  writePortraitClusterCacheMock,
  writePortraitNarrativeCacheMock,
  writeChromeStorageLocalMock,
  requestWorkerEmbeddingsMock,
  getWorkerApiAccessTokenMock,
  clearEmbedTransientBreakerMock,
  setCachedEmbeddingReuseMock,
  hardDeleteManyMock,
  putEnrichmentCluesMock,
  getByIdMock,
  listByOwnerMock,
  remapLocalProfileMock,
  deleteRemoteAccountMock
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
  resolveAccountContextMock: vi.fn(),
  shouldRevalidateAuthSessionMock: vi.fn(async () => true),
  writePortraitClusterCacheMock: vi.fn(),
  writePortraitNarrativeCacheMock: vi.fn(),
  writeChromeStorageLocalMock: vi.fn(),
  requestWorkerEmbeddingsMock: vi.fn(),
  getWorkerApiAccessTokenMock: vi.fn(),
  clearEmbedTransientBreakerMock: vi.fn(),
  setCachedEmbeddingReuseMock: vi.fn(),
  hardDeleteManyMock: vi.fn(),
  putEnrichmentCluesMock: vi.fn(),
  getByIdMock: vi.fn(),
  listByOwnerMock: vi.fn(),
  remapLocalProfileMock: vi.fn(),
  deleteRemoteAccountMock: vi.fn()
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
  getPrivacyPrefs: getPrivacyPrefsMock,
  clearPrivacyPrefs: vi.fn(async () => undefined),
  ackCurrentPrivacyNotice: vi.fn()
}))

vi.mock('@/infrastructure/browser/website-page', () => ({
  getWebsiteBaseUrl: () => 'https://yiveno.com',
  openWebsiteLoginPage: vi.fn()
}))

vi.mock('@/infrastructure/storage/memory-vault-revision-storage', () => ({
  bumpMemoryVaultRevision: vi.fn(async () => undefined)
}))

vi.mock('@/application/memory/bookmark-sync-alignment-cache', () => ({
  invalidateBookmarkSyncAlignmentCache: vi.fn()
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
    listByOwner: listByOwnerMock,
    aggregateOwnerSyncCounts: vi.fn(async () => ({
      activeCount: 0,
      deletedCount: 0,
      excerptActiveCount: 0,
      bookmarkActiveCount: 0
    })),
    replaceOwnerItems: replaceOwnerItemsMock,
    putMany: putManyMock,
    putEnrichmentClues: putEnrichmentCluesMock,
    hardDeleteMany: hardDeleteManyMock,
    getById: getByIdMock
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
  remapLocalProfileToAccountIfNoPendingExcerpts: remapLocalProfileMock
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
  MEMORY_SYNC_PUSH_BATCH_SIZE: 200,
  fetchRemoteSyncStatus: fetchRemoteSyncStatusMock,
  pullRemoteMemoryItems: pullRemoteMemoryItemsMock,
  pullRemoteMemoryItemsPage: async (...args: unknown[]) => ({
    items: await pullRemoteMemoryItemsMock(...args),
    nextCursor: null,
    hasMore: false
  }),
  pushRemoteMemoryItems: pushRemoteMemoryItemsMock,
  pushRemoteMemoryItemsHttpBatch: pushRemoteMemoryItemsMock,
  replaceRemoteWithLocalItems: replaceRemoteWithLocalItemsMock,
  deleteRemoteAccount: deleteRemoteAccountMock
}))

vi.mock('@/infrastructure/sync/memory-cloud-sync-alarm', () => ({
  ensureMemoryCloudSyncAlarm: ensureMemoryCloudSyncAlarmMock
}))

vi.mock('@/infrastructure/browser/browser-online', () => ({
  readBrowserOnline: () => true
}))

vi.mock('@/application/auth/account-scoped-cache-registry', () => ({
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
  probeDeviceSessionAlive: vi.fn(async () => ({ kind: 'alive' as const, reason: 'ok' })),
  getExtensionApiBaseUrl: () => 'http://localhost:8787'
}))

vi.mock('@/infrastructure/auth/ensure-device-session-ready', () => ({
  ensureDeviceSessionReady: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/auth/clear-legacy-auth-session', () => ({
  clearLegacyAuthSessionIfNeeded: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/auth/auth-validation-timestamp', () => ({
  shouldRevalidateAuthSession: () => shouldRevalidateAuthSessionMock(),
  markAuthValidatedNow: vi.fn(async () => undefined),
  clearAuthValidationTimestamp: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/data-service/account-context-service', () => ({
  resolveAccountContext: (...args: unknown[]) => resolveAccountContextMock(...args),
  getPreferredNameSnapshot: vi.fn(async () => ''),
  clearAccountContextCaches: vi.fn()
}))

vi.mock('@/infrastructure/data-service/account-context-api-client', () => {
  class AccountContextHttpError extends Error {
    readonly status: number
    readonly code: string
    constructor(status: number, code: string) {
      super(code)
      this.name = 'AccountContextHttpError'
      this.status = status
      this.code = code
    }
  }
  return { AccountContextHttpError }
})

vi.mock('@/infrastructure/identity/residual-provenance-service', () => ({
  recordResidualProvenance: vi.fn(async () => undefined)
}))

vi.mock('@/application/onboarding/cold-start-enrichment-batch-store', () => ({
  clearColdStartEnrichmentBatchRemainder: vi.fn(async () => undefined),
  pauseColdStartEnrichmentBatchForQuota: vi.fn(async () => undefined),
  settleColdStartEnrichmentBatchItem: vi.fn(async () => null)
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

vi.mock('@/infrastructure/storage/portrait-narrative-cache-storage', () => ({
  readPortraitNarrativeCache: vi.fn(async () => null),
  writePortraitNarrativeCache: writePortraitNarrativeCacheMock
}))

vi.mock('@/infrastructure/ai/embed-api-client', () => ({
  requestWorkerEmbeddings: requestWorkerEmbeddingsMock,
  WORKER_EMBEDDING_MODEL: 'bge-m3'
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: getWorkerApiAccessTokenMock
}))

vi.mock('@/infrastructure/ai/embed-transient-circuit-breaker', async () => {
  const actual = await vi.importActual<
    typeof import('@/infrastructure/ai/embed-transient-circuit-breaker')
  >('@/infrastructure/ai/embed-transient-circuit-breaker')
  return {
    ...actual,
    clearEmbedTransientBreaker: clearEmbedTransientBreakerMock,
    isEmbedTransientBreakerOpen: vi.fn(async () => false),
    isEmbedTransientBreakerOpenSync: vi.fn(() => false)
  }
})

// 不 mock tripEmbedQuotaBreakerFromError：假绿用例须走真实 epoch 守卫

vi.mock('@/application/memory/memory-duplicate-reuse-cache', () => ({
  getCachedEmbeddingReuse: vi.fn(() => null),
  setCachedEmbeddingReuse: setCachedEmbeddingReuseMock,
  getEmbedReuseKey: vi.fn(() => 'reuse-key'),
  findMemoryEmbeddingDonor: vi.fn(async () => null),
  clearMemoryDuplicateReuseCaches: vi.fn(),
  getCachedEnrichmentReuse: vi.fn(() => null),
  setCachedEnrichmentReuse: vi.fn(),
  getEnrichmentReuseKey: vi.fn(() => null),
  getCachedDomainEnrichmentProfile: vi.fn(() => null),
  setCachedDomainEnrichmentProfile: vi.fn(),
  getDomainEnrichmentReuseKey: vi.fn(() => null),
  findMemoryEnrichmentDonor: vi.fn(async () => null)
}))

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings: vi.fn(async () => ({ aiFeaturesEnabled: true }))
}))

vi.mock('@/infrastructure/storage/chrome-storage-local', () => ({
  readChromeStorageLocal: vi.fn(async () => null),
  writeChromeStorageLocal: writeChromeStorageLocalMock,
  removeChromeStorageLocal: vi.fn(),
  writeChromeStorageLocalEntries: vi.fn()
}))

vi.mock('@/application/auth/flush-account-excerpts-to-cloud', () => ({
  flushAccountExcerptsToCloud: flushAccountExcerptsToCloudMock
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
import { generatePortraitNarrative } from '@/application/portrait/generate-portrait-narrative'
import {
  clearAsyncMemoryLlmEnrichmentAccountState,
  resetAsyncMemoryLlmEnrichmentQueueForTests
} from '@/application/memory/schedule-async-memory-llm-enrichment'
import {
  resetAsyncMemoryEmbeddingStateForTests,
  runAsyncMemoryEmbedding
} from '@/application/memory/schedule-async-memory-embedding'
import {
  isEmbedQuotaBreakerOpenSync,
  resetEmbedQuotaCircuitBreakerForTests
} from '@/infrastructure/ai/embed-quota-circuit-breaker'
import { handleDeleteAccount } from '@/background/handlers/account-vault-handlers'
import { applyIncomingDeviceSession } from '@/infrastructure/auth/apply-incoming-device-session'
import type { PortraitSummaryViewModel } from '@/core/portrait/render-portrait-summary'
import { WorkerApiError } from '@/infrastructure/ai/worker-api-error'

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
    writePortraitNarrativeCacheMock.mockResolvedValue(undefined)
    remapLocalProfileMock.mockResolvedValue({ remapped: false, activeExcerptCount: 0 })
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_' + 'a'.repeat(64))
    getByIdMock.mockResolvedValue(null)
    listByOwnerMock.mockResolvedValue([])
    putEnrichmentCluesMock.mockResolvedValue(undefined)
    hardDeleteManyMock.mockResolvedValue(0)
    clearEmbedTransientBreakerMock.mockResolvedValue(undefined)
    setCachedEmbeddingReuseMock.mockReturnValue(undefined)
    deleteRemoteAccountMock.mockResolvedValue({ deletedItems: 1, deletedBackups: 0 })
    resetEmbedQuotaCircuitBreakerForTests()
    resetAsyncMemoryEmbeddingStateForTests()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe('对齐路径在途退登/换号', () => {
    it('merge：云写回后换号 → 不写 prefs（且不整桶 replaceOwnerItems）', async () => {
      const cloud = defer<{ written: number }>()
      pushRemoteMemoryItemsMock.mockReturnValueOnce(cloud.promise)
      const remoteId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
      pullRemoteMemoryItemsMock.mockResolvedValueOnce([makeExcerpt(remoteId, accountId)])
      // pull 与 push 前各读一次 status；须同值，否则 gateReplaceDestructiveShrink 拒写
      fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 1 })

      const pending = handleSyncMergeLocalAndRemote({
        accountIdAtStart: accountId,
        epochAtStart: 0
      })
      await vi.waitFor(() => expect(pushRemoteMemoryItemsMock).toHaveBeenCalled())
      bumpSessionEpoch('account_switch')
      getAccountBindingMock.mockResolvedValue({
        accountId: otherAccountId,
        boundAt: '2026-08-02T00:00:00.000Z'
      })
      cloud.resolve({ written: 1 })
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
      // replace 路径两次 status 也须一致
      fetchRemoteSyncStatusMock.mockResolvedValue({ remoteCount: 0 })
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

    it('回迁期间同账号重连（token 已换）→ 放弃清理', async () => {
      const { enqueueDeviceInvalidRemap } = await import('@/application/auth/device-invalid-remap')
      // 入队后复核：getDeviceSession 返回新 token → 放弃
      getDeviceSessionMock.mockResolvedValue({
        ...device,
        deviceToken: 'ydt_' + 'c'.repeat(64)
      })
      getAccountBindingMock.mockResolvedValue({
        accountId,
        boundAt: '2026-01-01T00:00:00.000Z'
      })

      const cleanup = await enqueueDeviceInvalidRemap({
        deviceSession: device,
        accountId,
        reason: 'revoked'
      })
      expect(cleanup.aborted).toBe(true)
      expect(flushAccountExcerptsToCloudMock).not.toHaveBeenCalled()
      expect(clearDeviceSessionMock).not.toHaveBeenCalled()
      expect(clearExtensionUninstallRevokeMock).not.toHaveBeenCalled()
    })

    it('正常 invalid → flush 后 bump、清卸载票、清会话；GET_AUTH_STATE 见已清会话', async () => {
      const { enqueueDeviceInvalidRemap } = await import('@/application/auth/device-invalid-remap')
      const { AccountContextHttpError } =
        await import('@/infrastructure/data-service/account-context-api-client')
      const epochBefore = getSessionEpoch()
      getDeviceSessionMock.mockResolvedValue(device)
      getAccountBindingMock.mockResolvedValue({
        accountId,
        boundAt: '2026-01-01T00:00:00.000Z'
      })
      getSyncPrefsMock.mockResolvedValue({ enabled: false })

      const cleanup = await enqueueDeviceInvalidRemap({
        deviceSession: device,
        accountId,
        reason: 'revoked'
      })
      expect(cleanup.aborted).toBe(false)
      expect(flushAccountExcerptsToCloudMock).toHaveBeenCalledWith(accountId)
      expect(getSessionEpoch()).toBe(epochBefore + 1)
      expect(clearExtensionUninstallRevokeMock).toHaveBeenCalledWith({ revokeRemote: false })
      expect(clearDeviceSessionMock).toHaveBeenCalled()
      expect(clearAllAccountScopedCachesMock).toHaveBeenCalledWith('device_invalid')

      // handler：context 401 后会话已清 → signedOut
      getDeviceSessionMock.mockResolvedValueOnce(device).mockResolvedValue(null)
      getAccountBindingMock
        .mockResolvedValueOnce({ accountId, boundAt: '2026-01-01T00:00:00.000Z' })
        .mockResolvedValue(null)
      resolveAccountContextMock.mockRejectedValue(new AccountContextHttpError(401, 'revoked'))
      const result = await handleGetAuthState()
      expect(result.ok && result.signedIn === false).toBe(true)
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
    it('画像聚类：合法 JSON 在途换号 → 真走到守卫且不写缓存', async () => {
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
      // 合法分区 JSON：校验通过后必经 epoch 守卫；删守卫则本测必红
      llm.resolve(
        JSON.stringify({
          clusters: [{ label: 'Habits', items: ['likes tea', 'likes coffee'] }]
        })
      )
      const result = await pending
      expect(result.source).toBe('llm')
      expect(writePortraitClusterCacheMock).not.toHaveBeenCalled()
    })

    it('画像 narrative：合法文案在途换号 → 不写缓存', async () => {
      const llm = defer<string>()
      const complete = vi.fn(async () => llm.promise)
      const view: PortraitSummaryViewModel = {
        empty: false,
        emptyText: '',
        introText: 'intro',
        summaryText: '比较确定的是，你喜欢 github.com。',
        groups: [
          {
            key: 'verified',
            title: '已核实',
            narrative: '你喜欢 github.com。',
            items: [
              {
                factId: 'f1',
                line: '你喜欢 github.com。',
                inPortrait: true,
                pendingInference: false,
                value: 'github.com',
                credibility: 0.9,
                state: 'verified'
              }
            ]
          }
        ],
        pendingNarrative: '',
        clusters: [],
        hiddenPendingItems: [],
        hiddenPendingCount: 0,
        factSignature: 'sig-race'
      }
      const pending = generatePortraitNarrative({
        view,
        locale: 'zh_CN',
        complete
      })
      await vi.waitFor(() => expect(complete).toHaveBeenCalled())
      bumpSessionEpoch('account_switch')
      llm.resolve('比较确定的是，你喜欢 github.com。')
      const result = await pending
      expect(result.source).toBe('llm')
      expect(writePortraitNarrativeCacheMock).not.toHaveBeenCalled()
    })

    it('enrichment 账号态清理 await 冷启动批次收口', async () => {
      await expect(
        clearAsyncMemoryLlmEnrichmentAccountState('account_session_cleared')
      ).resolves.toBeUndefined()
    })
  })

  describe('0B.3 remap 前代际 + 删号串行 + embed', () => {
    it('merge：fetchRemoteSyncStatus 在途换号 → 不 remap / 不写 IDB，返回 generation_invalidated', async () => {
      const status = defer<{ remoteCount: number }>()
      fetchRemoteSyncStatusMock.mockReturnValueOnce(status.promise)
      const pending = handleSyncMergeLocalAndRemote({
        accountIdAtStart: accountId,
        epochAtStart: 0
      })
      await vi.waitFor(() => expect(fetchRemoteSyncStatusMock).toHaveBeenCalled())
      bumpSessionEpoch('account_switch')
      getAccountBindingMock.mockResolvedValue({
        accountId: otherAccountId,
        boundAt: '2026-08-02T00:00:00.000Z'
      })
      status.resolve({ remoteCount: 0 })
      const result = await pending
      expect(result.ok).toBe(false)
      if (!result.ok) {
        expect(result.error).toBe('generation_invalidated')
      }
      expect(remapLocalProfileMock).not.toHaveBeenCalled()
      expect(replaceOwnerItemsMock).not.toHaveBeenCalled()
    })

    it('换号关闹钟；同账号 token 覆盖不关闹钟', async () => {
      getAccountBindingMock.mockResolvedValue({
        accountId,
        boundAt: '2026-08-01T00:00:00.000Z'
      })
      await applyIncomingDeviceSession({
        deviceSession: {
          deviceToken: 'ydt_' + 'e'.repeat(64),
          deviceId: '66666666-6666-4666-8666-666666666666',
          userId: otherAccountId,
          createdAt: '2026-01-02T00:00:00.000Z'
        },
        bindAccountId: otherAccountId,
        clearAccountScopedCaches: clearAllAccountScopedCachesMock
      })
      expect(ensureMemoryCloudSyncAlarmMock).toHaveBeenCalledWith(false)

      ensureMemoryCloudSyncAlarmMock.mockClear()
      await applyIncomingDeviceSession({
        deviceSession: {
          deviceToken: 'ydt_' + 'f'.repeat(64),
          deviceId: '66666666-6666-4666-8666-666666666666',
          userId: otherAccountId,
          createdAt: '2026-01-02T00:00:00.000Z'
        }
      })
      expect(ensureMemoryCloudSyncAlarmMock).not.toHaveBeenCalled()
    })

    it('删号与 handoff 串行：远端删号后会话已换 → 不清新账号', async () => {
      const device = {
        deviceToken: 'ydt_' + 'a'.repeat(64),
        deviceId: '77777777-7777-4777-8777-777777777777',
        userId: accountId,
        createdAt: '2026-01-01T00:00:00.000Z'
      }
      getDeviceSessionMock.mockResolvedValue(device)
      const remote = defer<{ deletedItems: number; deletedBackups: number }>()
      deleteRemoteAccountMock.mockReturnValueOnce(remote.promise)

      const deletePending = handleDeleteAccount()
      await vi.waitFor(() => expect(deleteRemoteAccountMock).toHaveBeenCalled())

      // handoff 落地换号（删号仍在远端 await）
      getDeviceSessionMock.mockResolvedValue({
        ...device,
        deviceToken: 'ydt_' + 'z'.repeat(64),
        userId: otherAccountId
      })
      getAccountBindingMock.mockResolvedValue({
        accountId: otherAccountId,
        boundAt: '2026-08-02T00:00:00.000Z'
      })
      remote.resolve({ deletedItems: 1, deletedBackups: 0 })
      const result = await deletePending
      expect(result.ok).toBe(true)
      if (result.ok) {
        expect(result.clearedLocalCount).toBe(0)
      }
      expect(purgeOwnerLocalDataMock).not.toHaveBeenCalled()
      expect(clearDeviceSessionMock).not.toHaveBeenCalled()
    })

    it('embedding 成功在途换号 → 不清瞬时熔断、不写复用缓存', async () => {
      const item = makeExcerpt('cccccccc-cccc-4ccc-8ccc-cccccccccccc', accountId)
      getByIdMock.mockResolvedValue(item)
      const embed = defer<{
        embeddings: number[][]
        model: string
        dim: number
      }>()
      requestWorkerEmbeddingsMock.mockReturnValueOnce(embed.promise)
      const pending = runAsyncMemoryEmbedding(item.id)
      await vi.waitFor(() => expect(requestWorkerEmbeddingsMock).toHaveBeenCalled())
      bumpSessionEpoch('account_switch')
      embed.resolve({
        embeddings: [Array.from({ length: 8 }, (_, i) => i / 8)],
        model: 'bge-m3',
        dim: 8
      })
      await pending
      expect(clearEmbedTransientBreakerMock).not.toHaveBeenCalled()
      expect(setCachedEmbeddingReuseMock).not.toHaveBeenCalled()
    })

    it('embedding 失败在途换号 → 不熔断新账号配额', async () => {
      const item = makeExcerpt('dddddddd-dddd-4ddd-8ddd-dddddddddddd', accountId)
      getByIdMock.mockResolvedValue(item)
      const embed = defer<never>()
      requestWorkerEmbeddingsMock.mockReturnValueOnce(embed.promise)
      const pending = runAsyncMemoryEmbedding(item.id)
      await vi.waitFor(() => expect(requestWorkerEmbeddingsMock).toHaveBeenCalled())
      bumpSessionEpoch('account_switch')
      embed.reject(new WorkerApiError('quota_exceeded', { status: 429 }))
      await pending
      // 真实 tripEmbedQuotaBreakerFromError + 旧 epoch → 熔断器不得开启
      expect(isEmbedQuotaBreakerOpenSync()).toBe(false)
      expect(hardDeleteManyMock).not.toHaveBeenCalled()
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
