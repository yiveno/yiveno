/**
 * 容量 Recall 离线跑腿：复用生产 Hybrid 纯函数路径（与 user-sim-stage-removal FULL 同构）。
 * 不调 hosted LLM / 付费 embed；queryVector 由 fake 1024 维预计算。
 *
 * 索引：阶梯级预构建一次（embeddedCandidates / itemsById），禁止每线索重建。
 * Outcome pairs：harness 跳过 chrome.storage（空 pairs 等价），避免每线索抛 chrome is not defined。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import { RECALL_FALLBACK_SCAN_LIMIT } from '@/application/recall/backends/recall-scan-limit'
import {
  RECALL_COLLAPSE_BACKFILL_EXTRA,
  RECALL_RESULT_POOL_LIMIT,
  buildRecallResult,
  filterKeywordMatchesBeforeCollapse
} from '@/core/recall/build-recall-result'
import { collapseRecallMatches } from '@/core/recall/collapse-recall-duplicates'
import {
  extractDocumentIndexTokens,
  pickPostingLookupTokens,
  selectPostingCandidateIds
} from '@/core/recall/extract-document-index-tokens'
import { KEYWORD_INDEX_CANDIDATE_ID_CAP } from '@/infrastructure/indexeddb/constants'
import {
  corroborationTermsFromParsed,
  filterMatchesByContentTermCorroboration,
  parsedClueForTimeSoftReopen,
  retrievalContentTerms,
  shouldAttemptTimeSoftReopen,
  softPenalizeMatchesByContentTermCorroboration
} from '@/core/recall/content-term-corroboration'
import { filterMatchesByExcludeContentTerms } from '@/core/recall/exclude-content-terms'
import {
  HYBRID_KEYWORD_POOL,
  HYBRID_MIN_COSINE_SIMILARITY,
  HYBRID_SEMANTIC_NEIGHBOR_LIMIT,
  HYBRID_SEMANTIC_NEIGHBOR_LIMIT_EXPANDED,
  liftSemanticTopInHybridFusion,
  preferKeywordLeaderInHybridFusion,
  rankIdsByCosineToQuery,
  scoreFromCosineSimilarity,
  sortIdsByRrf
} from '@/core/recall/hybrid-fusion'
import { isGenericOnlyHitAgainstSpecificClue } from '@/core/recall/keyword-filter'
import {
  applyParsedClueScoreBoosts,
  filterMatchesByParsedTimeRange
} from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
import { buildCaptureEchoVaultQuery, resolveCaptureEcho } from '@/core/recall/resolve-capture-echo'

import { CAPACITY_NOW_MS } from './constants'
import type { CapacityEchoCase, CapacityRecallClue } from './clue-generate'
import { capacityQueryEmbedding } from './embeddings'
import { capacityLog, capacityStageEnd, capacityStageStart } from './progress'

export type CapacityLatencyParts = {
  /** 共享内存索引指针；非真实 IndexedDB（≈0） */
  idbReadMs: number
  /** 条目已在内存；非每线索反序列化全库（≈0） */
  deserMs: number
  /** 词面全库打分 + 折叠到 HYBRID_KEYWORD_POOL（产品路径） */
  keywordMs: number
  /** 全库余弦近邻（产品路径 · 主耗时源嫌疑） */
  cosineMs: number
  /** RRF / 佐证 / 折叠 / buildRecallResult */
  fusionMs: number
  totalMs: number
}

export type CapacityRecallCaseOut = {
  clueId: string
  stratum: CapacityRecallClue['stratum']
  rankedIds: string[]
  inPool: boolean
  abstain: boolean
  /** 候选来源：倒排预过滤 / 全表扫兜底（对齐 listForKeywordRecall） */
  candidateSource: 'inverted' | 'scan'
  candidateCount: number
  latency: CapacityLatencyParts
  error: string | null
}

export type CapacityEchoCaseOut = {
  caseId: string
  kind: CapacityEchoCase['kind']
  echoId: string | null
  top1Hit: boolean
  falseDisturb: boolean
  latencyMs: number
}

