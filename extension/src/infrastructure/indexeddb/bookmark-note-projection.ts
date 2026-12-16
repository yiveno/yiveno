/**
 * annotation → 书签 clues.note 投影（infra；避免 application↔infrastructure 环依赖）。
 */

import {
  isBookmarkNoteTombstone,
  type BookmarkNoteAnnotation
} from '@/core/memory/bookmark-note-annotation'
import { normalizeBookmarkNoteUrlKey } from '@/core/memory/bookmark-note-url-key'
import { bookmarkNoteAnnotationRepository } from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import type { MemoryItem } from '@/core/memory/memory-item'
import { logger } from '@/infrastructure/logging/logger'

export type BookmarkNoteProjectionDeps = {
  listBookmarksByOwner: (ownerId: string) => Promise<MemoryItem[]>
  putItem: (item: MemoryItem) => Promise<void>
}

/**
 * 按 annotation 投影到同 owner 同 urlKey 存活书签。
 * 投影不刷新条目 updatedAt。
 */
export async function projectAnnotationToBookmarksWithDeps(
  annotation: BookmarkNoteAnnotation,
  deps: BookmarkNoteProjectionDeps
): Promise<number> {
  const projectedNote = isBookmarkNoteTombstone(annotation)
    ? undefined
    : (annotation.note?.trim() ?? undefined)

  const bookmarks = await deps.listBookmarksByOwner(annotation.ownerId)
  let updated = 0
  for (const item of bookmarks) {
    if (item.type !== 'bookmark' || item.deletedAt != null) continue
    const rawUrl = item.payload.url?.trim()
    if (!rawUrl) continue
    const { urlKey } = normalizeBookmarkNoteUrlKey(rawUrl)
    if (urlKey !== annotation.urlKey) continue

    const current = item.clues.note?.trim() ?? ''
    const next = projectedNote?.trim() ?? ''
    if (current === next) continue

    const nextClues = { ...item.clues }
    if (next) {
      nextClues.note = next
    } else {
      delete nextClues.note
    }
    await deps.putItem({
      ...item,
      clues: nextClues
    })
    updated += 1
  }

  logger.info('BookmarkNote', '已投影 annotation → 书签', {
    ownerId: annotation.ownerId,
    urlKey: annotation.urlKey,
    tombstone: isBookmarkNoteTombstone(annotation),
    updated
  })
  return updated
}

/**
 * 灌库 / 新建书签：查 annotation 决定 clues.note。
 * 墓碑 → 空；无 annotation → 保留 incoming；禁止空 incoming 覆盖已有附注。
 */
export async function resolveBookmarkNoteFromAnnotation(input: {
  ownerId: string
  url: string
  incomingNote?: string
}): Promise<string | undefined> {
  const { urlKey } = normalizeBookmarkNoteUrlKey(input.url)
  const annotation = await bookmarkNoteAnnotationRepository.getByUrlKey(input.ownerId, urlKey)
  if (annotation == null) {
    const incoming = input.incomingNote?.trim()
    return incoming || undefined
  }
  if (isBookmarkNoteTombstone(annotation)) {
    return undefined
  }
  const note = annotation.note?.trim()
  return note || undefined
}
