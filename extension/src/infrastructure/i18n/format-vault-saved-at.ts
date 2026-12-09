import { getUILanguage } from '@/infrastructure/i18n/t'

/** Vault 摘录/书签列表：保存时间展示（locale 感知；非当年补年份）。 */
export function formatVaultSavedAt(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  const includeYear = date.getFullYear() !== new Date().getFullYear()
  return date.toLocaleString(getUILanguage(), {
    ...(includeYear ? { year: 'numeric' as const } : {}),
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  })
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
