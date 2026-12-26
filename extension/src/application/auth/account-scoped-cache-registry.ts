/**
 * 账号级缓存清理注册表。
 * 退出 / 换号 / device invalid / 删号共用；设备级与全局级不登记。
 * 新增账号级缓存必须在此登记，否则契约测试拦截。
 *
 * 清单内 clearOnSignOut 完整 key 须出现在本表 storageKeys（契约测断言）。
 * 值取自 @yiveno/types STORAGE_KEYS（跨端单点）。
 */

import { STORAGE_KEYS } from '@yiveno/types'
import { clearAsyncMemoryEmbeddingAccountState } from '@/application/memory/schedule-async-memory-embedding'
import { clearAsyncMemoryLlmEnrichmentAccountState } from '@/application/memory/schedule-async-memory-llm-enrichment'
import { clearMemoryDuplicateReuseCaches } from '@/application/memory/memory-duplicate-reuse-cache'
import { invalidateBookmarkVaultTreeCache } from '@/application/memory/bookmark-vault-tree-cache'
import { invalidateBookmarkSyncAlignmentCache } from '@/application/memory/bookmark-sync-alignment-cache-state'
import { clearClueUrlVaultTitleCache } from '@/infrastructure/memory/clue-url-vault-title-cache'
import { clearLlmParseCache } from '@/core/recall/understand/llm-parse-cache'
import { clearAuthValidationTimestamp } from '@/infrastructure/auth/auth-validation-timestamp'
import { clearHostedQuotaBackoff } from '@/infrastructure/ai/hosted-quota-api-client'
import { clearEmbedCache } from '@/infrastructure/ai/embed-api-client'
import { clearEmbedQuotaBreaker } from '@/infrastructure/ai/embed-quota-circuit-breaker'
import { clearEmbedTransientBreaker } from '@/infrastructure/ai/embed-transient-circuit-breaker'
import { clearSubscriptionSnapshot } from '@/infrastructure/identity/subscription-service'
import {
  clearAccountContextBackoff,
  clearAccountContextCaches
} from '@/infrastructure/data-service/account-context-service'
import { resetSyncPrefsToDefault } from '@/infrastructure/identity/sync-prefs-service'
import { clearPortraitClusterCache } from '@/infrastructure/storage/portrait-cluster-cache-storage'
import { clearPortraitNarrativeCache } from '@/infrastructure/storage/portrait-narrative-cache-storage'
import { clearGsClueSamplesCache } from '@/infrastructure/storage/gs-clue-samples-storage'
import { clearContentExtractOwnerScanStatus } from '@/infrastructure/storage/content-extract-owner-scan-status-storage'
import { clearExcerptMediaRepairInventoryCache } from '@/infrastructure/storage/excerpt-media-repair-inventory-cache'
import { clearExcerptMediaRepairJob } from '@/infrastructure/storage/excerpt-media-repair-job-storage'
import { clearPendingCaptureNotes } from '@/infrastructure/storage/capture-note-pending-storage'
import { CAPTURE_NOTE_PENDING_STORAGE_KEY } from '@/core/memory/capture-note-pending'
import { clearImportBatchesStorage } from '@/application/import/import-batch-record'
import { IMPORT_BATCHES_STORAGE_KEY } from '@/application/import/import-types'
import { logger } from '@/infrastructure/logging/logger'

export type AccountScopedCacheClearer = {
  /** 稳定 id（日志 / 失败汇总） */
  id: string
  /** 关联的 storage key（内存-only 可空数组）；契约测试用 */
  storageKeys: readonly string[]
  /** 清理函数；抛错不阻断其余项 */
  clear: () => void | Promise<void>
}

/**
 * 账号级 storage / 内存缓存闭集。
 * 新增账号级 key → 必须追加本表 + clearer；见契约测试。
 */
