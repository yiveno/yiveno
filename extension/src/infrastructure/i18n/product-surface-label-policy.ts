/**
 * 产品面文案禁用词策略（术语表：对用户禁止 Search / Library，用 Find / Filter / vault）。
 * 供 i18n:check 全量扫描与启动门禁复用。
 */

/** 整词 Search 及其动词形态（大小写不敏感）；research 等不命中。 */
const FORBIDDEN_SEARCH_PATTERN = /\bsearch(?:es|ed|ing)?\b/i

/** 整词 Library（大小写不敏感）；须用 vault。 */
const FORBIDDEN_LIBRARY_PATTERN = /\blibrary\b/i

export interface ProductSurfaceLabelViolation {
  key: string
  message: string
  matched: string
}

/** 返回命中的禁用词；无违规则 null。 */
export function findProductSurfaceLabelViolation(text: string): string | null {
  const search = text.match(FORBIDDEN_SEARCH_PATTERN)
  if (search) {
    return search[0]
  }
  const library = text.match(FORBIDDEN_LIBRARY_PATTERN)
  return library ? library[0] : null
}

/** 校验单条用户可见文案。 */
export function assertProductSurfaceLabelAllowed(label: string): void {
  const matched = findProductSurfaceLabelViolation(label)
  if (matched) {
    throw new Error(`产品面文案禁止包含 ${matched}: ${label}`)
  }
}

/** 扫描 chrome.i18n messages.json 全量 message 字段。 */
export function scanEnMessagesForProductSurfaceViolations(
  messages: Record<string, { message?: string }>
): ProductSurfaceLabelViolation[] {
  const violations: ProductSurfaceLabelViolation[] = []
  for (const [key, entry] of Object.entries(messages)) {
    const message = entry.message ?? ''
    const matched = findProductSurfaceLabelViolation(message)
    if (matched) {
      violations.push({ key, message, matched })
    }
  }
  return violations.sort((a, b) => a.key.localeCompare(b.key))
}
