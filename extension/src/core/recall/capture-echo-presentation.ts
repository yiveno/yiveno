/**
 * 保存时回响 · 展示文案与 UI 计划（纯函数；供 content 接线与单测）。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import { formatRecallSavedTime } from '@/core/recall/format-recall-saved-time'
import type { CaptureEchoHit } from '@/core/recall/resolve-capture-echo'

/**
 * 回响行自动收起（毫秒）。
 * 不做悬停延长：用户不点「展开参考」则按时收起，避免打扰保存抓住感。
 */
export const ECHO_AUTO_COLLAPSE_MS = 2000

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
  options?: { nowMs?: number; locale?: string }
): CaptureEchoPresentation | null {
  const savedAt =
    hit.item.type === 'bookmark'
      ? (hit.item.payload.chromeCreatedAt ?? hit.item.createdAt)
      : hit.item.createdAt
  const labels = formatRecallSavedTime(savedAt, {
    ...(options?.nowMs !== undefined ? { nowMs: options.nowMs } : {}),
    ...(options?.locale ? { locale: options.locale } : {})
  })
  if (!labels) {
    return null
  }

  const note = hit.item.clues.note?.trim() ?? ''
  const hasNote = note.length > 0
  const rawPreview = hasNote
    ? note
    : hit.item.type === 'text_excerpt'
      ? hit.item.payload.selectedText
      : (hit.item.clues.title ?? hit.item.payload.title)

  return {
    memoryItemId: hit.item.id,
    item: hit.item,
    relativeTime: labels.relative,
    hasNote,
    preview: truncateCaptureEchoPreview(rawPreview)
  }
}

/**
 * 异步查库完成后是否仍应展示回响。
 * 面板已收起或无命中 → 丢弃；不改保存主态。
 */
export function planCaptureEchoUi(input: {
  panelOpen: boolean
  presentation: CaptureEchoPresentation | null
}): { show: false } | { show: true; presentation: CaptureEchoPresentation } {
  if (!input.panelOpen || !input.presentation) {
    return { show: false }
  }
  return { show: true, presentation: input.presentation }
}
