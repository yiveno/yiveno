/**
 * 书签附注 annotation 领域类型（ADR-033 批 C）。
 * annotation 是同步真相源；MemoryItem.clues.note 是投影。
 */

import { z } from 'zod'

/** 客户端新写（编辑/新建书签附注）上限；超限拒绝不截断。 */
export const BOOKMARK_NOTE_CLIENT_MAX = 5000 as const

/** 摘录 clues.note 既有上限（本批不抬）。 */
export const EXCERPT_NOTE_CLIENT_MAX = 500 as const

/**
 * 云端 / 存量原样上云服务端上限（与 Worker BOOKMARK_NOTE_ASSET_NOTE_MAX 对齐）。
 * 存量超 CLIENT_MAX 可原样迁移；新写仍按 CLIENT_MAX。
 */
export const BOOKMARK_NOTE_ASSET_NOTE_MAX = 20000 as const

/** url / urlKey 防滥用上限（与 Worker 对齐）。 */
export const BOOKMARK_NOTE_URL_MAX = 4096 as const

/** 主键：`` `${ownerId}\0${urlKey}` `` */
export function buildBookmarkNoteAnnotationId(ownerId: string, urlKey: string): string {
  return `${ownerId}\0${urlKey}`
}

export const BookmarkNoteAnnotationSchema = z
  .object({
    /** 复合主键 ownerId\\0urlKey */
    id: z.string().min(1),
    ownerId: z.string().uuid(),
    urlKey: z.string().min(1).max(BOOKMARK_NOTE_URL_MAX),
    url: z.string().min(1).max(BOOKMARK_NOTE_URL_MAX),
    /** 存活须非空；墓碑可空串或 null */
    note: z.string().max(BOOKMARK_NOTE_ASSET_NOTE_MAX).nullable(),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    deletedAt: z.string().datetime().nullable().optional(),
    /**
     * 本机待推标记（I1/I3）：存量回填落盘后、尚未确认上云前为 true。
     * 只影响 pending 计数与增量是否全量 pull；不进 wire、不参与 LWW/updatedAt 比较、不改用户文案。
     * 旧行无此字段合法。
     */
    backfillPendingPush: z.boolean().optional()
  })
  .refine(
    row => {
      if (row.deletedAt != null) return true
      return typeof row.note === 'string' && row.note.length > 0
    },
    { message: 'bookmark_note_required_when_alive', path: ['note'] }
  )

export type BookmarkNoteAnnotation = z.infer<typeof BookmarkNoteAnnotationSchema>

/** 是否为墓碑行。 */
export function isBookmarkNoteTombstone(row: BookmarkNoteAnnotation): boolean {
  return row.deletedAt != null
}

/** 新写超限错误码。 */
export type BookmarkNoteLimitErrorCode = 'BOOKMARK_NOTE_TOO_LONG' // 超 BOOKMARK_NOTE_CLIENT_MAX

export class BookmarkNoteLimitError extends Error {
  readonly errorCode: BookmarkNoteLimitErrorCode = 'BOOKMARK_NOTE_TOO_LONG'

  constructor(message?: string) {
    super(message ?? 'BOOKMARK_NOTE_TOO_LONG')
    this.name = 'BookmarkNoteLimitError'
  }
}

/**
 * LWW：strict newer 胜；相等 remote 胜（调用方把 remote 放 second 时返回 second）。
 * 返回应保留的一侧。
 */
export function pickBookmarkNoteLwwWinner<T extends { updatedAt: string }>(
  local: T,
  remote: T
): { winner: T; localWins: boolean } {
  if (local.updatedAt > remote.updatedAt) {
    return { winner: local, localWins: true }
  }
  return { winner: remote, localWins: false }
}

/**
 * 同 urlKey 多条候选回填冲突：取 updatedAt 较新；相等取较长 note 文本。
 */
export function pickBookmarkNoteBackfillCandidate(
  a: { note: string; updatedAt: string },
  b: { note: string; updatedAt: string }
): { note: string; updatedAt: string } {
  if (a.updatedAt > b.updatedAt) return a
  if (b.updatedAt > a.updatedAt) return b
  return a.note.length >= b.note.length ? a : b
}