/** 阶梯级只建一次的检索索引（含内存倒排，对齐生产 posting）。 */
export type CapacityLadderIndex = {
  items: readonly MemoryItem[]
  itemsById: ReadonlyMap<string, MemoryItem>
  embeddedById: ReadonlyMap<string, number[]>
  /** token → itemId[] */
  postings: ReadonlyMap<string, readonly string[]>
}

function nowMs(): number {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()
}

/** 构建阶梯索引（语料生成后调用一次；含倒排）。 */
export function buildCapacityLadderIndex(items: readonly MemoryItem[]): CapacityLadderIndex {
  const started = capacityStageStart('索引构建')
  const itemsById = new Map(items.map(item => [item.id, item]))
  const embeddedById = new Map<string, number[]>()
  const postings = new Map<string, string[]>()
  for (const item of items) {
    const embedding = item.clues.embedding
    if (Array.isArray(embedding) && embedding.length > 0) {
      embeddedById.set(item.id, embedding)
    }
    for (const token of extractDocumentIndexTokens(item)) {
      const list = postings.get(token)
      if (list) list.push(item.id)
      else postings.set(token, [item.id])
    }
  }
  capacityStageEnd('索引构建', started, {
    itemCount: items.length,
    embeddedCount: embeddedById.size,
    postingTokens: postings.size
  })
  return { items, itemsById, embeddedById, postings }
}

/**
 * 对齐 listForKeywordRecall：倒排 lookup → cap；无命中则全表扫兜底（受 FALLBACK 上限）。
 */
function resolveScanItems(
  index: CapacityLadderIndex,
  filterClue: string
): { items: MemoryItem[]; source: 'inverted' | 'scan' } {
  const tokens = pickPostingLookupTokens(filterClue)
  const lists = tokens.map(token => index.postings.get(token) ?? []).filter(list => list.length > 0)
  const ids = selectPostingCandidateIds(lists, KEYWORD_INDEX_CANDIDATE_ID_CAP)
  if (ids.length > 0) {
    const items = ids.flatMap(id => {
      const item = index.itemsById.get(id)
      return item ? [item] : []
    })
    if (items.length > 0) {
      return { items, source: 'inverted' }
    }
  }
  // 倒排无命中：全表扫兜底（与生产 listByOwner + RECALL_FALLBACK_SCAN_LIMIT 同口径）
  return {
    items: index.items.slice(0, RECALL_FALLBACK_SCAN_LIMIT) as MemoryItem[],
    source: 'scan'
  }
}

