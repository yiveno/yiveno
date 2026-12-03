/**
 * Vault 关键字检索结果高亮：按多词项拆分展示文本为片段（命中 / 非命中）。
 * 词项口径应与 `tokenizeKeywordQuery`（keyword-conformance 入选）一致；本函数只做展示拆分。
 * 大小写不敏感、子串匹配；重叠区间合并；不改原文大小写。
 */

/** 高亮片段：hit 为命中子串。 */
export interface HighlightTextPart {
  text: string
  hit: boolean
}

function collectUsableTerms(terms: readonly string[] | null | undefined): string[] {
  if (!terms || terms.length === 0) {
    return []
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of terms) {
    const term = raw.trim()
    if (!term) {
      continue
    }
    const key = term.toLocaleLowerCase('en-US')
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    out.push(term)
  }
  return out
}

/**
 * 按词项拆分原文为片段数组（组件只渲染片段，禁止 v-html）。
 * - 无文本 → `[]`
 * - 无可用词项 / 无命中 → 单段 `hit: false`
 * - 多词重叠 → 合并为连续命中区间
 */
export function splitTextByHighlightTerms(
  text: string,
  terms: readonly string[] | null | undefined
): HighlightTextPart[] {
  if (!text) {
    return []
  }

  const needles = collectUsableTerms(terms)
  if (needles.length === 0) {
    return [{ text, hit: false }]
  }

  const lowerText = text.toLocaleLowerCase('en-US')
  const ranges: Array<{ start: number; end: number }> = []

  for (const needle of needles) {
    const lowerNeedle = needle.toLocaleLowerCase('en-US')
    if (!lowerNeedle) {
      continue
    }
    let from = 0
    while (from < lowerText.length) {
      const index = lowerText.indexOf(lowerNeedle, from)
      if (index < 0) {
        break
      }
      ranges.push({ start: index, end: index + lowerNeedle.length })
      from = index + lowerNeedle.length
    }
  }

  if (ranges.length === 0) {
    return [{ text, hit: false }]
  }

  ranges.sort((a, b) => a.start - b.start || a.end - b.end)
  const merged: Array<{ start: number; end: number }> = []
  for (const range of ranges) {
    const last = merged[merged.length - 1]
    if (!last || range.start > last.end) {
      merged.push({ start: range.start, end: range.end })
    } else {
      last.end = Math.max(last.end, range.end)
    }
  }

  const parts: HighlightTextPart[] = []
  let cursor = 0
  for (const range of merged) {
    if (range.start > cursor) {
      parts.push({ text: text.slice(cursor, range.start), hit: false })
    }
    parts.push({ text: text.slice(range.start, range.end), hit: true })
    cursor = range.end
  }
  if (cursor < text.length) {
    parts.push({ text: text.slice(cursor), hit: false })
  }

  return parts.length > 0 ? parts : [{ text, hit: false }]
}
