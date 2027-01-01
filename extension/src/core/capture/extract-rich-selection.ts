/**
 * 页内选区富文本提取（Markdown 含图）。
 * content script / 页内 API 共用；纯 DOM，无 chrome.*。
 */

import { optionalProp } from '@/core/common/optional-props'
import { extractHighlightAnchorFromRange } from '@/core/capture/highlight-anchor'
import { serializeRangeToMarkdown } from '@/core/capture/selection-dom-to-markdown'
import {
  TEXT_EXCERPT_CONTEXT_MAX_LENGTH,
  normalizeTextExcerptSelection,
  type NormalizedTextExcerptSelection
} from '@/core/capture/text-excerpt-selection'

export type RichSelectionExtract = NormalizedTextExcerptSelection

/**
 * 从当前 Selection 提取可保存正文：含图时为 Markdown；纯文本保持可读字面。
 * 纯图选区（toString 为空但含 img）亦须返回媒体引用，禁止当空选区。
 * 同时提取原位锚点（三件套 + normVersion），历史 contextBefore/contextAfter 保留兼容。
 */
export function extractRichSelectionFromSelection(
  selection: Selection | null | undefined,
  baseHref: string
): RichSelectionExtract | null {
  if (!selection || selection.rangeCount === 0) {
    return null
  }

  const range = selection.getRangeAt(0)
  const markdown = serializeRangeToMarkdown(range, baseHref)
  const plain = selection.toString().trim()
  const selectedText = markdown.trim() || plain
  if (!selectedText) {
    return null
  }

  const container = range.commonAncestorContainer
  const fullText = container.textContent ?? ''
  const plainForContext = plain || selectedText.replace(/!\[[^\]]*]\([^)]*\)/g, ' ').trim()
  let contextBefore: string | undefined
  let contextAfter: string | undefined
  if (plainForContext) {
    const selectedIndex = fullText.indexOf(plainForContext)
    if (selectedIndex !== -1) {
      const before = fullText
        .slice(Math.max(0, selectedIndex - TEXT_EXCERPT_CONTEXT_MAX_LENGTH), selectedIndex)
        .trim()
      const after = fullText
        .slice(
          selectedIndex + plainForContext.length,
          selectedIndex + plainForContext.length + TEXT_EXCERPT_CONTEXT_MAX_LENGTH
        )
        .trim()
      contextBefore = before || undefined
      contextAfter = after || undefined
    }
  }

  const anchor = extractHighlightAnchorFromRange(range)

  return normalizeTextExcerptSelection({
    selectedText,
    ...optionalProp('contextBefore', contextBefore),
    ...optionalProp('contextAfter', contextAfter),
    ...optionalProp('anchor', anchor)
  })
}
