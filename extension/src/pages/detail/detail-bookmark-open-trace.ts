import type { TranslateFn } from '@/core/i18n/translate'

/**
 * 书签详情「行为痕迹」文案：openCount>0 或 lastOpenedAt 有值才拼装；禁写死整句模板。
 */
export function buildDetailBookmarkOpenTraceLabel(input: {
  openCount: number
  lastOpenedAt: string | null | undefined
  formatOpenedAt: (iso: string) => string
  t: TranslateFn
}): string | null {
  const parts: string[] = []
  if (input.openCount > 0) {
    parts.push(input.t('detail_bookmark_open_count', [String(input.openCount)]))
  }
  const last = input.lastOpenedAt?.trim()
  if (last) {
    const formatted = input.formatOpenedAt(last)
    if (formatted) {
      parts.push(input.t('detail_bookmark_last_opened', [formatted]))
    }
  }
  if (parts.length === 0) {
    return null
  }
  return parts.join(' · ')
}
