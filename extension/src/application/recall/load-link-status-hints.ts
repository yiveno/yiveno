/**
 * 加载死链巡检 hint map（Side Panel 轨；Omnibox 不调）。
 * 按候选 id 批量点查（大候选 / scan 回退全表过滤）；fail-open。
 */

import type { RecallLinkStatusHint } from '@/core/recall/keyword-filter'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import {
  MEMORY_LINK_STATUS_POINT_LOOKUP_ID_CAP,
  memoryLinkStatusRepository
} from '@/infrastructure/indexeddb/memory-link-status-repository'
import { logger } from '@/infrastructure/logging/logger'

export type LoadLinkStatusHintsOptions = {
  /** 候选来源：scan 时倾向全表过滤（避免对数万 id 串行 get）。 */
  candidateSource?: 'inverted' | 'scan'
}

/** 候选条目 id → 巡检 hint（仅命中行；无记录 = 不进 map）。 */
export async function loadLinkStatusHintsByItemIds(
  sourceMemoryItemIds: readonly string[],
  options?: LoadLinkStatusHintsOptions
): Promise<Map<string, RecallLinkStatusHint>> {
  if (sourceMemoryItemIds.length === 0) {
    return new Map()
  }
  try {
    const ownerId = await getCurrentOwnerId()
    const uniqueCount = new Set(sourceMemoryItemIds).size
    const preferFullScan =
      options?.candidateSource === 'scan' || uniqueCount > MEMORY_LINK_STATUS_POINT_LOOKUP_ID_CAP
    const rows = await memoryLinkStatusRepository.getManyBySources(ownerId, sourceMemoryItemIds, {
      preferFullScan
    })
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
