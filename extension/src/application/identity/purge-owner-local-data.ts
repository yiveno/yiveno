/**
 * owner 整桶销毁编排：与 `replaceOwnerItems`（条目替换）边界分离。
 * 注销 / 清库 / 退出 clear_local / 登录迁移 Delete 走本入口。
 *
 * 不变量：各表 best-effort 续清（禁止 fail-fast 半毁）；任一步失败落盘
 * `pending_vault_purge` 供 SW 启动补清，并向调用方抛错（禁止假报成功）。
 */

import {
  cancelBehaviorHistoryImport,
  clearBehaviorHistoryImportState
} from '@/application/behavior/import-behavior-history-service'
import { normalizeOwnerBucketId } from '@/core/identity/owner-bucket-id'
import { clearRecallTelemetryEvents } from '@/infrastructure/analytics/recall-telemetry-store'
import {
  ACTIVE_INDEX_BACKFILL_META_STORE,
  EXCERPT_DEDUPE_META_STORE,
  SAVED_AT_BACKFILL_META_STORE
} from '@/infrastructure/indexeddb/constants'
import { behaviorStatsRepository } from '@/infrastructure/indexeddb/behavior-stats-repository'
import { dreamingDuplicateGroupRepository } from '@/infrastructure/indexeddb/dreaming-duplicate-group-repository'
import { keywordIndexRepository } from '@/infrastructure/indexeddb/keyword-index-repository'
import { initializeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryLinkStatusRepository } from '@/infrastructure/indexeddb/memory-link-status-repository'
import { memoryNoteEmbeddingRepository } from '@/infrastructure/indexeddb/memory-note-embedding-repository'
import { memoryNotesMetaRepository } from '@/infrastructure/indexeddb/memory-notes-meta-repository'
import { memoryNotesRepository } from '@/infrastructure/indexeddb/memory-notes-repository'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import { pagePreviewRepository } from '@/infrastructure/indexeddb/page-preview-repository'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import { bookmarkNoteAnnotationRepository } from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import { noteEntryRepository } from '@/infrastructure/indexeddb/note-entry-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import { regionPreviewRepository } from '@/infrastructure/indexeddb/region-preview-repository'
import {
  removeOwnersFromPendingVaultPurge,
  writePendingVaultPurge
} from '@/infrastructure/identity/pending-vault-purge-storage'
import { clearPortraitSuppressionsForOwner } from '@/infrastructure/storage/portrait-suppression-storage'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'
import { clearPortraitClusterCache } from '@/infrastructure/storage/portrait-cluster-cache-storage'
import { clearPortraitNarrativeCache } from '@/infrastructure/storage/portrait-narrative-cache-storage'
import { clearRecallOutcomePairs } from '@/infrastructure/storage/recall-outcome-pairs-storage'

export type PurgeOwnerLocalDataOptions = {
  /**
   * true = 连带清全局本机隐私缓存（Outcome / TTE / 画像 LLM 缓存 / 行为导入状态）；
   * false / 缺省 = 仅清该 owner 的 IDB 桶（含 behavior_stats）。
   */
  clearGlobalPrivacyCaches?: boolean
}

export type PurgeOwnerLocalDataResult = {
  /** 清除前该 owner 的 memory_items 条数（含软删） */
  clearedItemCount: number
}

/** 单步清库；失败只记日志，不中断后续步。 */
async function runPurgeStep(
  stepId: string,
  failedSteps: string[],
  run: () => Promise<unknown>
): Promise<void> {
  try {
    await run()
  } catch (error) {
    failedSteps.push(stepId)
    logger.warn('Identity', 'purgeOwnerLocalData 单步失败（继续其余）', {
      stepId,
      error: error instanceof Error ? error.message : String(error)
    })
  }
}

/**
 * 硬清指定 owner 本机全部 Memory 相关表（含预览 meta / 摘录去重 meta）至 0 行。
 * 可选连带清全局隐私缓存键。
 */
