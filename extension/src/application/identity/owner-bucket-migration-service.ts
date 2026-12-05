/**
 * owner 桶迁移编排：memory_items + 不可重建用户资产表统一 remap。
 * 调用方禁止再直接调 memoryItemRepository.remapOwnerId*。
 */

import type { SupportedMemoryItemType } from '@/core/memory/memory-item-type'
import { behaviorStatsRepository } from '@/infrastructure/indexeddb/behavior-stats-repository'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { pagePreviewRepository } from '@/infrastructure/indexeddb/page-preview-repository'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { regionPreviewRepository } from '@/infrastructure/indexeddb/region-preview-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

export type RemapOwnerBucketOptions = {
  /**
   * 缺省 = 全量（条目 + 四表资产）。
   * 仅 `bookmark`：只迁书签条目；不迁 behavior_stats / 裁剪图 / 页预览 / 画像
   * （opt-in 删摘录路径：剩余资产由后续 purge 清掉，避免误把摘录裁剪迁走）。
   */
  memoryItemType?: SupportedMemoryItemType
}

export type RemapOwnerBucketResult = {
  /** 迁出的 memory_items 条数 */
  remappedItems: number
  /** 裁剪图改写行数（全量时） */
  remappedRegionPreviews: number
  /** 画像事实改写行数（全量时） */
  remappedPortraitFacts: number
  /** 页预览改写行数（全量时） */
  remappedPagePreviews: number
  /** 行为统计改写行数（全量时） */
  remappedBehaviorStats: number
}

function emptyResult(): RemapOwnerBucketResult {
  return {
    remappedItems: 0,
    remappedRegionPreviews: 0,
    remappedPortraitFacts: 0,
    remappedPagePreviews: 0,
    remappedBehaviorStats: 0
  }
}

/**
 * 将 fromOwnerId 桶 remap 到 toOwnerId（含不可重建资产）。
 * 全量：条目 + region / portrait / page / behavior；
 * 仅 bookmark：只迁书签条目。
 */
export async function remapOwnerBucket(
  fromOwnerId: string,
  toOwnerId: string,
  options: RemapOwnerBucketOptions = {}
): Promise<RemapOwnerBucketResult> {
  if (fromOwnerId === toOwnerId) {
    return emptyResult()
  }

  const memoryItemType = options.memoryItemType
  const fullAssetRemap = memoryItemType == null
  const startedAt = flowStart('Identity', 'remapOwnerBucket', {
    fromOwnerId,
    toOwnerId,
    memoryItemType: memoryItemType ?? 'all',
    fullAssetRemap
  })

  try {
    const remappedItems = memoryItemType
      ? await memoryItemRepository.remapOwnerIdByType(fromOwnerId, toOwnerId, memoryItemType)
      : await memoryItemRepository.remapOwnerId(fromOwnerId, toOwnerId)

    if (!fullAssetRemap) {
      const result: RemapOwnerBucketResult = {
        ...emptyResult(),
        remappedItems
      }
      flowOk('Identity', 'remapOwnerBucket', startedAt, {
        ...result,
        mode: 'items_only'
      })
      return result
    }

    const remappedRegionPreviews = await regionPreviewRepository.remapOwnerId(
      fromOwnerId,
      toOwnerId
    )
    const remappedPortraitFacts = await portraitFactsRepository.remapOwnerId(fromOwnerId, toOwnerId)
    const remappedPagePreviews = await pagePreviewRepository.remapOwnerId(fromOwnerId, toOwnerId)
    const remappedBehaviorStats = await behaviorStatsRepository.remapOwnerId(fromOwnerId, toOwnerId)

    const result: RemapOwnerBucketResult = {
      remappedItems,
      remappedRegionPreviews,
      remappedPortraitFacts,
      remappedPagePreviews,
      remappedBehaviorStats
    }
    flowOk('Identity', 'remapOwnerBucket', startedAt, {
      ...result,
      mode: 'full'
    })
    return result
  } catch (error) {
    flowFail('Identity', 'remapOwnerBucket', startedAt, error)
    throw error
  }
}
