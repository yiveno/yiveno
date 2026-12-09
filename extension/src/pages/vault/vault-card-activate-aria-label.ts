/**
 * Vault 卡片主激活钮 aria-label 瘦身（AUD-05）：
 * 摘要最多 80 字 + 来源页名 + 保存时间，总长 ≤ 120。
 */

/** 摘录/标题语义摘要上限（字符）。 */
export const VAULT_CARD_ARIA_SUMMARY_MAX = 80

/** 卡片 aria-label 总长上限（字符）。 */
export const VAULT_CARD_ARIA_LABEL_MAX = 120

function truncateChars(text: string, max: number): string {
  if (max <= 0) {
    return ''
  }
  if (text.length <= max) {
    return text
  }
  if (max === 1) {
    return '…'
  }
  return `${text.slice(0, max - 1)}…`
}

/**
 * 拼主激活可访问名：可选类型前缀 + 摘要（≤80）+ 来源页名 + 保存时间；总长夹到 ≤120。
 */
export function buildVaultCardActivateAriaLabel(input: {
  /** 摘录正文或书签标题等主摘要 */
  summary: string
  /** 来源页名（摘录 pageTitle；书签可用域名/标题） */
  sourceName?: string | null | undefined
  /** 已格式化的保存时间展示 */
  savedAtLabel?: string | null | undefined
  /** 混排时的类型标签（如「摘录」） */
  typePrefix?: string | null | undefined
}): string {
  const summary = truncateChars(input.summary.trim(), VAULT_CARD_ARIA_SUMMARY_MAX)
  const parts: string[] = []
  const typePrefix = input.typePrefix?.trim()
  if (typePrefix) {
    parts.push(typePrefix)
  }
  if (summary) {
    parts.push(summary)
  }
  const sourceName = input.sourceName?.trim()
  if (sourceName) {
    parts.push(sourceName)
  }
  const savedAtLabel = input.savedAtLabel?.trim()
  if (savedAtLabel) {
    parts.push(savedAtLabel)
  }
  return truncateChars(parts.join('. '), VAULT_CARD_ARIA_LABEL_MAX)
}
