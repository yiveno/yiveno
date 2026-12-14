/**
 * 条件 LLM 裁决 / 处境契合重排：结构化判定与 rerankStatus 闭集。
 */

/** 单候选主题相关度判定（主题裁决模式）。 */
export type LlmAdjudicateJudgment = 'strong' | 'weak' | 'unrelated'

/** 整轮主题裁决结论。 */
export type LlmAdjudicateVerdict = 'found' | 'weak_only' | 'none'

/** 单候选裁决行（主题裁决）。 */
export type LlmAdjudicateCandidateRow = {
  id: string
  judgment: LlmAdjudicateJudgment
  /** 一句话证据理由（不暴露分数）。 */
  reason: string
}

/** schema 校验通过后的主题裁决结果。 */
export type LlmAdjudicateValidated = {
  mode: 'topic'
  verdict: LlmAdjudicateVerdict
  candidates: LlmAdjudicateCandidateRow[]
  /** 模型 verdict 与 judgments 派生是否一致（仅诊断）。 */
  verdictConsistent: boolean
}

/** 处境契合有序重排结论。 */
export type LlmFitRerankVerdict = 'has_fit' | 'all_conflict' | 'uncertain_only'

/** 契合重排单条证据。 */
export type LlmFitRerankEvidenceRow = {
  id: string
  reason: string
}

/** schema 校验通过后的契合重排结果。 */
export type LlmFitRerankValidated = {
  mode: 'fit'
  orderedIds: string[]
  fitVerdict: LlmFitRerankVerdict
  evidence: LlmFitRerankEvidenceRow[]
}

/** 裁决席位校验通过结果（主题或契合）。 */
export type LlmAdjudicateSeatValidated = LlmAdjudicateValidated | LlmFitRerankValidated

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
  | 'both' // 弱档 + 词面弱
  | 'fit_context' // fitContext 非空 → 契合有序重排