export async function purgeOwnerLocalData(
  ownerId: string,
  options: PurgeOwnerLocalDataOptions = {}
): Promise<PurgeOwnerLocalDataResult> {
  const canonicalOwnerId = normalizeOwnerBucketId(ownerId)
  if (!canonicalOwnerId) {
    logger.warn('Identity', 'purgeOwnerLocalData 跳过非法 ownerId（非 UUID 桶）', {
      keyPreview: ownerId.length > 64 ? `${ownerId.slice(0, 64)}…` : ownerId
    })
    throw new Error('purge_owner_invalid_id')
  }
  const clearGlobalPrivacyCaches = options.clearGlobalPrivacyCaches === true
  const startedAt = flowStart('Identity', 'purgeOwnerLocalData', {
    ownerId: canonicalOwnerId,
    clearGlobalPrivacyCaches
  })
  const failedSteps: string[] = []
  let clearedItemCount = 0
  try {
    try {
      const existing = await memoryItemRepository.listAllByOwnerId(canonicalOwnerId, {
        includeDeleted: true
      })
      clearedItemCount = existing.length
    } catch (error) {
      failedSteps.push('list_memory_items')
      logger.warn('Identity', 'purgeOwnerLocalData 盘点条数失败（继续清库）', {
        ownerId: canonicalOwnerId,
        error: error instanceof Error ? error.message : String(error)
      })
    }

    // 先清条目（联动可随条目走的派生），再硬清不可重建 / owner 级表与倒排占位
    await runPurgeStep('replace_owner_items', failedSteps, () =>
      memoryItemRepository.replaceOwnerItems(canonicalOwnerId, [])
    )
    await runPurgeStep('keyword_index', failedSteps, () =>
      keywordIndexRepository.purgeOwnerIndex(canonicalOwnerId)
    )
    await runPurgeStep('memory_notes', failedSteps, () =>
      memoryNotesRepository.clearOwnerNotes(canonicalOwnerId)
    )
    await runPurgeStep('memory_note_embeddings', failedSteps, () =>
      memoryNoteEmbeddingRepository.clearOwner(canonicalOwnerId)
    )
    await runPurgeStep('memory_notes_meta', failedSteps, () =>
      memoryNotesMetaRepository.clearOwnerMeta(canonicalOwnerId)
    )
    await runPurgeStep('dreaming_duplicate_groups', failedSteps, () =>
      dreamingDuplicateGroupRepository.clearOwnerGroups(canonicalOwnerId)
    )
    await runPurgeStep('memory_link_status', failedSteps, () =>
      memoryLinkStatusRepository.clearOwner(canonicalOwnerId)
    )
    await runPurgeStep('page_previews', failedSteps, () =>
      pagePreviewRepository.clearOwner(canonicalOwnerId)
    )
    await runPurgeStep('region_previews', failedSteps, () =>
      regionPreviewRepository.clearOwner(canonicalOwnerId)
    )
    await runPurgeStep('memory_media', failedSteps, () =>
      memoryMediaRepository.clearOwner(canonicalOwnerId)
    )
    await runPurgeStep('portrait_facts', failedSteps, () =>
      portraitFactsRepository.clearByOwner(canonicalOwnerId)
    )
    await runPurgeStep('portrait_tombstones', failedSteps, () =>
      portraitTombstonesRepository.clearByOwner(canonicalOwnerId)
    )
    await runPurgeStep('user_preferences', failedSteps, () =>
      userPreferencesRepository.clearByOwner(canonicalOwnerId)
    )
    await runPurgeStep('bookmark_note_annotations', failedSteps, () =>
      bookmarkNoteAnnotationRepository.clearByOwner(canonicalOwnerId)
    )
    await runPurgeStep('note_entries', failedSteps, () =>
      noteEntryRepository.clearByOwner(canonicalOwnerId)
    )
    await runPurgeStep('portrait_suppressions', failedSteps, () =>
      clearPortraitSuppressionsForOwner(canonicalOwnerId)
    )
    await runPurgeStep('excerpt_dedupe_meta', failedSteps, async () => {
      await initializeMemoryDatabase()
      await indexedDBManager.withTransaction(
        [EXCERPT_DEDUPE_META_STORE, SAVED_AT_BACKFILL_META_STORE, ACTIVE_INDEX_BACKFILL_META_STORE],
        'readwrite',
        async transaction => {
          await requestToPromise(
            transaction.objectStore(EXCERPT_DEDUPE_META_STORE).delete(canonicalOwnerId)
          )
          if (transaction.objectStoreNames.contains(SAVED_AT_BACKFILL_META_STORE)) {
            await requestToPromise(
              transaction.objectStore(SAVED_AT_BACKFILL_META_STORE).delete(canonicalOwnerId)
            )
          }
          if (transaction.objectStoreNames.contains(ACTIVE_INDEX_BACKFILL_META_STORE)) {
            await requestToPromise(
              transaction.objectStore(ACTIVE_INDEX_BACKFILL_META_STORE).delete(canonicalOwnerId)
            )
          }
        }
      )
    })
    // 先取消在途导入，再清 behavior_stats，避免清除后被在途写回
    await runPurgeStep('cancel_behavior_import', failedSteps, () => cancelBehaviorHistoryImport())
    await runPurgeStep('behavior_stats', failedSteps, () =>
      behaviorStatsRepository.clearByOwner(canonicalOwnerId)
    )

    if (clearGlobalPrivacyCaches) {
      await runPurgeStep('recall_outcome_pairs', failedSteps, () => clearRecallOutcomePairs())
      await runPurgeStep('recall_telemetry', failedSteps, () => clearRecallTelemetryEvents())
      await runPurgeStep('portrait_cluster_cache', failedSteps, () => clearPortraitClusterCache())
      await runPurgeStep('portrait_narrative_cache', failedSteps, () =>
        clearPortraitNarrativeCache()
      )
      await runPurgeStep('behavior_import_state', failedSteps, () =>
        clearBehaviorHistoryImportState()
      )
    }

    if (failedSteps.length > 0) {
      await writePendingVaultPurge({
        ownerIds: [canonicalOwnerId],
        clearGlobalPrivacyCaches
      })
      const error = new Error(`purge_owner_partial_failure:${failedSteps.join(',')}`)
      flowFail('Identity', 'purgeOwnerLocalData', startedAt, error, {
        ownerId: canonicalOwnerId,
        clearedItemCount,
        failedSteps
      })
      throw error
    }

    await removeOwnersFromPendingVaultPurge([canonicalOwnerId]).catch(error => {
      logger.warn('Identity', '差集移除 pending_vault_purge 失败（库已清空）', error)
    })

    flowOk('Identity', 'purgeOwnerLocalData', startedAt, {
      ownerId: canonicalOwnerId,
      clearedItemCount,
      clearGlobalPrivacyCaches
    })
    return { clearedItemCount }
  } catch (error) {
    if (failedSteps.length === 0) {
      flowFail('Identity', 'purgeOwnerLocalData', startedAt, error)
      try {
        await writePendingVaultPurge({
          ownerIds: [canonicalOwnerId],
          clearGlobalPrivacyCaches
        })
      } catch (markError) {
        logger.warn('Identity', '写 pending_vault_purge 失败', markError)
      }
    }
    throw error
  }
}