function fuseScoredPoolsLocal(input: {
  keywordMatches: RecallMatch[]
  semanticMatches: RecallMatch[]
  parsed: ParsedRecallClue
}): RecallMatch[] {
  const keywordTimed = filterMatchesByParsedTimeRange(input.keywordMatches, input.parsed)
  const semanticTimed = filterMatchesByParsedTimeRange(input.semanticMatches, input.parsed)
  if (semanticTimed.length === 0 && keywordTimed.length === 0) return []

  const byId = new Map(keywordTimed.map(match => [match.item.id, match]))
  for (const match of semanticTimed) {
    const existing = byId.get(match.item.id)
    if (!existing) {
      byId.set(match.item.id, match)
      continue
    }
    byId.set(match.item.id, {
      ...existing,
      score: Math.max(existing.score, match.score),
      matchedFields: existing.matchedFields.includes('embedding')
        ? existing.matchedFields
        : [...existing.matchedFields, 'embedding']
    })
  }

  const keywordOrder = keywordTimed.map(match => match.item.id)
  const semanticOrder = semanticTimed.map(match => match.item.id)
  const lists = [keywordOrder, semanticOrder].filter(list => list.length > 0)
  if (lists.length === 0) return []
  const fusedIds = sortIdsByRrf(lists)
  const fusedMatches: RecallMatch[] = []
  fusedIds.forEach((id, index) => {
    const base = byId.get(id)
    if (!base) return
    const rrfBoost = Math.max(0, 40 - index)
    fusedMatches.push({
      ...base,
      score: base.score + rrfBoost,
      matchedFields: base.matchedFields.includes('hybridRrf')
        ? base.matchedFields
        : [...base.matchedFields, 'hybridRrf']
    })
  })

  const keywordScoreOrder = [...keywordTimed].sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score
    return right.item.updatedAt.localeCompare(left.item.updatedAt)
  })
  const semanticScoreOrder = [...semanticTimed].sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score
    return right.item.updatedAt.localeCompare(left.item.updatedAt)
  })

  const guarded = preferKeywordLeaderInHybridFusion(
    fusedMatches.map(match => ({ id: match.item.id, score: match.score, match })),
    keywordScoreOrder.map(match => ({ id: match.item.id, score: match.score, match }))
  ).map(entry => {
    const base = entry.match
    if (base.score === entry.score) return base
    return { ...base, score: entry.score }
  })

  const reservedHeadId = guarded[0]?.item.id
  const lifted = liftSemanticTopInHybridFusion(
    guarded.map(match => ({ id: match.item.id, score: match.score, match })),
    semanticScoreOrder.map(match => ({ id: match.item.id, score: match.score, match })),
    reservedHeadId ? { reservedHeadId } : {}
  ).map(entry => entry.match)

  return lifted.map(m => applyParsedClueScoreBoosts(m, input.parsed))
}

function poolIdsFromResult(result: RecallResult | null): string[] {
  if (!result) return []
  const ids: string[] = []
  if (result.topPick) ids.push(result.topPick.item.id)
  for (const m of result.alsoPossible) ids.push(m.item.id)
  return ids
}

function emptyLatency(totalMs: number): CapacityLatencyParts {
  return {
    idbReadMs: 0,
    deserMs: 0,
    keywordMs: 0,
    cosineMs: 0,
    fusionMs: 0,
    totalMs
  }
}

