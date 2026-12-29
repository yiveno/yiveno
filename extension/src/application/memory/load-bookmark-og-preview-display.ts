/**
 * 书签卡 bkog 预览：复用摘录媒体快照，只取 refKey=bkog 的 ObjectURL。
 */

import { BOOKMARK_OG_MEDIA_REF_KEY } from '@/application/memory/build-bookmark-og-media-pending-ref'
import {
  loadExcerptMediaDisplaySnapshot,
  type ExcerptMediaDisplayEntry
} from '@/application/memory/load-excerpt-media-display'
import type { MemoryMediaRefStatus } from '@/infrastructure/indexeddb/memory-media-types'

/** 书签 og 预览轮询间隔（与摘录媒体会话同档）。 */
export const BOOKMARK_OG_PREVIEW_POLL_INTERVAL_MS = 2_000 as const

/** absent（入队未完成）最多轮询次数：15×2s≈30s，无 og 则停在 favicon 托盘。 */
export const BOOKMARK_OG_PREVIEW_MAX_ABSENT_POLLS = 15 as const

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

/**
 * 是否继续轮询 bkog：pending/fetching/云在途须等；absent 限次（等入队）；
 * ready / 终态失败停。
 */
export function bookmarkOgPreviewStatusNeedsPoll(
  status: MemoryMediaRefStatus | 'absent',
  options?: { absentAttempts?: number; maxAbsentAttempts?: number }
): boolean {
  if (
    status === 'ready' ||
    status === 'failed' ||
    status === 'blocked_unsafe' ||
    status === 'cloud_failed'
  ) {
    return false
  }
  if (status === 'absent') {
    const attempts = options?.absentAttempts ?? 0
    const max = options?.maxAbsentAttempts ?? BOOKMARK_OG_PREVIEW_MAX_ABSENT_POLLS
    return attempts < max
  }
  return true
}

/** 读取单条书签 og 预览；无 bkog / 未 ready 时 objectUrl=null（托盘占位不变几何）。 */
export async function loadBookmarkOgPreviewDisplaySnapshot(
  ownerId: string,
  memoryItemId: string
): Promise<BookmarkOgPreviewDisplaySnapshot> {
  const snapshot = await loadExcerptMediaDisplaySnapshot(ownerId, memoryItemId)
  const picked = pickBookmarkOgPreviewEntry(snapshot.entries)
  const objectUrl = picked?.objectUrl ?? null

  // 仅用 bkog；其它 ref 的 URL 立即释放（仍由 snapshot.revokeAll 幂等清理）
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
    snapshot.revokeAll()
  }

  return {
    objectUrl,
    status: picked?.status ?? 'absent',
    revokeAll
  }
}
