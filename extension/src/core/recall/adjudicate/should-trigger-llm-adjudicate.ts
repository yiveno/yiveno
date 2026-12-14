/**
 * 条件 LLM 裁决触发：弱证据档或 Top1 词面命中 < 3；强档不触发。
 * 豁免（调用方）：omnibox / 纯约束浏览 / behaviorPreference / 零候选 / 离线。
 */

import type { LlmAdjudicateTriggerReason } from '@/core/recall/adjudicate/llm-adjudicate-types'
import {
  countTop1LexicalHits,
  STRONG_LEXICAL_HIT_MIN
} from '@/core/recall/adjudicate/serialize-adjudicate-candidate'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

export type ShouldTriggerLlmAdjudicateInput = {
  result: RecallResult
  /** 合并后有效线索。 */
  query: string
}

export type ShouldTriggerLlmAdjudicateDecision = {
  trigger: boolean
  reason: LlmAdjudicateTriggerReason | null
  top1LexicalHits: number
  /** 弱证据档：outcome=need_a_clue。 */
  weakOutcome: boolean
  /** Top1 词面不足强档门槛。 */
  lexicalWeak: boolean
  /** 零候选：不触发。 */
  zeroCandidates: boolean
}

/** 邻域池（topPick + alsoPossible）。 */
export function collectAdjudicatePool(result: RecallResult): RecallMatch[] {
  return [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible]
}

/**
 * 是否应触发裁决。
 * - 强档 = top_pick 且 Top1 词面 ≥ 3 → 不触发
 * - 弱档（need_a_clue）或词面 < 3 → 触发
 */
export function shouldTriggerLlmAdjudicate(
  input: ShouldTriggerLlmAdjudicateInput
): ShouldTriggerLlmAdjudicateDecision {
  const pool = collectAdjudicatePool(input.result)
  if (pool.length === 0 || input.result.outcome === 'no_match') {
    return {
      trigger: false,
      reason: null,
      top1LexicalHits: 0,
      weakOutcome: false,
      lexicalWeak: false,
      zeroCandidates: true
    }
  }

  const top1 = input.result.topPick ?? pool[0] ?? null
  const top1LexicalHits = countTop1LexicalHits(input.query, top1)
  const weakOutcome = input.result.outcome === 'need_a_clue'
  const lexicalWeak = top1LexicalHits < STRONG_LEXICAL_HIT_MIN

  // 强档：top_pick + 强词面 → 零延迟零配额
  if (input.result.outcome === 'top_pick' && !lexicalWeak) {
    return {
      trigger: false,
      reason: null,
      top1LexicalHits,
      weakOutcome: false,
      lexicalWeak: false,
      zeroCandidates: false
    }
  }

  if (!weakOutcome && !lexicalWeak) {
    return {
      trigger: false,
      reason: null,
      top1LexicalHits,
      weakOutcome: false,
      lexicalWeak: false,
      zeroCandidates: false
    }
  }

  let reason: LlmAdjudicateTriggerReason = 'lexical_weak'
  if (weakOutcome && lexicalWeak) {
    reason = 'both'
  } else if (weakOutcome) {
    reason = 'weak_outcome'
  }

  return {
    trigger: true,
    reason,
    top1LexicalHits,
    weakOutcome,
    lexicalWeak,
    zeroCandidates: false
  }
}
