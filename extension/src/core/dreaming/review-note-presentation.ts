/**
 * 每日回顾命题卡：标题 / 引文 / 来源展示去复读（纯函数）。
 * 无 pageTitle 时 sourceTitle 常与 note.text / sourceQuote 撞车，禁止三连复读。
 */

import type { DailyReviewNoteView } from '@/core/dreaming/build-daily-review'

/** 回顾引文可见安全上限（与 ReviewPage 展示一致）。 */
export const REVIEW_SOURCE_QUOTE_MAX = 120 as const

/** 单条命题卡的可见面（契约面完整字面仍在 note 上）。 */
export type ReviewNotePresentation = {
  /** 命题正文（主文案，始终展示）。 */
  text: string
  /** 引文；与正文同文时为 null。 */
  quote: string | null
  /**
   * 来源链接可见文案；与正文/引文同文时为 null → UI 用通用「打开来源」。
   * 不决定是否渲染链接（见 showSourceLink）。
   */
  sourceLabel: string | null
  /** 来源条目仍在 → 渲染链接。 */
  showSourceLink: boolean
}

/** 压缩空白后小写，供同文判定。 */
function normalizeForDedupe(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLowerCase()
}

/** 引文截断（末尾省略号）。 */
export function truncateReviewSourceQuote(
  quote: string,
  maxChars: number = REVIEW_SOURCE_QUOTE_MAX
): string {
  const trimmed = quote.trim()
  if (trimmed.length <= maxChars) {
    return trimmed
  }
  return `${trimmed.slice(0, maxChars)}…`
}

/**
 * 从命题视图推导去复读展示。
 * 正文恒显；引文 / 来源标题仅在与已显文案不同时出现。
 */
export function resolveReviewNotePresentation(
  note: Pick<DailyReviewNoteView, 'text' | 'sourceQuote' | 'sourceTitle' | 'sourceExists'>
): ReviewNotePresentation {
  const text = note.text.trim()
  const textKey = normalizeForDedupe(text)

  const quoteRaw = note.sourceQuote.trim()
  let quote: string | null = null
  if (quoteRaw) {
    const truncated = truncateReviewSourceQuote(quoteRaw)
    const quoteKey = normalizeForDedupe(truncated)
    if (quoteKey.length > 0 && quoteKey !== textKey) {
      quote = truncated
    }
  }

  const titleRaw = note.sourceTitle.trim()
  let sourceLabel: string | null = null
  if (titleRaw) {
    const titleKey = normalizeForDedupe(titleRaw)
    const quoteKey = quote ? normalizeForDedupe(quote) : ''
    if (titleKey.length > 0 && titleKey !== textKey && titleKey !== quoteKey) {
      sourceLabel = titleRaw
    }
  }

  return {
    text,
    quote,
    sourceLabel,
    showSourceLink: note.sourceExists
  }
}
