/**
 * 将 SANE 融合序写回 RecallResult（A0 top1 保护；abstain 门两分支）。
 *
 * need_a_clue 口径：topPick=null，有序候选全在 alsoPossible（与 Side Panel / 裁决席写回一致），
 * 避免 UI 只读 alsoPossible 时吞掉 top1。
 */

import {
  preferNonExcerptTypeSelectionHead,
  RECALL_RESULT_MAX_VISIBLE_DOM,
  RECALL_RESULT_POOL_LIMIT
} from '@/core/recall/build-recall-result'
import { shouldApplyTypeHardGate } from '@/core/recall/orchestrate-keyword-recall'
import { applySaneAbstainGate } from '@/core/recall/sane/fuse-sane-ranking'
import type { SaneFusionMeta } from '@/core/recall/sane/sane-types'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

/** A1 synopsis 候选池上限（双池 RRF 邻域 ≤50）。 */
export const SANE_CANDIDATE_POOL_LIMIT = RECALL_RESULT_POOL_LIMIT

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
 * 截取 ≤50 的 synopsis 候选池；可注入更宽的双池 RRF 邻域。
 */
export function resolveSaneCandidatePool(
  a0Result: RecallResult,
  candidatePool?: readonly RecallMatch[]
): RecallMatch[] {
  const source = candidatePool ?? collectSanePool(a0Result)
  const seen = new Set<string>()
  const out: RecallMatch[] = []
  for (const match of source) {
    const id = match.item.id
    if (!id || seen.has(id)) continue
    seen.add(id)
    out.push(match)
    if (out.length >= SANE_CANDIDATE_POOL_LIMIT) break
  }
  return out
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
  /** 可选：双池 RRF ≤50 完整候选（供 A1 选到首屏外 id 时解析）。 */
  candidatePool?: readonly RecallMatch[]
}): RecallResult {
  const a0Ids = rankedIdsFromRecallResult(input.a0Result)
  const fused = applySaneAbstainGate({
    a0Top: a0Ids,
    a1Selected: input.a1SelectedIds,
    abstain: input.abstain,
    keywordLeaderProtected: input.keywordLeaderProtected
  })

  const poolMatches = resolveSaneCandidatePool(input.a0Result, input.candidatePool)
  const byId = new Map(poolMatches.map(m => [m.item.id, m]))
  // 确保 A0 首屏 id 可解析（即使注入池缺漏）
  for (const match of collectSanePool(input.a0Result)) {
    if (!byId.has(match.item.id)) byId.set(match.item.id, match)
  }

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

  // 交付展开上限 ≤ MAX_VISIBLE；首屏 PAGE_SIZE 由 UI 切（SANE_FUSION_TOP_K 对齐首屏）
  const deliveryCap = RECALL_RESULT_MAX_VISIBLE_DOM
  const orderedRaw: RecallMatch[] = []
  const usedIds = new Set<string>()
  for (const id of fused.rankedIds) {
    const match = byId.get(id)
    if (!match || usedIds.has(id)) continue
    orderedRaw.push(match)
    usedIds.add(id)
    if (orderedRaw.length >= deliveryCap) break
  }
  // fuse：A0 首位 + A1 前 4 占首屏后，其余 A0 候选按 A0 序顺延回填至 20（不硬截尾池到 5）
  if (fused.mode === 'fuse' && orderedRaw.length < deliveryCap) {
    for (const id of a0Ids) {
      if (orderedRaw.length >= deliveryCap) break
      if (!id || usedIds.has(id)) continue
      const match = byId.get(id)
      if (!match) continue
      orderedRaw.push(match)
      usedIds.add(id)
    }
  }
  // 类型代选：融合重排后仍挡摘录占首（与 A0 交付门同口径）
  const typeAnchor = input.a0Result.parsed?.typeAnchor
  const orderedMatches =
    typeAnchor && shouldApplyTypeHardGate(typeAnchor, input.a0Result.clue, input.a0Result.parsed)
      ? preferNonExcerptTypeSelectionHead(orderedRaw, typeAnchor)
      : orderedRaw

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

  // no_match 不复活：A0 诚实空则保持空，禁止融合补位抬成 need_a_clue/top_pick
  if (input.a0Result.outcome === 'no_match') {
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

  // 保留 A0 的 outcome 门（top_pick vs need_a_clue）
  let outcome = input.a0Result.outcome
  if (fused.mode === 'abstain_keep_top1') {
    outcome = input.a0Result.outcome === 'need_a_clue' ? 'need_a_clue' : 'top_pick'
  }

  /**
   * need_a_clue：UI 只渲染 alsoPossible → top1 必须进 alsoPossible，topPick=null。
   * top_pick：topPick=头，alsoPossible=余量（abstain_keep_top1 时余量为空）。
   */
  let topPick: RecallMatch | null
  let alsoPossible: RecallMatch[]
  if (outcome === 'need_a_clue') {
    topPick = null
    alsoPossible = fused.mode === 'abstain_keep_top1' ? orderedMatches.slice(0, 1) : orderedMatches
  } else {
    topPick = orderedMatches[0] ?? null
    alsoPossible = fused.mode === 'abstain_keep_top1' ? [] : orderedMatches.slice(1)
  }

  const { emptyKind: _a0EmptyKind, ...a0Rest } = input.a0Result
  // no_match 已在上方早退；此处 outcome 仅 top_pick / need_a_clue
  return {
    ...a0Rest,
    outcome,
    topPick,
    alsoPossible,
    totalRankedCount: (topPick ? 1 : 0) + alsoPossible.length,
    saneFusion
  }
}

/** 仅标记 pending / fallback，不改邻域序。 */
export function attachSaneFusionMeta(result: RecallResult, meta: SaneFusionMeta): RecallResult {
  return { ...result, saneFusion: meta }
}
