/**
 * 条件 LLM 裁决 / 契合重排触发：
 * - fitContext 非空 → 契合有序重排（即使强词面 / 约束邻域）
 * - 否则弱证据档或 Top1 词面命中 < 3
 * 豁免（调用方）：omnibox / 行为偏好 / 零候选 / 离线；
 * 纯约束浏览豁免仅在无 fitContext 时生效。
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
  /** 合并后 fitContext；非空优先触发契合模式。 */
  fitContext?: readonly string[]
}

export type ShouldTriggerLlmAdjudicateDecision = {
  trigger: boolean
  reason: LlmAdjudicateTriggerReason | null
  /** 契合有序重排（vs 主题裁决）。 */
  fitMode: boolean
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
 * 是否应触发裁决席位。
 * - fitContext 非空 → 触发 fit 模式（不因强词面跳过）
 * - 强档 = top_pick 且 Top1 词面 ≥ 3 → 不触发（无 fit）
 * - 弱档（need_a_clue）或词面 < 3 → 主题裁决
 */
export function shouldTriggerLlmAdjudicate(
  input: ShouldTriggerLlmAdjudicateInput
): ShouldTriggerLlmAdjudicateDecision {
  const pool = collectAdjudicatePool(input.result)
  const fitContext = (input.fitContext ?? []).map(p => p.trim()).filter(Boolean)
  const hasFit = fitContext.length > 0

  if (pool.length === 0 || input.result.outcome === 'no_match') {
    return {
      trigger: false,
      reason: null,
      fitMode: false,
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

  if (hasFit) {
    return {
      trigger: true,
      reason: 'fit_context',
      fitMode: true,
      top1LexicalHits,
      weakOutcome,
      lexicalWeak,
      zeroCandidates: false
    }
  }

  // 强档：top_pick + 强词面 → 零延迟零配额
  if (input.result.outcome === 'top_pick' && !lexicalWeak) {
    return {
      trigger: false,
      reason: null,
      fitMode: false,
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
      fitMode: false,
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
    fitMode: false,
    top1LexicalHits,
    weakOutcome,
    lexicalWeak,
    zeroCandidates: false
  }
}
