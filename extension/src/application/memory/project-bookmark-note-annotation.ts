/**
 * application 薄封装：annotation 投影到书签（注入 memoryItemRepository）。
 */

import type { BookmarkNoteAnnotation } from '@/core/memory/bookmark-note-annotation'
import { projectAnnotationToBookmarksWithDeps } from '@/infrastructure/indexeddb/bookmark-note-projection'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'

/** 将 annotation 投影到同 owner 同 urlKey 全部存活书签。 */
export async function projectAnnotationToBookmarks(
  annotation: BookmarkNoteAnnotation
): Promise<number> {
  return projectAnnotationToBookmarksWithDeps(annotation, {
    listBookmarksByOwner: ownerId =>
      memoryItemRepository.listAllByOwnerId(ownerId, { includeDeleted: true }),
    putItem: async item => {
      await memoryItemRepository.putMany([item])
    }
  })
}
