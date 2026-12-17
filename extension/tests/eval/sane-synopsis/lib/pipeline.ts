/**
 * SANE synopsis 探针：FULL 走生产 fuseHybridMatches（与 runStage2Case 同路径）；
 * 双池并集 / S5 / 领先者检测另算。eval-only。
 */

import { fuseHybridMatches } from '@/application/recall/backends/hybrid-recall-backend'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  RECALL_COLLAPSE_BACKFILL_EXTRA,
  RECALL_RESULT_POOL_LIMIT,
  filterKeywordMatchesBeforeCollapse
} from '@/core/recall/build-recall-result'
import {
  collapseRecallMatches,
  getRecallDuplicateKey,
  serializeRecallDuplicateKey
} from '@/core/recall/collapse-recall-duplicates'
import { retrievalContentTerms } from '@/core/recall/content-term-corroboration'
import {
  HYBRID_KEYWORD_LEADER_MARGIN,
  HYBRID_KEYWORD_LEADER_MIN_SCORE,
  HYBRID_KEYWORD_POOL,
  HYBRID_SEMANTIC_NEIGHBOR_LIMIT,
  HYBRID_SEMANTIC_NEIGHBOR_LIMIT_EXPANDED,
  cosineSimilarity,
  rankIdsByCosineToQuery,
  scoreFromCosineSimilarity,
  sortIdsByRrf
} from '@/core/recall/hybrid-fusion'
import { isGenericOnlyHitAgainstSpecificClue } from '@/core/recall/keyword-filter'
import { applyParsedClueScoreBoosts } from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
import { HYBRID_FAKE_EMBEDDING_DIM, makeFakeEmbedding } from '../../hybrid-fake-embedding'
import type { Stage2Task } from '../../clue-chain/stage2/types'
import { rankOfGold } from '../../metrics'

export const END_ISO = '2026-11-28'
export const NOW_MS = Date.parse(`${END_ISO}T12:00:00Z`)
export const SEED = 42
export const COLLAPSE74_LIMIT = RECALL_RESULT_POOL_LIMIT + RECALL_COLLAPSE_BACKFILL_EXTRA
export const EXPECTED_CASES = 1040

export function dupKeyOf(item: MemoryItem): string {
  return serializeRecallDuplicateKey(getRecallDuplicateKey(item))
}

export function rankedIdsFromResult(result: RecallResult | null): string[] {
  if (!result) return []
  const ids: string[] = []
  if (result.topPick) ids.push(result.topPick.item.id)
  for (const match of result.alsoPossible) ids.push(match.item.id)
  return ids
}

export function computeAdjustedRank(
  rankedIds: readonly string[],
  targetId: string,
  itemsById: Map<string, MemoryItem>
): number | null {
  const target = itemsById.get(targetId)
  if (!target) return rankOfGold(rankedIds, targetId)
  const targetKey = dupKeyOf(target)
  for (let i = 0; i < rankedIds.length; i += 1) {
    const id = rankedIds[i]!
    if (id === targetId) return i + 1
    const item = itemsById.get(id)
    if (item && dupKeyOf(item) === targetKey) return i + 1
  }
  return null
}

export type SharedPools = {
  parsed: ParsedRecallClue
  filterClue: string
  corroborationTerms: string[]
  queryVector: number[]
  keywordScored: RecallMatch[]
  semanticScored: RecallMatch[]
  keywordScoreById: Map<string, number>
  cosineById: Map<string, number>
  rrfOrder: string[]
  itemsById: Map<string, MemoryItem>
}

