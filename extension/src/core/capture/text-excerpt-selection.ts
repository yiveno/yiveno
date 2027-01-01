import { optionalProp } from '@/core/common/optional-props'
import { sanitizeHighlightAnchor, type HighlightAnchor } from '@/core/capture/highlight-anchor'

/** 历史选区上下文最大长度（字符；commonAncestorContainer 切片，保留兼容，≠ anchor.quote.prefix/suffix）。 */
export const TEXT_EXCERPT_CONTEXT_MAX_LENGTH = 80 as const

/** MemoryItem 选区正文最大长度。 */
export const TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH = 10_000 as const

export interface NormalizedTextExcerptSelection {
  selectedText: string
  contextBefore?: string
  contextAfter?: string
  anchor?: HighlightAnchor
}

/** 规范化并截断选区文本（含原位锚点清洗与 64 字符封顶）。 */
export function normalizeTextExcerptSelection(input: {
  selectedText: string
  contextBefore?: string
  contextAfter?: string
  anchor?: HighlightAnchor
}): NormalizedTextExcerptSelection | null {
  const selectedText = input.selectedText.trim()
  if (!selectedText) {
    return null
  }

  return {
    selectedText: selectedText.slice(0, TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH),
    ...optionalProp('contextBefore', trimContextSnippet(input.contextBefore)),
    ...optionalProp('contextAfter', trimContextSnippet(input.contextAfter)),
    ...optionalProp('anchor', sanitizeHighlightAnchor(input.anchor))
  }
}

function trimContextSnippet(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  if (!trimmed) {
    return undefined
  }
  return trimmed.slice(0, TEXT_EXCERPT_CONTEXT_MAX_LENGTH)
}
