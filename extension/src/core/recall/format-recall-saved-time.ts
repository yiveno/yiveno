/**
 * Recall 卡保存时间展示（相对 + 绝对）。
 * 相对规则与 Vault / Detail 共用 formatRelativeTime。
 */

import { formatRelativeTime } from '@/core/i18n/format-relative-time'
import type { TranslateFn } from '@/core/i18n/translate'

/** 保存时间双标签：相对主展示 + 绝对悬停/读屏。 */
export interface RecallSavedTimeLabels {
  /** 相对时间（如 “3h ago” / “3 小时前”） */
  relative: string
  /** 绝对时间（如 “Aug 1, 2026, 12:00 PM”） */
  absolute: string
}

/** 缺省 locale：测试与未接线调用回落美式英语。 */
const DEFAULT_LOCALE = 'en'

export type FormatRecallSavedTimeOptions = {
  nowMs?: number
  /**
   * @deprecated 已并入 relative_time_just_now；保留参数以免旧调用炸，忽略。
   */
  justSavedLabel?: string
  /** BCP 47（如 `en` / `zh-CN`）；须与当前 UI locale 一致。 */
  locale?: string
  /** 产品面翻译（相对时间 i18n）。 */
  t: TranslateFn
}

/**
 * 将 ISO 保存时间格式化为 Recall 卡 ECS 要素。
 * 未来时间或无效 ISO 返回 null。
 */
export function formatRecallSavedTime(
  iso: string,
  options: FormatRecallSavedTimeOptions
): RecallSavedTimeLabels | null {
  const locale = options.locale?.trim() || DEFAULT_LOCALE
  const now = options.nowMs !== undefined ? new Date(options.nowMs) : undefined
  return formatRelativeTime(iso, {
    t: options.t,
    locale,
    ...(now ? { now } : {})
  })
}
