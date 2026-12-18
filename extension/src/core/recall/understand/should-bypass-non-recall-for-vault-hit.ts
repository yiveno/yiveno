/**
 * Gate A+ 本地兜底：云端把 how-to 判成 world question 时，
 * 若库内已有强词面命中，仍走检索，不给纯问答答复。
 */
import { filterKeywordMatchesBeforeCollapse } from '@/core/recall/build-recall-result'
import { RECALL_TOP_PICK_MIN_SCORE } from '@/core/recall/keyword-filter-weights'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { RecallClueIntent } from '@/core/recall/parse-recall-clue-types'

export type BypassNonRecallForVaultHitInput = {
  /** 理解层 intent（仅 question 触发探库）。 */
  intent: RecallClueIntent | null | undefined
  /** 原始线索（trim 后）。 */
  clue: string
  /** 本机有效条目（探库用）。 */
  items: readonly MemoryItem[]
}

/**
 * 是否因库内强词面命中而豁免非召回短路。
 * - 仅 intent=question（how-to / 事实问被误路由时）
 * - Top1 关键词分 ≥ Top Pick 门槛
 */
export function shouldBypassNonRecallGateForVaultHit(
  input: BypassNonRecallForVaultHitInput
): boolean {
  if (input.intent !== 'question') {
    return false
  }
  const clue = input.clue.trim()
  if (!clue || input.items.length === 0) {
    return false
  }
  const matches = filterKeywordMatchesBeforeCollapse([...input.items], clue)
  const best = matches[0]
  return Boolean(best && best.score >= RECALL_TOP_PICK_MIN_SCORE)
}
