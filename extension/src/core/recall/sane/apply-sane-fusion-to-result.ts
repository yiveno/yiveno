/**
 * 将 SANE 融合序写回 RecallResult（A0 top1 保护；abstain 门两分支）。
 */

import { applySaneAbstainGate } from '@/core/recall/sane/fuse-sane-ranking'
import type { SaneFusionMeta } from '@/core/recall/sane/sane-types'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

/** 从结果抽出有序 id（topPick ⊕ alsoPossible）。 */
export function rankedIdsFromRecallResult(result: RecallResult): string[] {
  const ids: string[] = []
  if (result.topPick) ids.push(result.topPick.item.id)
  for (const match of result.alsoPossible) {
    ids.push(match.item.id)
  }
  return ids
}

/** 邻域池（含头名）。 */
export function collectSanePool(result: RecallResult): RecallMatch[] {
  return [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible]
}

/**
 * 按融合 id 序重排；未知 id 跳过。
 * abstain_empty → 诚实空（沿用既有 emptyKind 口径，不写死文案）。
 */
export function applySaneFusionToResult(input: {
  a0Result: RecallResult
  a1SelectedIds: readonly string[]
  abstain: boolean
  keywordLeaderProtected: boolean
  meta: Omit<SaneFusionMeta, 'mode' | 'status'> & { status: SaneFusionMeta['status'] }
}): RecallResult {
  const a0Ids = rankedIdsFromRecallResult(input.a0Result)
  const fused = applySaneAbstainGate({
    a0Top: a0Ids,
    a1Selected: input.a1SelectedIds,
    abstain: input.abstain,
    keywordLeaderProtected: input.keywordLeaderProtected
  })

  const poolById = new Map(collectSanePool(input.a0Result).map(m => [m.item.id, m]))
  // A1 可能从候选池选到 A0 首屏外的 id——调用方须把完整候选 match 并入 poolById
  const byId = poolById

  const saneFusion: SaneFusionMeta = {
    status: input.meta.status,
    mode: fused.mode,
    keywordLeaderProtected: fused.keywordLeaderProtected,
    ...(input.meta.latencyMs !== undefined ? { latencyMs: input.meta.latencyMs } : {}),
    ...(input.meta.latencyBucket !== undefined ? { latencyBucket: input.meta.latencyBucket } : {}),
    ...(input.meta.fallbackReason !== undefined
      ? { fallbackReason: input.meta.fallbackReason }
      : {})
  }

  if (fused.mode === 'abstain_empty') {
    return {
      ...input.a0Result,
      outcome: 'no_match',
      topPick: null,
      alsoPossible: [],
      totalRankedCount: 0,
      emptyKind: input.a0Result.emptyKind ?? 'unconstrained',
      relatedGuess: null,
      saneFusion
    }
  }

  const orderedMatches: RecallMatch[] = []
  for (const id of fused.rankedIds) {
    const match = byId.get(id)
    if (match) orderedMatches.push(match)
  }

  if (orderedMatches.length === 0) {
    return {
      ...input.a0Result,
      outcome: 'no_match',
      topPick: null,
      alsoPossible: [],
      totalRankedCount: 0,
      emptyKind: input.a0Result.emptyKind ?? 'unconstrained',
      saneFusion
    }
  }

  const topPick =
    fused.mode === 'abstain_keep_top1' ? (orderedMatches[0] ?? null) : orderedMatches[0]!
  const alsoPossible = fused.mode === 'abstain_keep_top1' ? [] : orderedMatches.slice(1)

  // 保留 A0 的 outcome 门（top_pick vs need_a_clue），除非只剩空
  let outcome = input.a0Result.outcome
  if (fused.mode === 'abstain_keep_top1') {
    outcome = topPick
      ? input.a0Result.outcome === 'need_a_clue'
        ? 'need_a_clue'
        : 'top_pick'
      : 'no_match'
  } else if (topPick) {
    outcome = input.a0Result.outcome === 'no_match' ? 'need_a_clue' : input.a0Result.outcome
  }

  const { emptyKind: _a0EmptyKind, ...a0Rest } = input.a0Result
  return {
    ...a0Rest,
    outcome,
    topPick,
    alsoPossible,
    totalRankedCount: (topPick ? 1 : 0) + alsoPossible.length,
    ...(outcome === 'no_match' ? { emptyKind: input.a0Result.emptyKind ?? 'unconstrained' } : {}),
    saneFusion
  }
}

/** 仅标记 pending / fallback，不改邻域序。 */
export function attachSaneFusionMeta(result: RecallResult, meta: SaneFusionMeta): RecallResult {
  return { ...result, saneFusion: meta }
}
