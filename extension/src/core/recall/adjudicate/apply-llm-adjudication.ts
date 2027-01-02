/**
 * 将裁决 / 契合重排落到 RecallResult。
 * 主题裁决：found / weak_only / none；契合：有序重排且不藏卡。
 */

import type {
  LlmAdjudicateValidated,
  LlmFitRerankValidated
} from '@/core/recall/adjudicate/llm-adjudicate-types'
import {
  preferNonExcerptTypeSelectionHead,
  RECALL_RESULT_MAX_VISIBLE_DOM
} from '@/core/recall/build-recall-result'
import { shouldApplyTypeHardGate } from '@/core/recall/orchestrate-keyword-recall'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

/** prior 邻域（topPick ⊕ alsoPossible）相对序。 */
function priorNeighborhoodPool(prior: RecallResult): RecallMatch[] {
  return [...(prior.topPick ? [prior.topPick] : []), ...prior.alsoPossible]
}

/**
 * 裁决 kept 后回拼 prior 窗外尾池（未进 kept 的项，按 prior 相对序），
 * 总数 ≤ {@link RECALL_RESULT_MAX_VISIBLE_DOM}。
 */
function appendPriorTailAfterKept(
  kept: readonly RecallMatch[],
  prior: RecallResult
): RecallMatch[] {
  const used = new Set(kept.map(match => match.item.id))
  const combined: RecallMatch[] = [...kept]
  for (const match of priorNeighborhoodPool(prior)) {
    if (combined.length >= RECALL_RESULT_MAX_VISIBLE_DOM) {
      break
    }
    if (used.has(match.item.id)) {
      continue
    }
    used.add(match.item.id)
    combined.push(match)
  }
  return combined
}

/** 类型代选打开时，裁决/契合重排后仍须挡摘录占首。 */
function withTypeSelectionHeadGuard(prior: RecallResult, ordered: RecallMatch[]): RecallMatch[] {
  const typeAnchor = prior.parsed?.typeAnchor
  if (!typeAnchor || !shouldApplyTypeHardGate(typeAnchor, prior.clue, prior.parsed)) {
    return ordered
  }
  return preferNonExcerptTypeSelectionHead(ordered, typeAnchor)
}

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
    fitRerankVerdict: _fitVerdict,
    ...rest
  } = prior
  void _emptyKind
  void _relatedGuess
  void _assistantFollowUp
  void _reason
  void _fitVerdict
  return rest
}

/**
 * 按裁决重排：strong → weak；丢弃 unrelated（保护「都不是」不全池否定误拉黑尾部——
 * 尾部未进 TopK 的原序候选也不因 unrelated 误杀；此处仅对已裁决 TopK 生效）。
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
    // none / kept 空：全清空，不回拼尾池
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

  const orderedKept = withTypeSelectionHeadGuard(prior, kept)
  // found / weak_only：回拼 prior 第 6–20 位窗外尾池（未进 kept），≤ MAX_VISIBLE
  const withTail = appendPriorTailAfterKept(orderedKept, prior)

  if (validated.verdict === 'weak_only') {
    return {
      ...base,
      outcome: 'need_a_clue',
      topPick: null,
      alsoPossible: withTail,
      totalRankedCount: withTail.length,
      rerankStatus: 'llm_adjudicate_ok',
      ...(topReason ? { adjudicationEvidenceReason: topReason } : {})
    }
  }

  // found：邻域 = kept ⊕ prior 尾池。
  // 弱佐证入池（prior=need_a_clue）不得被 LLM 抬回 top_pick——只改序，保持猜测档。
  const head = withTail[0] ?? null
  const rest = withTail.slice(1)
  if (prior.outcome === 'need_a_clue') {
    return {
      ...base,
      outcome: 'need_a_clue',
      topPick: null,
      alsoPossible: withTail,
      totalRankedCount: withTail.length,
      rerankStatus: 'llm_adjudicate_ok',
      ...(topReason ? { adjudicationEvidenceReason: topReason } : {})
    }
  }
  return {
    ...base,
    outcome: 'top_pick',
    topPick: head,
    alsoPossible: rest,
    totalRankedCount: withTail.length,
    rerankStatus: 'llm_adjudicate_ok',
    ...(topReason ? { adjudicationEvidenceReason: topReason } : {})
  }
}

/**
 * 契合有序重排：按 orderedIds 重排已裁决窗；窗外原序尾随；不隐藏冲突卡。
 * all_conflict 仍保留完整邻域，挂 fitRerankVerdict 供 framing 诚实说明调性偏差。
 */
export function applyLlmFitRerankToResult(
  prior: RecallResult,
  pool: readonly RecallMatch[],
  validated: LlmFitRerankValidated
): RecallResult {
  const byId = new Map(pool.map(match => [match.item.id, match]))
  const base = stripPresentationFields(prior)

  const ordered: RecallMatch[] = []
  const used = new Set<string>()
  for (const id of validated.orderedIds) {
    const match = byId.get(id)
    if (!match || used.has(id)) {
      continue
    }
    used.add(id)
    ordered.push(match)
  }
  // 窗内漏排兜底：按原池相对序补回（不藏卡）
  for (const match of pool) {
    if (!used.has(match.item.id)) {
      ordered.push(match)
    }
  }

  // 窗外原邻域（未进 TopK）按 prior 相对序尾随
  const priorPool = [...(prior.topPick ? [prior.topPick] : []), ...prior.alsoPossible]
  for (const match of priorPool) {
    if (!used.has(match.item.id) && !byId.has(match.item.id)) {
      ordered.push(match)
      used.add(match.item.id)
    }
  }

  const topReason =
    validated.evidence.find(row => row.id === ordered[0]?.item.id)?.reason ??
    validated.evidence[0]?.reason ??
    null

  // 契合只改序：保留原 outcome 档；全冲突也不谎报没找到；类型代选仍挡摘录占首
  const orderedGuarded = withTypeSelectionHeadGuard(prior, ordered)
  const head = orderedGuarded[0] ?? null
  const rest = orderedGuarded.slice(1)
  const keepTopPick = prior.outcome === 'top_pick' && head !== null

  return {
    ...base,
    outcome: keepTopPick
      ? 'top_pick'
      : prior.outcome === 'need_a_clue'
        ? 'need_a_clue'
        : 'top_pick',
    topPick: keepTopPick ? head : prior.outcome === 'need_a_clue' ? null : head,
    alsoPossible: keepTopPick ? rest : prior.outcome === 'need_a_clue' ? orderedGuarded : rest,
    totalRankedCount: orderedGuarded.length,
    rerankStatus: 'llm_adjudicate_ok',
    fitRerankVerdict: validated.fitVerdict,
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
