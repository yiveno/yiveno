import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  clearSubscriptionSnapshotMock,
  clearAuthValidationTimestampMock,
  resetSyncPrefsToDefaultMock,
  clearHostedQuotaBackoffMock,
  clearAccountContextBackoffMock,
  clearLlmParseCacheMock,
  clearEmbedQuotaBreakerMock,
  clearEmbedTransientBreakerMock,
  invalidateBookmarkSyncAlignmentCacheMock,
  clearPortraitClusterCacheMock,
  clearPortraitNarrativeCacheMock,
  clearMemoryDuplicateReuseCachesMock,
  clearAsyncMemoryLlmEnrichmentAccountStateMock,
  clearAsyncMemoryEmbeddingAccountStateMock,
  invalidateBookmarkVaultTreeCacheMock,
  clearClueUrlVaultTitleCacheMock,
  clearEmbedCacheMock,
  clearGsClueSamplesCacheMock,
  clearContentExtractOwnerScanStatusMock,
  clearExcerptMediaRepairInventoryCacheMock,
  clearExcerptMediaRepairJobMock,
  clearPendingCaptureNotesMock,
  clearAccountContextCachesMock,
  clearImportBatchesStorageMock
} = vi.hoisted(() => ({
  clearSubscriptionSnapshotMock: vi.fn(),
  clearAuthValidationTimestampMock: vi.fn(),
  resetSyncPrefsToDefaultMock: vi.fn(),
  clearHostedQuotaBackoffMock: vi.fn(),
  clearAccountContextBackoffMock: vi.fn(),
  clearLlmParseCacheMock: vi.fn(),
  clearEmbedQuotaBreakerMock: vi.fn(),
  clearEmbedTransientBreakerMock: vi.fn(),
  invalidateBookmarkSyncAlignmentCacheMock: vi.fn(),
  clearPortraitClusterCacheMock: vi.fn(),
  clearPortraitNarrativeCacheMock: vi.fn(),
  clearMemoryDuplicateReuseCachesMock: vi.fn(),
  clearAsyncMemoryLlmEnrichmentAccountStateMock: vi.fn(),
  clearAsyncMemoryEmbeddingAccountStateMock: vi.fn(),
  invalidateBookmarkVaultTreeCacheMock: vi.fn(),
  clearClueUrlVaultTitleCacheMock: vi.fn(),
  clearEmbedCacheMock: vi.fn(),
  clearGsClueSamplesCacheMock: vi.fn(),
  clearContentExtractOwnerScanStatusMock: vi.fn(),
  clearExcerptMediaRepairInventoryCacheMock: vi.fn(),
  clearExcerptMediaRepairJobMock: vi.fn(),
  clearPendingCaptureNotesMock: vi.fn(),
  clearAccountContextCachesMock: vi.fn(),
  clearImportBatchesStorageMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/subscription-service', () => ({
  clearSubscriptionSnapshot: clearSubscriptionSnapshotMock
}))

vi.mock('@/infrastructure/data-service/account-context-service', () => ({
  clearAccountContextCaches: clearAccountContextCachesMock,
  clearAccountContextBackoff: clearAccountContextBackoffMock
}))

vi.mock('@/infrastructure/auth/auth-validation-timestamp', () => ({
  clearAuthValidationTimestamp: clearAuthValidationTimestampMock,
  AUTH_LAST_VALIDATED_AT_KEY: 'yiveno:auth_last_validated_at',
  AUTH_LAST_REFRESHED_AT_KEY: 'yiveno:auth_last_refreshed_at'
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  resetSyncPrefsToDefault: resetSyncPrefsToDefaultMock
}))

vi.mock('@/infrastructure/ai/hosted-quota-api-client', () => ({
  clearHostedQuotaBackoff: clearHostedQuotaBackoffMock,
  HOSTED_QUOTA_BACKOFF_STORAGE_KEY: 'yiveno:hosted_quota_backoff'
}))

vi.mock('@/core/recall/understand/llm-parse-cache', () => ({
  clearLlmParseCache: clearLlmParseCacheMock
}))

vi.mock('@/infrastructure/ai/embed-quota-circuit-breaker', () => ({
  clearEmbedQuotaBreaker: clearEmbedQuotaBreakerMock,
  EMBED_QUOTA_BREAKER_STORAGE_KEY: 'yiveno.embedQuotaBreaker'
}))

vi.mock('@/infrastructure/ai/embed-transient-circuit-breaker', () => ({
  clearEmbedTransientBreaker: clearEmbedTransientBreakerMock,
  EMBED_TRANSIENT_BREAKER_STORAGE_KEY: 'yiveno.embedTransientBreaker'
}))

vi.mock('@/application/memory/bookmark-sync-alignment-cache-state', () => ({
  invalidateBookmarkSyncAlignmentCache: invalidateBookmarkSyncAlignmentCacheMock
}))

