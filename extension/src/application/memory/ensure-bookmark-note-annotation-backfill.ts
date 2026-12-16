/**
 * 书签附注存量回填：按 owner 桶从 memory_items.clues.note 幂等写入 annotation。
 * 同步入口 / Backup / 保全导出共用，避免单桶漏回填。
 */

import { backfillBookmarkNoteAnnotationsFromBookmarks } from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'

/** 对给定 owner 桶做存量回填（去重）；软删书签与已有 annotation 由回填实现跳过。 */
export async function ensureBookmarkNoteAnnotationBackfill(
  ownerIds: readonly string[]
): Promise<{ written: number; skipped: number }> {
  const unique = [...new Set(ownerIds.filter(id => id.trim().length > 0))]
  if (unique.length === 0) {
    return { written: 0, skipped: 0 }
  }
  return backfillBookmarkNoteAnnotationsFromBookmarks({
    ownerIds: unique,
    listBookmarks: async id => {
      const items = await memoryItemRepository.listAllByOwnerId(id, { includeDeleted: true })
      return items.map(item => ({
        type: item.type,
        ...(item.type === 'bookmark' ? { payload: { url: item.payload.url } } : {}),
        ...(item.clues.note != null ? { clues: { note: item.clues.note } } : {}),
        updatedAt: item.updatedAt,
        ...(item.deletedAt != null ? { deletedAt: item.deletedAt } : {})
      }))
    }
  })
}
