import { optionalProp } from '@/core/common/optional-props'
import {
  normalizeTextExcerptSelection,
  type NormalizedTextExcerptSelection
} from '@/core/capture/text-excerpt-selection'

/**
 * 框选确认层：把用户校对后的正文规范成可保存选区。
 * trim 后为空 → null；非空则带入上下文并走 {@link normalizeTextExcerptSelection}。
 */
export function buildRegionConfirmSelection(
  editedText: string,
  extracted: { contextBefore?: string; contextAfter?: string }
): NormalizedTextExcerptSelection | null {
  const trimmed = editedText.trim()
  if (!trimmed) {
    return null
  }
  return normalizeTextExcerptSelection({
    selectedText: trimmed,
    ...optionalProp('contextBefore', extracted.contextBefore),
    ...optionalProp('contextAfter', extracted.contextAfter)
  })
}
