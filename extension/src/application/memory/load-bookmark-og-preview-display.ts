/**
 * 书签卡 bkog 预览：复用摘录媒体快照，只取 refKey=bkog 的 ObjectURL。
 */

import { BOOKMARK_OG_MEDIA_REF_KEY } from '@/application/memory/build-bookmark-og-media-pending-ref'
import {
  loadExcerptMediaDisplaySnapshot,
  type ExcerptMediaDisplayEntry
} from '@/application/memory/load-excerpt-media-display'
import type { MemoryMediaRefStatus } from '@/infrastructure/indexeddb/memory-media-types'

export type BookmarkOgPreviewDisplaySnapshot = {
  objectUrl: string | null
  status: MemoryMediaRefStatus | 'absent'
  revokeAll: () => void
}

export function pickBookmarkOgPreviewEntry(
  entries: readonly ExcerptMediaDisplayEntry[]
): ExcerptMediaDisplayEntry | null {
  return entries.find(e => e.refKey === BOOKMARK_OG_MEDIA_REF_KEY) ?? null
}

/** 读取单条书签 og 预览；无 bkog / 未 ready 时 objectUrl=null（托盘占位不变几何）。 */
export async function loadBookmarkOgPreviewDisplaySnapshot(
  ownerId: string,
  memoryItemId: string
): Promise<BookmarkOgPreviewDisplaySnapshot> {
  const snapshot = await loadExcerptMediaDisplaySnapshot(ownerId, memoryItemId)
  const picked = pickBookmarkOgPreviewEntry(snapshot.entries)
  const objectUrl = picked?.objectUrl ?? null

  // 仅用 bkog；其它 ref 的 URL 立即释放
  for (const entry of snapshot.entries) {
    if (entry.objectUrl && entry.refKey !== BOOKMARK_OG_MEDIA_REF_KEY) {
      try {
        URL.revokeObjectURL(entry.objectUrl)
      } catch {
        // ignore
      }
    }
  }

  let revoked = false
  const revokeAll = (): void => {
    if (revoked) {
      return
    }
    revoked = true
    if (objectUrl) {
      try {
        URL.revokeObjectURL(objectUrl)
      } catch {
        // ignore
      }
    }
    snapshot.revokeAll()
  }

  return {
    objectUrl,
    status: picked?.status ?? 'absent',
    revokeAll
  }
}
