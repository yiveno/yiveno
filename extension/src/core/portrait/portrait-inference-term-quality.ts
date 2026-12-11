/**
 * 画像推断词质量门槛：复用既有泛词 / 功能词设施，不新造内容别名表。
 * 仅拦新生成的未确认推断；不批量删存量。
 */

import { RECALL_GENERIC_CLUE_TERMS, normalizeRecallText } from '@/core/recall/keyword-filter'
import { isGenericTopicTerm } from '@/core/recall/recall-topic'
import { isPortraitFunctionalTopicAnchor } from '@/core/portrait/portrait-functional-terms'

/**
 * 推断候选是否过噪 / 无区分度。
 * - 功能词（导航/页脚/账号控制台类，含 account/admin）
 * - Recall 主题泛词 / 泛线索词
 * - ASCII 过短（≤2，如 ai）
 */
export function isLowSignalPortraitInferenceTerm(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed) {
    return true
  }
  if (isPortraitFunctionalTopicAnchor(trimmed)) {
    return true
  }
  if (isGenericTopicTerm(trimmed)) {
    return true
  }
  const normalized = normalizeRecallText(trimmed)
  if (!normalized) {
    return true
  }
  if (RECALL_GENERIC_CLUE_TERMS.has(normalized)) {
    return true
  }
  // ASCII 过短几乎无区分度（ai / id / ui …）
  const chars = Array.from(normalized)
  if (chars.length <= 2 && chars.every(ch => ch.charCodeAt(0) <= 0x7f)) {
    return true
  }
  return false
}