/** 跑单条 Recall（须传入阶梯级预构建 index）。 */
export function runCapacityRecallCase(input: {
  clue: CapacityRecallClue
  index: CapacityLadderIndex
}): CapacityRecallCaseOut {
  const t0 = nowMs()
  try {
    // 共享索引：无每线索 IDB / 全库 deser
    const idbReadMs = 0
    const deserMs = 0

    const parsed = parseRecallClue(input.clue.clue, { nowMs: CAPACITY_NOW_MS })
    const contentTerms = [...(parsed.contentTerms ?? [])]
    const filterClue = contentTerms.join(' ').trim() || parsed.raw
    const retrievalTerms = retrievalContentTerms(parsed)
    const deliveryCorroboration = corroborationTermsFromParsed(parsed)
    const bridgeOpts =
      deliveryCorroboration.bridgeTerms.length > 0
        ? { bridgeTerms: deliveryCorroboration.bridgeTerms }
        : undefined
    const queryVector = capacityQueryEmbedding(input.clue.embeddingAnchor)

    // 对齐生产：倒排候选 cap 后再精排 / 余弦（禁止每线索全库 keyword 打分）
    const resolved = resolveScanItems(input.index, filterClue)
    const scanItems = resolved.items
    const scanById = new Map(scanItems.map(item => [item.id, item]))
    const embeddedCandidates = scanItems.flatMap(item => {
      const embedding = input.index.embeddedById.get(item.id)
      if (!embedding) return []
      return [{ id: item.id, embedding }]
    })

    const keywordStart = nowMs()
    const keywordScored = collapseRecallMatches(
      filterKeywordMatchesBeforeCollapse(scanItems, filterClue, {})
        .map(match => applyParsedClueScoreBoosts(match, parsed))
        .filter(match => !isGenericOnlyHitAgainstSpecificClue(filterClue, match.item)),
      { limit: HYBRID_KEYWORD_POOL, noteMatchTerms: retrievalTerms }
    )
    const keywordMs = nowMs() - keywordStart

    const cosineStart = nowMs()
    const semanticLimit =
      keywordScored.length === 0
        ? HYBRID_SEMANTIC_NEIGHBOR_LIMIT_EXPANDED
        : HYBRID_SEMANTIC_NEIGHBOR_LIMIT
    const semanticNeighbors = rankIdsByCosineToQuery(queryVector, embeddedCandidates, {
      limit: semanticLimit,
      minSimilarity: HYBRID_MIN_COSINE_SIMILARITY
    })
    const cosineMs = nowMs() - cosineStart

    const fusionStart = nowMs()
    const semanticScored = semanticNeighbors.flatMap(neighbor => {
      const item = scanById.get(neighbor.id)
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

    const candidateUnion = new Set([
      ...keywordScored.map(m => m.item.id),
      ...semanticScored.map(m => m.item.id)
    ])

    if (keywordScored.length === 0 && semanticScored.length === 0) {
      return {
        clueId: input.clue.id,
        stratum: input.clue.stratum,
        rankedIds: [],
        inPool: false,
        abstain: true,
        candidateSource: resolved.source,
        candidateCount: scanItems.length,
        latency: {
          idbReadMs,
          deserMs,
          keywordMs,
          cosineMs,
          fusionMs: nowMs() - fusionStart,
          totalMs: nowMs() - t0
        },
        error: null
      }
    }

    const fuseWithParsed = (p: ParsedRecallClue): RecallMatch[] =>
      fuseScoredPoolsLocal({
        keywordMatches: keywordScored,
        semanticMatches: semanticScored,
        parsed: p
      })

    let fused = fuseWithParsed(parsed)
    let softRanked = softPenalizeMatchesByContentTermCorroboration(
      fused,
      deliveryCorroboration.contentTerms,
      undefined,
      bridgeOpts
    )
    softRanked = filterMatchesByExcludeContentTerms(softRanked, parsed.excludeContentTerms)

    const hardCount = filterMatchesByExcludeContentTerms(
      filterMatchesByContentTermCorroboration(
        fused,
        deliveryCorroboration.contentTerms,
        undefined,
        bridgeOpts
      ),
      parsed.excludeContentTerms
    ).length
    let effectiveParsed = parsed
    if (shouldAttemptTimeSoftReopen(parsed, hardCount)) {
      effectiveParsed = parsedClueForTimeSoftReopen(parsed)
      fused = fuseWithParsed(effectiveParsed)
      softRanked = softPenalizeMatchesByContentTermCorroboration(
        fused,
        deliveryCorroboration.contentTerms,
        undefined,
        bridgeOpts
      )
      softRanked = filterMatchesByExcludeContentTerms(
        softRanked,
        effectiveParsed.excludeContentTerms
      )
    }

    let result: RecallResult | null = null
    if (softRanked.length > 0) {
      // 跳过 applyStoredOutcomePairsToMatches（需 chrome.storage；空 pairs 时恒等）
      let afterPairs = softPenalizeMatchesByContentTermCorroboration(
        softRanked,
        deliveryCorroboration.contentTerms,
        undefined,
        bridgeOpts
      )
      afterPairs = filterMatchesByExcludeContentTerms(
        afterPairs,
        effectiveParsed.excludeContentTerms
      )
      const collapsed = collapseRecallMatches(afterPairs, {
        limit: RECALL_RESULT_POOL_LIMIT + RECALL_COLLAPSE_BACKFILL_EXTRA,
        noteMatchTerms: retrievalTerms
      })
      result = buildRecallResult(input.clue.clue, collapsed, {
        contentTerms: deliveryCorroboration.contentTerms,
        ...(deliveryCorroboration.bridgeTerms.length > 0
          ? { bridgeTerms: deliveryCorroboration.bridgeTerms }
          : {})
      })
      if (result.outcome === 'no_match') result = null
    }

    const fusionMs = nowMs() - fusionStart
    const rankedIds = poolIdsFromResult(result)
    const gold = input.clue.targetId
    const inPool = gold != null && (rankedIds.includes(gold) || candidateUnion.has(gold))

    return {
      clueId: input.clue.id,
      stratum: input.clue.stratum,
      rankedIds,
      inPool: gold == null ? false : inPool,
      abstain: rankedIds.length === 0,
      candidateSource: resolved.source,
      candidateCount: scanItems.length,
      latency: {
        idbReadMs,
        deserMs,
        keywordMs,
        cosineMs,
        fusionMs,
        totalMs: nowMs() - t0
      },
      error: null
    }
  } catch (error) {
    return {
      clueId: input.clue.id,
      stratum: input.clue.stratum,
      rankedIds: [],
      inPool: false,
      abstain: true,
      candidateSource: 'scan',
      candidateCount: 0,
      latency: emptyLatency(nowMs() - t0),
      error: error instanceof Error ? error.message : String(error)
    }
  }
}

/** 批量跑 Recall，每 50 条打进度。 */
export function runCapacityRecallBatch(input: {
  clues: readonly CapacityRecallClue[]
  index: CapacityLadderIndex
  label: string
}): CapacityRecallCaseOut[] {
  const started = capacityStageStart(input.label)
  const out: CapacityRecallCaseOut[] = []
  const total = input.clues.length
  for (let i = 0; i < total; i += 1) {
    out.push(runCapacityRecallCase({ clue: input.clues[i]!, index: input.index }))
    const n = i + 1
    if (n % 50 === 0 || n === total) {
      const elapsed = Date.now() - started
      const avg = n > 0 ? elapsed / n : 0
      capacityLog(`进度 · ${input.label}`, {
        done: n,
        total,
        elapsedMs: elapsed,
        avgMsPerClue: Math.round(avg * 10) / 10
      })
    }
  }
  capacityStageEnd(input.label, started, { clueCount: total })
  return out
}

/** P0 回响批量。 */
export function runCapacityEchoBatch(input: {
  cases: readonly CapacityEchoCase[]
  items: readonly MemoryItem[]
  label: string
}): CapacityEchoCaseOut[] {
  const started = capacityStageStart(input.label)
  const out: CapacityEchoCaseOut[] = []
  const total = input.cases.length
  for (let i = 0; i < total; i += 1) {
    out.push(runCapacityEchoCase({ echoCase: input.cases[i]!, items: input.items }))
    const n = i + 1
    if (n % 50 === 0 || n === total) {
      capacityLog(`进度 · ${input.label}`, {
        done: n,
        total,
        elapsedMs: Date.now() - started
      })
    }
  }
  capacityStageEnd(input.label, started, { caseCount: total })
  return out
}

export function runCapacityEchoCase(input: {
  echoCase: CapacityEchoCase
  items: readonly MemoryItem[]
  nowMs?: number
}): CapacityEchoCaseOut {
  const started = nowMs()
  const now = input.nowMs ?? CAPACITY_NOW_MS
  const query = buildCaptureEchoVaultQuery(input.echoCase.selectedText, { nowMs: now })
  if (!query) {
    return {
      caseId: input.echoCase.id,
      kind: input.echoCase.kind,
      echoId: null,
      top1Hit: input.echoCase.kind === 'novel',
      falseDisturb: false,
      latencyMs: nowMs() - started
    }
  }

  const hit = resolveCaptureEcho({
    selectedText: input.echoCase.selectedText,
    candidates: input.items,
    nowMs: now
  })
  const echoId = hit?.item.id ?? null
  const top1Hit =
    input.echoCase.kind === 'anchored' ? echoId === input.echoCase.expectedEchoId : echoId == null
  const falseDisturb = input.echoCase.kind === 'novel' && echoId != null

  return {
    caseId: input.echoCase.id,
    kind: input.echoCase.kind,
    echoId,
    top1Hit,
    falseDisturb,
    latencyMs: nowMs() - started
  }
}
