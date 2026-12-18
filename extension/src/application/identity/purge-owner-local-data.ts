/**
 * owner 整桶销毁编排：与 `replaceOwnerItems`（条目替换）边界分离。
 * 注销 / 清库 / 退出 clear_local / 登录迁移 Delete 走本入口。
 */

import {
  cancelBehaviorHistoryImport,
  clearBehaviorHistoryImportState
} from '@/application/behavior/import-behavior-history-service'
import { clearRecallTelemetryEvents } from '@/infrastructure/analytics/recall-telemetry-store'
import { EXCERPT_DEDUPE_META_STORE } from '@/infrastructure/indexeddb/constants'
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
import { clearPortraitSuppressionsForOwner } from '@/infrastructure/storage/portrait-suppression-storage'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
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

/**
 * 硬清指定 owner 本机全部 Memory 相关表（含预览 meta / 摘录去重 meta）至 0 行。
 * 可选连带清全局隐私缓存键。
 */
export async function purgeOwnerLocalData(
  ownerId: string,
  options: PurgeOwnerLocalDataOptions = {}
): Promise<PurgeOwnerLocalDataResult> {
  const clearGlobalPrivacyCaches = options.clearGlobalPrivacyCaches === true
  const startedAt = flowStart('Identity', 'purgeOwnerLocalData', {
    ownerId,
    clearGlobalPrivacyCaches
  })
  try {
    const existing = await memoryItemRepository.listAllByOwnerId(ownerId, {
      includeDeleted: true
    })
    const clearedItemCount = existing.length

    // 先清条目（联动可随条目走的派生），再硬清不可重建 / owner 级表与倒排占位
    await memoryItemRepository.replaceOwnerItems(ownerId, [])
    await keywordIndexRepository.purgeOwnerIndex(ownerId)
    await memoryNotesRepository.clearOwnerNotes(ownerId)
    await memoryNoteEmbeddingRepository.clearOwner(ownerId)
    await memoryNotesMetaRepository.clearOwnerMeta(ownerId)
    await dreamingDuplicateGroupRepository.clearOwnerGroups(ownerId)
    await memoryLinkStatusRepository.clearOwner(ownerId)
    await pagePreviewRepository.clearOwner(ownerId)
    await regionPreviewRepository.clearOwner(ownerId)
    await memoryMediaRepository.clearOwner(ownerId)
    await portraitFactsRepository.clearByOwner(ownerId)
    await portraitTombstonesRepository.clearByOwner(ownerId)
    await userPreferencesRepository.clearByOwner(ownerId)
    await bookmarkNoteAnnotationRepository.clearByOwner(ownerId)
    await noteEntryRepository.clearByOwner(ownerId)
    await clearPortraitSuppressionsForOwner(ownerId)
    await initializeMemoryDatabase()
    await indexedDBManager.withTransaction(
      EXCERPT_DEDUPE_META_STORE,
      'readwrite',
      async transaction => {
        await requestToPromise(transaction.objectStore(EXCERPT_DEDUPE_META_STORE).delete(ownerId))
      }
    )
    // 先取消在途导入，再清 behavior_stats，避免清除后被在途写回
    await cancelBehaviorHistoryImport()
    await behaviorStatsRepository.clearByOwner(ownerId)

    if (clearGlobalPrivacyCaches) {
      await clearRecallOutcomePairs()
      await clearRecallTelemetryEvents()
      await clearPortraitClusterCache()
      await clearPortraitNarrativeCache()
      await clearBehaviorHistoryImportState()
    }

    flowOk('Identity', 'purgeOwnerLocalData', startedAt, {
      ownerId,
      clearedItemCount,
      clearGlobalPrivacyCaches
    })
    return { clearedItemCount }
  } catch (error) {
    flowFail('Identity', 'purgeOwnerLocalData', startedAt, error)
    throw error
  }
}
