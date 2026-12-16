/**
 * GET_SYNC_STATUS 只读合成：存量 clues.note 尚未回填 annotation 时并入 pending / localOnly 计数。
 * 过滤口径与 backfillBookmarkNoteAnnotationsFromBookmarks 一致；零写事务。
 */

import {
  buildBookmarkNoteAnnotationId,
  pickBookmarkNoteBackfillCandidate,
  type BookmarkNoteAnnotation
} from '@/core/memory/bookmark-note-annotation'
import type { MemoryItem } from '@/core/memory/memory-item'
import { normalizeBookmarkNoteUrlKey } from '@/core/memory/bookmark-note-url-key'

/**
 * 从 memory_items 书签 clues.note 合成未回填 annotation 候选（只读）。
 * - 跳软删书签、空附注、无 URL
 * - 已有 annotation / 墓碑 urlKey 一律不合成（不重计不复活）
 * - 同 urlKey 多条：updatedAt 较新；相等取较长文本（与回填一致）
 * - 合成行 updatedAt = 书签 updatedAt
 */
export function synthesizeUnbackfilledBookmarkNotes(input: {
  ownerId: string
  items: readonly MemoryItem[]
  /** 已有 annotation（含墓碑）的 urlKey */
  existingUrlKeys: ReadonlySet<string>
}): BookmarkNoteAnnotation[] {
  const byKey = new Map<string, { url: string; note: string; updatedAt: string }>()

  for (const item of input.items) {
    if (item.type !== 'bookmark') continue
    // 软删书签：跳过（禁止用软删行的 updatedAt / 旧附注反盖）
    if (item.deletedAt != null) continue
    const note = item.clues?.note?.trim()
    if (!note) continue
    const rawUrl = item.payload.url?.trim()
    if (!rawUrl) continue
    const { urlKey, url } = normalizeBookmarkNoteUrlKey(rawUrl)
    // 已有行（含墓碑）不合成
    if (input.existingUrlKeys.has(urlKey)) continue

    const candidate = { url: url || rawUrl, note, updatedAt: item.updatedAt }
    const existing = byKey.get(urlKey)
    if (existing == null) {
      byKey.set(urlKey, candidate)
    } else {
      const picked = pickBookmarkNoteBackfillCandidate(existing, candidate)
      byKey.set(urlKey, { ...picked, url: candidate.url || existing.url })
    }
  }

  const out: BookmarkNoteAnnotation[] = []
  for (const [urlKey, candidate] of byKey) {
    out.push({
      id: buildBookmarkNoteAnnotationId(input.ownerId, urlKey),
      ownerId: input.ownerId,
      urlKey,
      url: candidate.url,
      note: candidate.note,
      createdAt: candidate.updatedAt,
      updatedAt: candidate.updatedAt,
      deletedAt: null
    })
  }
  return out
}
