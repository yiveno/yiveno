/**
 * 扫孤儿媒体：条目已软删/不存在的 refs、零引用 blobs、无条目的孤儿 owner 媒体桶。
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
 * 扫描并清理孤儿媒体；返回删除统计。
 * @param ownerId 缺省 = 当前 owner；仍会顺带清「无任何条目」的孤儿 owner 桶（有上限）。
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

  const primary = await memoryMediaRepository.sweepOrphans({
    ownerId: primaryOwnerId,
    liveItemIds,
    existingItemIds,
    limit: MEMORY_MEDIA_ORPHAN_SWEEP_LIMIT
  })

  let deletedRefs = primary.deletedRefs
  let deletedBlobs = primary.deletedBlobs
  let purgedOwnerBuckets = 0
  let hitLimit = primary.hitLimit
  let budget = MEMORY_MEDIA_ORPHAN_SWEEP_LIMIT - deletedRefs - deletedBlobs

  if (budget > 0) {
    const mediaOwners = await memoryMediaRepository.listDistinctOwnerIds()
    for (const mediaOwnerId of mediaOwners) {
      if (budget <= 0) {
        hitLimit = true
        break
      }
      const ownerItems = await memoryItemRepository.listAllByOwnerId(mediaOwnerId, {
        includeDeleted: true
      })
      if (ownerItems.length > 0) {
        // 非空桶：若不是主 owner，也扫一遍孤儿 refs（软删/硬删残留）
        if (mediaOwnerId === primaryOwnerId) {
          continue
        }
        const live = new Set(ownerItems.filter(item => item.deletedAt == null).map(item => item.id))
        const swept = await memoryMediaRepository.sweepOrphans({
          ownerId: mediaOwnerId,
          liveItemIds: live,
          existingItemIds: new Set(ownerItems.map(item => item.id)),
          limit: budget
        })
        deletedRefs += swept.deletedRefs
        deletedBlobs += swept.deletedBlobs
        budget -= swept.deletedRefs + swept.deletedBlobs
        if (swept.hitLimit) {
          hitLimit = true
          break
        }
        continue
      }
      // 无条目 → 整桶硬清
      await memoryMediaRepository.clearOwner(mediaOwnerId)
      purgedOwnerBuckets += 1
      budget -= 1
    }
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
