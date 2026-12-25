/**
 * 扫孤儿媒体：主桶有活条目时清理软删/不存在条目的 refs 与零引用 blobs。
 * 禁止跨 owner 自动整桶硬清；孤儿 owner 桶由登录迁移门闸 / 用户决策处理。
 */

import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import { MEMORY_MEDIA_ORPHAN_SWEEP_LIMIT } from '@/infrastructure/indexeddb/memory-media-types'
import { logger } from '@/infrastructure/logging/logger'

export type SweepOrphanMemoryMediaResult = {
  deletedRefs: number
  deletedBlobs: number
  purgedOwnerBuckets: number
  hitLimit: boolean
}

/**
 * 扫描并清理主 owner 桶内孤儿媒体；返回删除统计。
 * @param ownerId 缺省 = 当前 owner；仅在存在活 memory_items 时扫软删残留 refs。
 */
export async function sweepOrphanMemoryMedia(
  ownerId?: string
): Promise<SweepOrphanMemoryMediaResult> {
  const primaryOwnerId = ownerId ?? (await getCurrentOwnerId())
  const items = await memoryItemRepository.listAllByOwnerId(primaryOwnerId, {
    includeDeleted: true
  })
  // 软删即释放：活条目才保留 refs
  const liveItemIds = new Set(items.filter(item => item.deletedAt == null).map(item => item.id))
  const existingItemIds = new Set(items.map(item => item.id))

  let deletedRefs = 0
  let deletedBlobs = 0
  const purgedOwnerBuckets = 0
  let hitLimit = false

  // 无活条目时不扫主桶，避免 refs 先于条目落盘或空桶时被误清
  if (liveItemIds.size > 0) {
    const primary = await memoryMediaRepository.sweepOrphans({
      ownerId: primaryOwnerId,
      liveItemIds,
      existingItemIds,
      limit: MEMORY_MEDIA_ORPHAN_SWEEP_LIMIT
    })
    deletedRefs = primary.deletedRefs
    deletedBlobs = primary.deletedBlobs
    hitLimit = primary.hitLimit
  }

  const result: SweepOrphanMemoryMediaResult = {
    deletedRefs,
    deletedBlobs,
    purgedOwnerBuckets,
    hitLimit
  }
  if (
    result.deletedRefs > 0 ||
    result.deletedBlobs > 0 ||
    result.purgedOwnerBuckets > 0 ||
    result.hitLimit
  ) {
    logger.info('Dreaming', '媒体孤儿扫完成', {
      ownerId: primaryOwnerId,
      ...result
    })
  }
  return result
}