vi.mock('@/infrastructure/storage/portrait-cluster-cache-storage', () => ({
  clearPortraitClusterCache: clearPortraitClusterCacheMock,
  PORTRAIT_CLUSTER_CACHE_STORAGE_KEY: 'yiveno.portraitClusterCache'
}))

vi.mock('@/infrastructure/storage/portrait-narrative-cache-storage', () => ({
  clearPortraitNarrativeCache: clearPortraitNarrativeCacheMock,
  PORTRAIT_NARRATIVE_CACHE_STORAGE_KEY: 'yiveno.portraitNarrativeCache'
}))

vi.mock('@/application/memory/memory-duplicate-reuse-cache', () => ({
  clearMemoryDuplicateReuseCaches: clearMemoryDuplicateReuseCachesMock
}))

vi.mock('@/application/memory/schedule-async-memory-llm-enrichment', () => ({
  clearAsyncMemoryLlmEnrichmentAccountState: clearAsyncMemoryLlmEnrichmentAccountStateMock
}))

vi.mock('@/application/memory/schedule-async-memory-embedding', () => ({
  clearAsyncMemoryEmbeddingAccountState: clearAsyncMemoryEmbeddingAccountStateMock
}))

vi.mock('@/application/memory/bookmark-vault-tree-cache', () => ({
  invalidateBookmarkVaultTreeCache: invalidateBookmarkVaultTreeCacheMock
}))

vi.mock('@/infrastructure/memory/clue-url-vault-title-cache', () => ({
  clearClueUrlVaultTitleCache: clearClueUrlVaultTitleCacheMock
}))

vi.mock('@/infrastructure/ai/embed-api-client', () => ({
  clearEmbedCache: clearEmbedCacheMock
}))

vi.mock('@/infrastructure/storage/gs-clue-samples-storage', () => ({
  clearGsClueSamplesCache: clearGsClueSamplesCacheMock,
  GS_CLUE_SAMPLES_SESSION_KEY: 'yiveno.gsClueSamples.v1'
}))

vi.mock('@/infrastructure/storage/content-extract-owner-scan-status-storage', () => ({
  clearContentExtractOwnerScanStatus: clearContentExtractOwnerScanStatusMock,
  CONTENT_EXTRACT_OWNER_SCAN_STATUS_SESSION_KEY: 'yiveno.contentExtractOwnerScanStatus'
}))

vi.mock('@/infrastructure/storage/excerpt-media-repair-inventory-cache', () => ({
  clearExcerptMediaRepairInventoryCache: clearExcerptMediaRepairInventoryCacheMock,
  EXCERPT_MEDIA_REPAIR_INVENTORY_CACHE_KEY: 'yiveno.excerptMediaRepairInventoryCache'
}))

vi.mock('@/infrastructure/storage/excerpt-media-repair-job-storage', () => ({
  clearExcerptMediaRepairJob: clearExcerptMediaRepairJobMock,
  EXCERPT_MEDIA_REPAIR_JOB_KEY: 'yiveno.excerptMediaRepairJob'
}))

vi.mock('@/infrastructure/storage/capture-note-pending-storage', () => ({
  clearPendingCaptureNotes: clearPendingCaptureNotesMock,
  CAPTURE_NOTE_PENDING_STORAGE_KEY: 'yiveno.captureNotePending'
}))

