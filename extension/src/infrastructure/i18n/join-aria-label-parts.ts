/**
 * 拼接 aria-label 的主文案与 hint：中文用「，」，英文保持「. 」。
 */

import type { UiLocaleId } from '@/core/i18n/ui-locale'

/** 把 label 与 hint 拼成一条 aria-label；hint 空则只返回 label。 */
export function joinAriaLabelParts(
  label: string,
  hint: string | null | undefined,
  locale: UiLocaleId
): string {
  const trimmedHint = hint?.trim() ?? ''
  if (!trimmedHint) {
    return label
  }
  const separator = locale === 'zh_CN' ? '，' : '. '
  return `${label}${separator}${trimmedHint}`
}
