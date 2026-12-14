/**
 * 将裁决 verdict 落到 RecallResult：found / weak_only / none。
 * alsoPossible 只含 weak 及以上；none 走独立 emptyKind，不挂 relatedGuess。
 */

import type { LlmAdjudicateValidated } from '@/core/recall/adjudicate/llm-adjudicate-types'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

const JUDGMENT_RANK: Record<'strong' | 'weak' | 'unrelated', number> = {
  strong: 0,
  weak: 1,
  unrelated: 2
}

/** 去掉可能被裁决改写的呈现字段，再铺新 outcome。 */
function stripPresentationFields(prior: RecallResult): RecallResult {
  const {
    emptyKind: _emptyKind,
    relatedGuess: _relatedGuess,
    assistantFollowUp: _assistantFollowUp,
    adjudicationEvidenceReason: _reason,
    ...rest
  } = prior
  void _emptyKind
  void _relatedGuess
  void _assistantFollowUp
  void _reason
  return rest
}

/**
 * 按裁决重排：strong → weak；丢弃 unrelated（保护「都不是」不全池否定误拉黑尾部——
 * 尾部未进 Top5 的原序候选也不因 unrelated 误杀；此处仅对已裁决 TopK 生效）。
 */
export function applyLlmAdjudicationToResult(
  prior: RecallResult,
  pool: readonly RecallMatch[],
  validated: LlmAdjudicateValidated
): RecallResult {
  const byId = new Map(pool.map(match => [match.item.id, match]))
  const base = stripPresentationFields(prior)

  const kept = validated.candidates
    .filter(row => row.judgment === 'strong' || row.judgment === 'weak')
    .slice()
    .sort((a, b) => {
      const rankDiff = JUDGMENT_RANK[a.judgment] - JUDGMENT_RANK[b.judgment]
      if (rankDiff !== 0) {
        return rankDiff
      }
      // 同档保持原池相对序
      const ai = pool.findIndex(m => m.item.id === a.id)
      const bi = pool.findIndex(m => m.item.id === b.id)
      return ai - bi
    })
    .flatMap(row => {
      const match = byId.get(row.id)
      return match ? [match] : []
    })

  const topReason =
    validated.candidates.find(row => row.judgment === 'strong')?.reason ??
    validated.candidates.find(row => row.judgment === 'weak')?.reason ??
    null

  if (validated.verdict === 'none' || kept.length === 0) {
    return {
      ...base,
      outcome: 'no_match',
      topPick: null,
      alsoPossible: [],
      totalRankedCount: 0,
      emptyKind: 'low_relevance_abstain',
      relatedGuess: null,
      rerankStatus: 'llm_adjudicate_ok',
      ...(topReason ? { adjudicationEvidenceReason: topReason } : {})
    }
  }

  if (validated.verdict === 'weak_only') {
    return {
      ...base,
      outcome: 'need_a_clue',
      topPick: null,
      alsoPossible: kept,
      totalRankedCount: kept.length,
      rerankStatus: 'llm_adjudicate_ok',
      ...(topReason ? { adjudicationEvidenceReason: topReason } : {})
    }
  }

  // found：正常 top_pick；邻域仅 strong+weak
  const head = kept[0] ?? null
  const rest = kept.slice(1)
  return {
    ...base,
    outcome: 'top_pick',
    topPick: head,
    alsoPossible: rest,
    totalRankedCount: kept.length,
    rerankStatus: 'llm_adjudicate_ok',
    ...(topReason ? { adjudicationEvidenceReason: topReason } : {})
  }
}

/** fail-open：保留原序，只挂 rerankStatus。 */
export function attachAdjudicateFailOpen(
  prior: RecallResult,
  status: 'llm_adjudicate_timeout' | 'llm_adjudicate_degraded'
): RecallResult {
  return {
    ...prior,
    rerankStatus: status
  }
}