vi.mock('@/application/import/import-batch-record', () => ({
  clearImportBatchesStorage: clearImportBatchesStorageMock
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import {
  ACCOUNT_SCOPED_CACHE_CLEARERS,
  clearAllAccountScopedCaches,
  listAccountScopedStorageKeys
} from '@/application/auth/account-scoped-cache-registry'

describe('account-scoped-cache-registry', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearSubscriptionSnapshotMock.mockResolvedValue(undefined)
    clearAuthValidationTimestampMock.mockResolvedValue(undefined)
    resetSyncPrefsToDefaultMock.mockResolvedValue({ enabled: false })
    clearHostedQuotaBackoffMock.mockResolvedValue(undefined)
    clearAccountContextBackoffMock.mockResolvedValue(undefined)
    clearPortraitClusterCacheMock.mockResolvedValue(undefined)
    clearPortraitNarrativeCacheMock.mockResolvedValue(undefined)
    clearGsClueSamplesCacheMock.mockResolvedValue(undefined)
    clearContentExtractOwnerScanStatusMock.mockResolvedValue(undefined)
    clearExcerptMediaRepairInventoryCacheMock.mockResolvedValue(undefined)
    clearExcerptMediaRepairJobMock.mockResolvedValue(undefined)
    clearPendingCaptureNotesMock.mockResolvedValue(undefined)
    clearAccountContextCachesMock.mockResolvedValue(undefined)
    clearImportBatchesStorageMock.mockResolvedValue(undefined)
  })

  it('注册表覆盖审计点名项与 storage key', () => {
    const ids = ACCOUNT_SCOPED_CACHE_CLEARERS.map(e => e.id)
    expect(ids).toEqual(
      expect.arrayContaining([
        'subscriptionSnapshot',
        'accountDataEnvelopes',
        'authValidationTimestamp',
        'syncPrefsAndRuntime',
        'hostedQuotaBackoff',
        'accountContextBackoff',
        'llmParseCache',
        'embedQuotaBreaker',
        'embedTransientBreaker',
        'bookmarkSyncAlignmentCache',
        'portraitClusterCache',
        'portraitNarrativeCache',
        'memoryDuplicateReuseCache',
        'asyncMemoryLlmEnrichment',
        'asyncMemoryEmbedding',
        'bookmarkVaultTreeCache',
        'vaultTitleCache',
        'embedCacheByToken',
        'gsClueSamples',
        'contentExtractOwnerScanStatus',
        'excerptMediaRepairInventory',
        'excerptMediaRepairJob',
        'importBatches'
      ])
    )
    const keys = listAccountScopedStorageKeys()
    expect(keys).toEqual(
      expect.arrayContaining([
        'yiveno.subscriptionSnapshot',
        'yiveno.data.account.context',
        'yiveno.data.account.subscription',
        'yiveno.data.account.preferred_name',
        'yiveno.data.ai.hosted_quota',
        'yiveno:hosted_quota_backoff',
        'yiveno:account_context_backoff',
        'yiveno.embedQuotaBreaker',
        'yiveno.embedTransientBreaker',
        'yiveno:sync_prefs',
        'yiveno:sync_runtime',
        'yiveno.gsClueSamples.v1',
        'yiveno.contentExtractOwnerScanStatus',
        'yiveno.excerptMediaRepairInventoryCache',
        'yiveno.excerptMediaRepairJob'
      ])
    )
  })

  it('clearAll 执行全部 clearer', async () => {
    const result = await clearAllAccountScopedCaches('sign_out')
    expect(result.failed).toEqual([])
    expect(result.cleared).toHaveLength(ACCOUNT_SCOPED_CACHE_CLEARERS.length)
    expect(clearSubscriptionSnapshotMock).toHaveBeenCalledOnce()
    expect(clearAccountContextCachesMock).toHaveBeenCalledOnce()
    expect(clearAuthValidationTimestampMock).toHaveBeenCalledOnce()
    expect(resetSyncPrefsToDefaultMock).toHaveBeenCalledOnce()
    expect(clearHostedQuotaBackoffMock).toHaveBeenCalledOnce()
    expect(clearAccountContextBackoffMock).toHaveBeenCalledOnce()
    expect(clearLlmParseCacheMock).toHaveBeenCalledOnce()
    expect(clearEmbedQuotaBreakerMock).toHaveBeenCalledWith('account_session_cleared')
    expect(clearEmbedTransientBreakerMock).toHaveBeenCalledWith('account_session_cleared')
    expect(invalidateBookmarkSyncAlignmentCacheMock).toHaveBeenCalledOnce()
    expect(clearPortraitClusterCacheMock).toHaveBeenCalledOnce()
    expect(clearPortraitNarrativeCacheMock).toHaveBeenCalledOnce()
    expect(clearMemoryDuplicateReuseCachesMock).toHaveBeenCalledOnce()
    expect(clearAsyncMemoryLlmEnrichmentAccountStateMock).toHaveBeenCalledWith(
      'account_session_cleared'
    )
    expect(clearAsyncMemoryEmbeddingAccountStateMock).toHaveBeenCalledWith(
      'account_session_cleared'
    )
    expect(invalidateBookmarkVaultTreeCacheMock).toHaveBeenCalledOnce()
    expect(clearClueUrlVaultTitleCacheMock).toHaveBeenCalledOnce()
    expect(clearEmbedCacheMock).toHaveBeenCalledOnce()
    expect(clearGsClueSamplesCacheMock).toHaveBeenCalledOnce()
    expect(clearContentExtractOwnerScanStatusMock).toHaveBeenCalledOnce()
    expect(clearExcerptMediaRepairInventoryCacheMock).toHaveBeenCalledOnce()
    expect(clearExcerptMediaRepairJobMock).toHaveBeenCalledOnce()
    expect(clearImportBatchesStorageMock).toHaveBeenCalledOnce()
  })

  it('单项清理抛错不阻断其余项', async () => {
    clearSubscriptionSnapshotMock.mockRejectedValue(new Error('boom'))
    const result = await clearAllAccountScopedCaches('account_switch')
    expect(result.failed).toEqual(['subscriptionSnapshot'])
    expect(result.cleared.length).toBe(ACCOUNT_SCOPED_CACHE_CLEARERS.length - 1)
    expect(clearHostedQuotaBackoffMock).toHaveBeenCalledOnce()
    expect(clearAccountContextBackoffMock).toHaveBeenCalledOnce()
    expect(clearLlmParseCacheMock).toHaveBeenCalledOnce()
    expect(clearEmbedCacheMock).toHaveBeenCalledOnce()
  })
})
