/**
 * 产品面相对时间（Detail / Vault / Recall 等展示位）。
 * 精确时间另用 absolute；本模块不碰日志/导出/设置记录。
 */

import type { TranslateFn } from '@/core/i18n/translate'

const MS_MINUTE = 60_000
const MS_HOUR = 60 * MS_MINUTE

function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n)
}

function formatClockHm(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

/** 绝对时间（title / 悬停）；locale 与 UI 一致。 */
export function formatAbsoluteDateTime(iso: string, locale: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  return date.toLocaleString(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
}

export type FormatRelativeTimeOptions = {
  t: TranslateFn
  /** BCP 47，如 en / zh-CN */
  locale: string
  now?: Date
}

export type RelativeTimeLabels = {
  relative: string
  absolute: string
}

/**
 * 相对时间主文案 + 绝对悬停。
 * 规则：1m 内刚刚；1h 内 X 分钟前；今天内 X 小时前；昨天/前天带时钟；一周内 X 天前；更久日期；跨年带年。
 */
export function formatRelativeTime(
  iso: string,
  options: FormatRelativeTimeOptions
): RelativeTimeLabels | null {
  const trimmed = iso.trim()
  if (!trimmed) {
    return null
  }
  const date = new Date(trimmed)
  if (Number.isNaN(date.getTime())) {
    return null
  }
  const now = options.now ?? new Date()
  const diffMs = now.getTime() - date.getTime()
  if (diffMs < 0) {
    return null
  }

  const absolute = formatAbsoluteDateTime(trimmed, options.locale)
  const { t } = options

  if (diffMs < MS_MINUTE) {
    return { relative: t('relative_time_just_now'), absolute }
  }
  if (diffMs < MS_HOUR) {
    const minutes = Math.max(1, Math.floor(diffMs / MS_MINUTE))
    return { relative: t('relative_time_minutes_ago', [String(minutes)]), absolute }
  }

  const todayStart = startOfLocalDay(now)
  const dateStart = startOfLocalDay(date)
  const dayDiff = Math.round((todayStart.getTime() - dateStart.getTime()) / (24 * MS_HOUR))

  if (dayDiff === 0) {
    const hours = Math.max(1, Math.floor(diffMs / MS_HOUR))
    return { relative: t('relative_time_hours_ago', [String(hours)]), absolute }
  }
  if (dayDiff === 1) {
    return {
      relative: t('relative_time_yesterday', [formatClockHm(date)]),
      absolute
    }
  }
  if (dayDiff === 2) {
    return {
      relative: t('relative_time_day_before_yesterday', [formatClockHm(date)]),
      absolute
    }
  }
  if (dayDiff >= 3 && dayDiff < 7) {
    return { relative: t('relative_time_days_ago', [String(dayDiff)]), absolute }
  }

  if (date.getFullYear() === now.getFullYear()) {
    return {
      relative: t('relative_time_month_day', [String(date.getMonth() + 1), String(date.getDate())]),
      absolute
    }
  }
  return {
    relative: t('relative_time_year_month_day', [
      String(date.getFullYear()),
      String(date.getMonth() + 1),
      String(date.getDate())
    ]),
    absolute
  }
}
