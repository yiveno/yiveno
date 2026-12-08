/**
 * 加载死链巡检 hint map（Side Panel 轨；Omnibox 不调）。
 * 按候选 id 批量点查；fail-open：读库失败返回空 map。
 */

import type { RecallLinkStatusHint } from '@/core/recall/keyword-filter'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { memoryLinkStatusRepository } from '@/infrastructure/indexeddb/memory-link-status-repository'
import { logger } from '@/infrastructure/logging/logger'

/** 候选条目 id → 巡检 hint（仅命中行；无记录 = 不进 map）。 */
export async function loadLinkStatusHintsByItemIds(
  sourceMemoryItemIds: readonly string[]
): Promise<Map<string, RecallLinkStatusHint>> {
  if (sourceMemoryItemIds.length === 0) {
    return new Map()
  }
  try {
    const ownerId = await getCurrentOwnerId()
    const rows = await memoryLinkStatusRepository.getManyBySources(ownerId, sourceMemoryItemIds)
    const map = new Map<string, RecallLinkStatusHint>()
    for (const row of rows) {
      map.set(row.sourceMemoryItemId, {
        linkStatus: row.linkStatus,
        consecutiveFailures: row.consecutiveFailures,
        ...(row.firstStaleAt ? { firstStaleAt: row.firstStaleAt } : {})
      })
    }
    return map
  } catch (error) {
    logger.warn('Dreaming', '加载死链巡检 hint 失败（fail-open）', {
      error: error instanceof Error ? error.message : String(error)
    })
    return new Map()
  }
}
