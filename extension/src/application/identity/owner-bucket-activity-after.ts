/**
 * 判定 owner 桶是否在指定时刻之后仍有 memory_items 落盘活动（含软删）。
 * 供 pending_vault_purge 启动补清跳过硬清。
 */

import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'

/** 是否存在 createdAt 或 updatedAt 严格晚于 afterIso 的条目。 */
export async function ownerBucketHasPersistedActivityAfter(
  ownerId: string,
  afterIso: string
): Promise<boolean> {
  const candidates = await memoryItemRepository.listByOwnerUpdatedAfter(ownerId, afterIso, {
    includeDeleted: true
  })
  return candidates.some(item => item.createdAt > afterIso || item.updatedAt > afterIso)
}