/** 与 fuseHybridMatches 同口径的双池（供冻结并集 / S5）。 */
export function buildSharedPools(input: {
  clue: string
  items: MemoryItem[]
  task: Stage2Task
}): SharedPools {
  const parsed = parseRecallClue(input.clue, { nowMs: NOW_MS })
  const contentTerms = [...(parsed.contentTerms ?? [])]
  const filterClue = contentTerms.join(' ').trim() || parsed.raw
  const corroborationTerms = retrievalContentTerms(parsed)
  const queryVector = makeFakeEmbedding(input.task.embeddingAnchor, HYBRID_FAKE_EMBEDDING_DIM)
  const itemsById = new Map(input.items.map(item => [item.id, item]))

  const keywordScored = collapseRecallMatches(
    filterKeywordMatchesBeforeCollapse(input.items, filterClue, {})
      .map(match => applyParsedClueScoreBoosts(match, parsed))
      .filter(match => !isGenericOnlyHitAgainstSpecificClue(filterClue, match.item)),
    { limit: HYBRID_KEYWORD_POOL, noteMatchTerms: corroborationTerms }
  )

  const keywordScoreById = new Map(keywordScored.map(m => [m.item.id, m.score]))

  const embeddedCandidates = input.items.flatMap(item => {
    const embedding = item.clues.embedding
    if (!Array.isArray(embedding) || embedding.length === 0) return []
    return [{ id: item.id, embedding }]
  })

  const cosineById = new Map<string, number>()
  for (const c of embeddedCandidates) {
    cosineById.set(c.id, cosineSimilarity(queryVector, c.embedding))
  }

  const semanticLimit =
    keywordScored.length === 0
      ? HYBRID_SEMANTIC_NEIGHBOR_LIMIT_EXPANDED
      : HYBRID_SEMANTIC_NEIGHBOR_LIMIT

  // 与 fuseHybridMatches 一致：只传 limit，minSimilarity 走默认 HYBRID_MIN_COSINE_SIMILARITY
  const semanticScored = rankIdsByCosineToQuery(queryVector, embeddedCandidates, {
    limit: semanticLimit
  }).flatMap(neighbor => {
    const item = itemsById.get(neighbor.id)
    if (!item) return []
    return [
      applyParsedClueScoreBoosts(
        {
          item,
          score: scoreFromCosineSimilarity(neighbor.similarity),
          matchedFields: ['embedding']
        },
        parsed
      )
    ]
  })

  const keywordOrder = keywordScored.map(m => m.item.id)
  const semanticOrder = semanticScored.map(m => m.item.id)
  const lists = [keywordOrder, semanticOrder].filter(l => l.length > 0)
  const rrfOrder = lists.length > 0 ? sortIdsByRrf(lists) : []

  return {
    parsed,
    filterClue,
    corroborationTerms,
    queryVector,
    keywordScored,
    semanticScored,
    keywordScoreById,
    cosineById,
    rrfOrder,
    itemsById
  }
}

export type FullPipeOut = {
  rankedIds: string[]
  result: RecallResult | null
}

/** FULL：直接走生产 fuseHybridMatches（与 runStage2Case 同路径）。 */
export async function runFullViaFuseHybrid(input: {
  clue: string
  items: MemoryItem[]
  filterClue: string
  parsed: ParsedRecallClue
  embeddingAnchor: string
  queryVector: number[]
}): Promise<FullPipeOut> {
  const fused = await fuseHybridMatches({
    displayClue: input.clue,
    pairClue: input.clue,
    items: input.items,
    filterClue: input.filterClue,
    parsed: input.parsed,
    clueEmbeddingText: input.embeddingAnchor,
    queryVector: input.queryVector,
    trace: () => {}
  })
  const result = fused?.result ?? null
  return { rankedIds: rankedIdsFromResult(result), result }
}

/** S5：仅关键词池原生分排序（零 embedding），折叠后截邻域池。 */
export function runFtsOnlyRankedIds(keywordMatches: RecallMatch[]): string[] {
  const sorted = [...keywordMatches].sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score
    return right.item.updatedAt.localeCompare(left.item.updatedAt)
  })
  const collapsed = collapseRecallMatches(sorted, {
    limit: COLLAPSE74_LIMIT
  })
  return collapsed.slice(0, RECALL_RESULT_POOL_LIMIT).map(m => m.item.id)
}

/** 关键词领先者是否触发保护（A2 护栏用）。 */
export function detectKeywordLeader(keywordMatches: RecallMatch[]): {
  leaderId: string | null
  leaderScore: number
  margin: number
  protected: boolean
} {
  if (keywordMatches.length === 0) {
    return { leaderId: null, leaderScore: 0, margin: 0, protected: false }
  }
  const ordered = [...keywordMatches].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    return b.item.updatedAt.localeCompare(a.item.updatedAt)
  })
  const leader = ordered[0]!
  const runner = ordered[1]
  const margin = runner ? leader.score - runner.score : leader.score
  const protectedFlag =
    leader.score >= HYBRID_KEYWORD_LEADER_MIN_SCORE && margin >= HYBRID_KEYWORD_LEADER_MARGIN
  return {
    leaderId: leader.item.id,
    leaderScore: leader.score,
    margin,
    protected: protectedFlag
  }
}
