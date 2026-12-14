/**
 * 条件 LLM 裁决：结构化判定与 rerankStatus 闭集。
 */

/** 单候选主题相关度判定。 */
export type LlmAdjudicateJudgment = 'strong' | 'weak' | 'unrelated'

/** 整轮裁决结论。 */
export type LlmAdjudicateVerdict = 'found' | 'weak_only' | 'none'

/** 单候选裁决行。 */
export type LlmAdjudicateCandidateRow = {
  id: string
  judgment: LlmAdjudicateJudgment
  /** 一句话证据理由（不暴露分数）。 */
  reason: string
}

/** schema 校验通过后的裁决结果。 */
export type LlmAdjudicateValidated = {
  verdict: LlmAdjudicateVerdict
  candidates: LlmAdjudicateCandidateRow[]
  /** 模型 verdict 与 judgments 派生是否一致（仅诊断）。 */
  verdictConsistent: boolean
}

/**
 * 相关性复核状态（挂 RecallResult；供 framing 诚实归因）。
 * - ok：裁决成功并改写邻域
 * - timeout / degraded：fail-open 回原序
 * - skipped：未触发或豁免路径
 */
export type RecallRerankStatus =
  | 'llm_adjudicate_ok' // 裁决成功
  | 'llm_adjudicate_timeout' // 超时 fail-open
  | 'llm_adjudicate_degraded' // 错误/配额/schema fail-open
  | 'llm_adjudicate_skipped' // 未触发

/** 触发裁决的原因（观测 / 单测）。 */
export type LlmAdjudicateTriggerReason =
  | 'weak_outcome' // outcome=need_a_clue（弱证据档）
  | 'lexical_weak' // Top1 词面命中 < 3
  | 'both' // 两者兼有
