/**
 * YYYY-MM-DD（本地时区日历日）。
 * 导出文件名与面单日期共用；禁止 toISOString().slice(0,10)（UTC 会跨日偏差）。
 */
export function formatLocalCalendarDay(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate
  if (Number.isNaN(d.getTime())) {
    return '----.--.--'
  }
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