export const ACCOUNT_SCOPED_CACHE_CLEARERS: readonly AccountScopedCacheClearer[] = [
  {
    id: 'subscriptionSnapshot',
    storageKeys: [STORAGE_KEYS.SUBSCRIPTION_SNAPSHOT],
    clear: () => clearSubscriptionSnapshot()
  },
  {
    id: 'accountDataEnvelopes',
    storageKeys: [
      STORAGE_KEYS.DATA_ACCOUNT_CONTEXT,
      STORAGE_KEYS.DATA_ACCOUNT_SUBSCRIPTION,
      STORAGE_KEYS.DATA_ACCOUNT_PREFERRED_NAME,
      STORAGE_KEYS.DATA_AI_HOSTED_QUOTA
    ],
    clear: () => clearAccountContextCaches()
  },
  {
    id: 'authValidationTimestamp',
    storageKeys: [STORAGE_KEYS.AUTH_LAST_VALIDATED_AT, STORAGE_KEYS.AUTH_LAST_REFRESHED_AT],
    clear: () => clearAuthValidationTimestamp()
  },
  {
    id: 'syncPrefsAndRuntime',
    storageKeys: [STORAGE_KEYS.SYNC_PREFS, STORAGE_KEYS.SYNC_RUNTIME],
    clear: async () => {
      await resetSyncPrefsToDefault()
    }
  },
  {
    id: 'hostedQuotaBackoff',
    storageKeys: [STORAGE_KEYS.HOSTED_QUOTA_BACKOFF],
    clear: () => clearHostedQuotaBackoff()
  },
  {
    id: 'accountContextBackoff',
    storageKeys: [STORAGE_KEYS.ACCOUNT_CONTEXT_BACKOFF],
    clear: () => clearAccountContextBackoff()
  },
  {
    id: 'llmParseCache',
    storageKeys: [STORAGE_KEYS.LLM_PARSE_CACHE],
    clear: () => {
      clearLlmParseCache()
    }
  },
  {
    id: 'embedQuotaBreaker',
    storageKeys: [STORAGE_KEYS.EMBED_QUOTA_BREAKER],
    clear: () => clearEmbedQuotaBreaker('account_session_cleared')
  },
  {
    id: 'embedTransientBreaker',
    storageKeys: [STORAGE_KEYS.EMBED_TRANSIENT_BREAKER],
    clear: () => clearEmbedTransientBreaker('account_session_cleared')
  },
  {
    id: 'bookmarkSyncAlignmentCache',
    storageKeys: [],
    clear: () => {
      invalidateBookmarkSyncAlignmentCache()
    }
  },
  {
    id: 'portraitClusterCache',
    storageKeys: [STORAGE_KEYS.PORTRAIT_CLUSTER_CACHE],
    clear: () => clearPortraitClusterCache()
  },
  {
    id: 'portraitNarrativeCache',
    storageKeys: [STORAGE_KEYS.PORTRAIT_NARRATIVE_CACHE],
    clear: () => clearPortraitNarrativeCache()
  },
  {
    id: 'memoryDuplicateReuseCache',
    storageKeys: [],
    clear: () => {
      clearMemoryDuplicateReuseCaches()
    }
  },
  {
    id: 'asyncMemoryLlmEnrichment',
    storageKeys: [],
    clear: () => clearAsyncMemoryLlmEnrichmentAccountState('account_session_cleared')
  },
  {
    id: 'asyncMemoryEmbedding',
    storageKeys: [],
    clear: () => {
      clearAsyncMemoryEmbeddingAccountState('account_session_cleared')
    }
  },
  {
    id: 'bookmarkVaultTreeCache',
    storageKeys: [],
    clear: () => {
      invalidateBookmarkVaultTreeCache()
    }
  },
  {
    id: 'vaultTitleCache',
    storageKeys: [],
    clear: () => {
      clearClueUrlVaultTitleCache()
    }
  },
  {
    id: 'embedCacheByToken',
    storageKeys: [],
    clear: () => {
      clearEmbedCache()
    }
  },
  {
    id: 'gsClueSamples',
    storageKeys: ['yiveno.gsClueSamples.v1'],
    clear: () => clearGsClueSamplesCache()
  },
  {
    id: 'contentExtractOwnerScanStatus',
    storageKeys: ['yiveno.contentExtractOwnerScanStatus'],
    clear: () => clearContentExtractOwnerScanStatus()
  },
  {
    id: 'excerptMediaRepairInventory',
    storageKeys: ['yiveno.excerptMediaRepairInventoryCache'],
    clear: () => clearExcerptMediaRepairInventoryCache()
  },
  {
    id: 'excerptMediaRepairJob',
    storageKeys: ['yiveno.excerptMediaRepairJob'],
    clear: () => clearExcerptMediaRepairJob()
  },
  {
    id: 'captureNotePending',
    storageKeys: [CAPTURE_NOTE_PENDING_STORAGE_KEY],
    clear: () => clearPendingCaptureNotes()
  },
  {
    id: 'importBatches',
    storageKeys: [IMPORT_BATCHES_STORAGE_KEY],
    clear: () => clearImportBatchesStorage()
  }
]

/** 注册表全部 storage key 扁平列表（契约 / 诊断）。 */
export function listAccountScopedStorageKeys(): readonly string[] {
  const keys: string[] = []
  for (const entry of ACCOUNT_SCOPED_CACHE_CLEARERS) {
    for (const key of entry.storageKeys) {
      keys.push(key)
    }
  }
  return keys
}

export type ClearAccountScopedCachesResult = {
  /** 成功清理的 id */
  cleared: string[]
  /** 抛错的 id */
  failed: string[]
}

/**
 * 执行注册表全部清理。单项失败不阻断其余；汇总失败项。
 */
export async function clearAllAccountScopedCaches(
  reason: string
): Promise<ClearAccountScopedCachesResult> {
  const cleared: string[] = []
  const failed: string[] = []
  for (const entry of ACCOUNT_SCOPED_CACHE_CLEARERS) {
    try {
      await entry.clear()
      cleared.push(entry.id)
    } catch (error) {
      failed.push(entry.id)
      logger.warn('Auth', '账号级缓存清理单项失败（继续其余）', {
        reason,
        id: entry.id,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }
  logger.info('Auth', '账号级缓存清理完成', {
    reason,
    clearedCount: cleared.length,
    failedCount: failed.length,
    failed
  })
  return { cleared, failed }
}
