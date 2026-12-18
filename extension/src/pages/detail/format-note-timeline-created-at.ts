/**
 * 附注时间轴时间列：今天 / 今年非今天 / 跨年三档（locale 感知，不写死格式串）。
 */

import { getUILanguage } from '@/infrastructure/i18n/t'

function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

/**
 * 紧凑三档（今天 / 今年非今天 / 跨年）。创建与编辑时间列共用。
 * @param iso createdAt 或 updatedAt
 * @param now 可选墙钟（测三档用）
 */
export function formatNoteTimelineCreatedAt(iso: string, now: Date = new Date()): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  const locale = getUILanguage()
  if (isSameLocalDay(date, now)) {
    return date.toLocaleTimeString(locale, {
      hour: '2-digit',
      minute: '2-digit'
    })
  }
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleString(locale, {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    })
  }
  return date.toLocaleDateString(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  })
}

/** title / aria：完整本地日期时间（含年月日时分） */
export function formatNoteTimelineFullAt(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString(getUILanguage(), {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}
