import type { BookmarkSyncAlignment } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryItemService } from '@/application/memory/memory-item-service'
import { getSessionEpoch, isSessionEpochCurrent } from '@/core/identity/session-epoch'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import {
  getCachedBookmarkSyncAlignment,
  getCachedBookmarkSyncAlignmentMeta,
  invalidateBookmarkSyncAlignmentCache,
  setCachedBookmarkSyncAlignment
} from '@/application/memory/bookmark-sync-alignment-cache-state'

/** 既有调用点继续从本模块 import 失效；实现下沉到叶模块。 */
export { invalidateBookmarkSyncAlignmentCache }

/** 读取书签对齐表（带内存缓存；异步读回写前校验 epoch + owner）。 */
export async function getBookmarkSyncAlignmentCached(): Promise<BookmarkSyncAlignment> {
  const hit = getCachedBookmarkSyncAlignment()
  const meta = getCachedBookmarkSyncAlignmentMeta()
  if (hit && meta && isSessionEpochCurrent(meta.epoch)) {
    const binding = await getAccountBinding()
    const ownerId = binding?.accountId ?? null
    if (meta.ownerId === ownerId && isSessionEpochCurrent(meta.epoch)) {
      return hit as BookmarkSyncAlignment
    }
    invalidateBookmarkSyncAlignmentCache()
  }

  const epochAtStart = getSessionEpoch()
  const bindingAtStart = await getAccountBinding()
  const ownerIdAtStart = bindingAtStart?.accountId ?? null
  const alignment = await memoryItemService.listBookmarkSyncAlignment()
  // 异步读回写缓存前：代际失效或 owner 已变则丢弃
  const bindingAfter = await getAccountBinding()
  const ownerIdAfter = bindingAfter?.accountId ?? null
  if (!isSessionEpochCurrent(epochAtStart) || ownerIdAfter !== ownerIdAtStart) {
    return alignment
  }
  setCachedBookmarkSyncAlignment(alignment, {
    epoch: epochAtStart,
    ownerId: ownerIdAtStart
  })
  return alignment
}
