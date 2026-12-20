import { formatAbsoluteDateTime, formatRelativeTime } from '@/core/i18n/format-relative-time'
import { getUILanguage, t } from '@/infrastructure/i18n/t'

/**
 * Vault 摘录/书签列表：相对时间主展示（与 Detail / Recall 同口径）。
 * 精确时间见 formatVaultSavedAtTitle（悬停 title）。
 */
export function formatVaultSavedAt(iso: string, now: Date = new Date()): string {
  const labels = formatRelativeTime(iso, {
    t,
    locale: getUILanguage(),
    now
  })
  return labels?.relative ?? ''
}

/** Vault 卡悬停：绝对本地时间。 */
export function formatVaultSavedAtTitle(iso: string): string {
  return formatAbsoluteDateTime(iso, getUILanguage())
}

/**
 * 设置页等：日期+时间人类可读（始终含年；走浏览器本地时区，不写死 UTC）。
 * 例：en → `Dec 8, 2026, 5:59 PM`；zh_CN → `2026年12月8日 17:59`（具体标点随引擎）。
 */
export function formatLocalizedDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  return date.toLocaleString(getUILanguage(), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  })
}
