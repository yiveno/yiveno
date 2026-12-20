/**
 * 保存时回响 · 展示文案组装（纯函数；SW / 单测）。
 * 页内计时与 plan → `capture-echo-ui`（content 首帧只引后者）。
 */

import { previewExcerptText } from '@/core/excerpt-format/preview-excerpt-text'
import type { TranslateFn } from '@/core/i18n/translate'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  ECHO_AUTO_COLLAPSE_MS,
  planCaptureEchoUi,
  remainingEchoCollapseMs
} from '@/core/recall/capture-echo-ui'
import { formatRecallSavedTime } from '@/core/recall/format-recall-saved-time'
import type { CaptureEchoHit } from '@/core/recall/resolve-capture-echo'

export { ECHO_AUTO_COLLAPSE_MS, planCaptureEchoUi, remainingEchoCollapseMs }

/** 回响预览安全上限（病态超长附注/选区；可见省略仍靠 CSS clamp）。 */
export const CAPTURE_ECHO_PREVIEW_MAX_CHARS = 120

export interface CaptureEchoPresentation {
  memoryItemId: string
  item: MemoryItem
  /** 相对时间主文案（如 “3 months ago” / “3 个月前”） */
  relativeTime: string
  /** 是否用附注槽位（否则用旧选区片段） */
  hasNote: boolean
  /** 截断后的附注或选区片段 */
  preview: string
}

/** 截断回响引用片段（末尾省略号）。 */
export function truncateCaptureEchoPreview(
  raw: string,
  maxChars: number = CAPTURE_ECHO_PREVIEW_MAX_CHARS
): string {
  const trimmed = raw.trim().replace(/\s+/g, ' ')
  if (trimmed.length <= maxChars) {
    return trimmed
  }
  return `${trimmed.slice(0, Math.max(1, maxChars - 1))}…`
}

/**
 * 从命中构造展示数据；时间无法格式化时返回 null（调用方静默丢弃）。
 */
export function buildCaptureEchoPresentation(
  hit: CaptureEchoHit,
  options: { t: TranslateFn; nowMs?: number; locale?: string }
): CaptureEchoPresentation | null {
  const savedAt =
    hit.item.type === 'bookmark'
      ? (hit.item.payload.chromeCreatedAt ?? hit.item.createdAt)
      : hit.item.createdAt
  const labels = formatRecallSavedTime(savedAt, {
    t: options.t,
    ...(options.nowMs !== undefined ? { nowMs: options.nowMs } : {}),
    ...(options.locale ? { locale: options.locale } : {})
  })
  if (!labels) {
    return null
  }

  const note = hit.item.clues.note?.trim() ?? ''
  const hasNote = note.length > 0
  const rawPreview = hasNote
    ? note
    : hit.item.type === 'text_excerpt'
      ? previewExcerptText(hit.item.payload.selectedText, hit.item.clues.captureEntry)
      : (hit.item.clues.title ?? hit.item.payload.title)

  return {
    memoryItemId: hit.item.id,
    item: hit.item,
    relativeTime: labels.relative,
    hasNote,
    preview: truncateCaptureEchoPreview(rawPreview)
  }
}
