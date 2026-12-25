import { TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH } from '@/core/capture/text-excerpt-selection'
import type { TextExcerptPayload } from '@/core/memory/payload'
import { getTextExcerptSourceIdentity } from '@/core/memory/text-excerpt-source'

/** 摘录保存去重正文：trim + 10_000 截断（与 createTextExcerpt / 选区归一一致）。 */
export function normalizeExcerptDedupeText(selectedText: string): string {
  return selectedText.trim().slice(0, TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH)
}

const DEDUPE_KEY_SEP = '\u001e'

/** 去重键序列化（来源身份 + 归一正文）；预览与 repository 共用。 */
export function serializeTextExcerptDedupeKey(
  sourceIdentity: string,
  normalizedText: string
): string {
  return `${sourceIdentity}${DEDUPE_KEY_SEP}${normalizedText}`
}

/** 由 payload 字段计算摘录去重键。 */
export function buildTextExcerptDedupeKey(
  payload: Pick<TextExcerptPayload, 'selectedText' | 'sourceUrl' | 'sourceLabel'>
): string {
  const sourceIdentity = getTextExcerptSourceIdentity(payload)
  const normalizedText = normalizeExcerptDedupeText(payload.selectedText)
  return serializeTextExcerptDedupeKey(sourceIdentity, normalizedText)
}
