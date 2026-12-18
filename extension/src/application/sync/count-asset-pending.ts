/**
 * 账号桶 asset pending 计数（相对 assetLastPushedAt；与摘录 pending 同纪律）。
 * 仅算账号桶；localProfile 残留另计 localOnly。
 */

import {
  isBookmarkNoteTombstone,
  type BookmarkNoteAnnotation
} from '@/core/memory/bookmark-note-annotation'
import { isNoteEntryTombstone, type NoteEntry } from '@/core/memory/note-entry'
import {
  isUserPreferenceTombstone,
  type UserPreferenceRecord
} from '@/core/preferences/user-preference'

/**
 * 偏好 pending：0|1。
 * - 无水位：存活计 1、墓碑计 0
 * - 有水位：updatedAt 严格大于水位才计（含待推墓碑）
 * - blocked=true：存活偏好不得当已同步（即使未过水位也计 1）
 */
export function countPendingPreference(input: {
  row: UserPreferenceRecord | null
  /** asset 出站水位；缺省 = 无水位 */
  assetLastPushedAt: string | null | undefined
  /** 亲写偏好并对齐超限阻断 */
  blocked: boolean
}): 0 | 1 {
  const { row, assetLastPushedAt, blocked } = input
  if (row == null) {
    return 0
  }
  const isTomb = isUserPreferenceTombstone(row)
  if (assetLastPushedAt == null || assetLastPushedAt === '') {
    if (isTomb) {
      return 0
    }
    return 1
  }
  if (row.updatedAt > assetLastPushedAt) {
    return 1
  }
  if (blocked && !isTomb) {
    return 1
  }
  return 0
}

/**
 * 附注 pending：N。
 * - 无水位：仅存活
 * - 有水位：updatedAt 严格大于水位（含待推墓碑），或存活行 backfillPendingPush===true（同一行只计一次）
 */
export function countPendingBookmarkNotes(input: {
  rows: readonly BookmarkNoteAnnotation[]
  assetLastPushedAt: string | null | undefined
}): number {
  const { rows, assetLastPushedAt } = input
  if (assetLastPushedAt == null || assetLastPushedAt === '') {
    return rows.reduce((sum, row) => (isBookmarkNoteTombstone(row) ? sum : sum + 1), 0)
  }
  return rows.reduce((sum, row) => {
    if (row.updatedAt > assetLastPushedAt) {
      return sum + 1
    }
    // 回填待推：仅存活计；墓碑带标记不计（靠水位严格大于）
    if (!isBookmarkNoteTombstone(row) && row.backfillPendingPush === true) {
      return sum + 1
    }
    return sum
  }, 0)
}

/**
 * 时间轴节点 pending：N（与 bookmarkNotes 同口径）。
 */
export function countPendingNoteEntries(input: {
  rows: readonly NoteEntry[]
  assetLastPushedAt: string | null | undefined
}): number {
  const { rows, assetLastPushedAt } = input
  if (assetLastPushedAt == null || assetLastPushedAt === '') {
    return rows.reduce((sum, row) => (isNoteEntryTombstone(row) ? sum : sum + 1), 0)
  }
  return rows.reduce((sum, row) => {
    if (row.updatedAt > assetLastPushedAt) {
      return sum + 1
    }
    if (!isNoteEntryTombstone(row) && row.backfillPendingPush === true) {
      return sum + 1
    }
    return sum
  }, 0)
}
