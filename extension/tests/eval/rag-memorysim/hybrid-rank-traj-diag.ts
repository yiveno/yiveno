/**
 * AG-OPT-03 Batch 3C：已入池已佐证金标的 Hybrid 排名轨迹诊断（开发集 · 规则 parse · 缓存向量）。
 * 阶段：keyword → semantic → RRF → soft1 → pairs → soft2 → collapse → final(硬佐证)。
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { buildEmbeddingTextFromMemoryItem } from '@/core/memory/build-embedding-text'
import type { MemoryItem } from '@/core/memory/memory-item'
import { buildClueEmbeddingText } from '@/core/recall/build-clue-embedding-text'
import {
  buildRecallResult,
  filterKeywordMatchesBeforeCollapse,
  RECALL_COLLAPSE_BACKFILL_EXTRA,
  RECALL_RESULT_POOL_LIMIT
} from '@/core/recall/build-recall-result'
import { collapseRecallMatches } from '@/core/recall/collapse-recall-duplicates'
import {
  filterMatchesByContentTermCorroboration,
  itemCorroboratesContentTerms,
  retrievalContentTerms,
  softPenalizeMatchesByContentTermCorroboration
} from '@/core/recall/content-term-corroboration'
import { filterMatchesByExcludeContentTerms } from '@/core/recall/exclude-content-terms'
import {
  HYBRID_KEYWORD_POOL,
  HYBRID_SEMANTIC_NEIGHBOR_LIMIT,
  HYBRID_SEMANTIC_NEIGHBOR_LIMIT_EXPANDED,
  rankIdsByCosineToQuery,
  scoreFromCosineSimilarity
} from '@/core/recall/hybrid-fusion'
import { isGenericOnlyHitAgainstSpecificClue } from '@/core/recall/keyword-filter'
import {
  applyParsedClueScoreBoosts,
  buildFilterClueFromParsed
} from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import type { RecallMatch } from '@/core/recall/recall-result'
import { fuseKeywordAndSemanticPools } from '@/application/recall/backends/hybrid-recall-backend'

import { loadLocalEnvFiles, resolveAccessToken, resolveApiBase } from './auth-env'
import { RAG_MS_FROZEN_DIR, RAG_MS_NOW_MS, RAG_MS_RUNS_DIR } from './constants'
import { createEmbedClient } from './embed-client'
import type { FrozenClue } from './types'

export type DropoutMechanism =
  | 'uncorroborated_displacement' // 被无佐证候选挤占（软排未重排 / collapse 前占位）
  | 'rrf_weight_imbalance' // RRF 权失衡
  | 'double_soft_penalty' // 双扣副作用
  | 'collapse_truncation' // collapse 截断
  | 'clue_embedding_distortion' // clue embedding 失真
  | 'still_in_top5' // 对照：已入池已佐证且 final≤5
  | 'not_in_scope' // 未入池或未佐证等非本批母集

export type HybridRankTrajRow = {
  clueId: string
  personaId: string
  stratum: FrozenClue['stratum']
  sourceQueryType: FrozenClue['sourceQueryType']
  goldId: string
  inKeywordPool: boolean
  inSemanticPool: boolean
  inPool: boolean
  goldCorroborates: boolean
  keywordRank: number | null
  semanticRank: number | null
  semanticRankUntruncated: number | null
  rrfRank: number | null
  soft1PositionRank: number | null
  soft1ScoreRank: number | null
  pairsRank: number | null
  soft2PositionRank: number | null
  soft2ScoreRank: number | null
  collapseRank: number | null
  finalRank: number | null
  /** soft1 时金标之上的无佐证条数 */
  uncorrAboveSoft1: number
  /** 若按 soft1 score 重排再硬滤，金标名次 */
  finalIfResortAfterSoft1: number | null
  /** 用 raw clue 作 embedding 时的 semantic rank（未截断） */
  semanticRankRawClue: number | null
  mechanism: DropoutMechanism
}

export type HybridRankTrajSummary = {
  kind: 'ag-opt-03-batch-3c-hybrid-rank-traj'
  understandMode: 'rules_parse_only'
  hostedLlmCalls: 0
  queryEmbed: 'cache_prefer_buildClueEmbeddingText'
  positiveInPoolCorroborated: number
  falseMemoryInPoolCorroborated: number
  dropoutFromTop5: number
  mechanismCounts: Record<DropoutMechanism, number>
  dropoutMechanismSum: number
  rowsPath: string
  summaryPath: string
}

function rankOf(matches: readonly { item: { id: string } }[], goldId: string): number | null {
  const idx = matches.findIndex(m => m.item.id === goldId)
  return idx >= 0 ? idx + 1 : null
}

function scoreRankOf(matches: readonly RecallMatch[], goldId: string): number | null {
  const sorted = [...matches].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    return b.item.updatedAt.localeCompare(a.item.updatedAt)
  })
  return rankOf(sorted, goldId)
}

function loadDevClues(): FrozenClue[] {
  return JSON.parse(
    readFileSync(resolve(RAG_MS_FROZEN_DIR, 'clues-dev.json'), 'utf8')
  ) as FrozenClue[]
}

function loadCorpus(personaId: string): MemoryItem[] {
  return JSON.parse(
    readFileSync(resolve(RAG_MS_FROZEN_DIR, `corpus-${personaId}.json`), 'utf8')
  ) as MemoryItem[]
}

async function withEmbeddings(
  items: MemoryItem[],
  embedTexts: (texts: readonly string[]) => Promise<number[][]>
): Promise<MemoryItem[]> {
  const texts = items.map(buildEmbeddingTextFromMemoryItem)
  const vectors = await embedTexts(texts)
  return items.map((item, i) => ({
    ...item,
    clues: {
      ...item.clues,
      embedding: vectors[i]!,
      embeddingModel: '@cf/baai/bge-m3',
      embeddingDim: vectors[i]!.length
    }
  }))
}

function classifyMechanism(row: Omit<HybridRankTrajRow, 'mechanism'>): DropoutMechanism {
  if (!row.inPool || !row.goldCorroborates) return 'not_in_scope'
  if (row.finalRank != null && row.finalRank <= 5) return 'still_in_top5'

  // collapse：pairs/soft2 尚在，collapse 后消失或从 ≤5 掉出
  if (
    row.soft2PositionRank != null &&
    (row.collapseRank == null ||
      (row.soft2ScoreRank != null &&
        row.soft2ScoreRank <= 5 &&
        row.collapseRank > 5 &&
        row.finalRank != null &&
        row.finalRank > 5))
  ) {
    if (row.collapseRank == null && row.soft2PositionRank != null) {
      return 'collapse_truncation'
    }
  }
  if (row.soft2PositionRank != null && row.collapseRank == null) {
    return 'collapse_truncation'
  }

  // 双扣：第一次 soft（score 序）≤5，第二次 soft（score 序）>5
  if (
    row.soft1ScoreRank != null &&
    row.soft1ScoreRank <= 5 &&
    row.soft2ScoreRank != null &&
    row.soft2ScoreRank > 5
  ) {
    return 'double_soft_penalty'
  }

  // clue embedding 失真：剥词后 semantic 显著变差，且 raw 近邻更好本可救
  if (
    row.semanticRankRawClue != null &&
    row.semanticRankRawClue <= 24 &&
    (row.semanticRankUntruncated == null ||
      row.semanticRankUntruncated > row.semanticRankRawClue + 10) &&
    (row.semanticRank == null || row.semanticRank > 5) &&
    (row.keywordRank == null || row.keywordRank > 5)
  ) {
    return 'clue_embedding_distortion'
  }

  // 被无佐证挤占：soft1 位置序 >5，但按 score 重排再硬滤后 ≤5；或 soft1 之上有无佐证且重排可救
  if (
    row.finalIfResortAfterSoft1 != null &&
    row.finalIfResortAfterSoft1 <= 5 &&
    (row.finalRank == null || row.finalRank > 5) &&
    row.uncorrAboveSoft1 > 0
  ) {
    return 'uncorroborated_displacement'
  }
  if (
    row.soft1PositionRank != null &&
    row.soft1PositionRank > 5 &&
    row.soft1ScoreRank != null &&
    row.soft1ScoreRank <= 5 &&
    row.uncorrAboveSoft1 > 0
  ) {
    return 'uncorroborated_displacement'
  }

  // RRF 权失衡：keyword 已 ≤5，RRF/final 掉出；或 keyword miss/弱而语义主导错误
  if (row.keywordRank != null && row.keywordRank <= 5 && (row.rrfRank == null || row.rrfRank > 5)) {
    return 'rrf_weight_imbalance'
  }

  // 默认：融合后排序损耗归 RRF 权
  return 'rrf_weight_imbalance'
}

function diagnoseOne(input: {
  clue: FrozenClue
  corpus: MemoryItem[]
  queryVector: number[]
  queryVectorRaw: number[]
}): HybridRankTrajRow {
  const { clue, corpus, queryVector, queryVectorRaw } = input
  const goldId = clue.targetId!
  const parsed = parseRecallClue(clue.clue, { nowMs: RAG_MS_NOW_MS })
  const filterClue = buildFilterClueFromParsed(parsed) || clue.clue
  const corroborationTerms = retrievalContentTerms(parsed)
  const gold = corpus.find(i => i.id === goldId)!
  const goldCorroborates = itemCorroboratesContentTerms(gold, corroborationTerms)

  const keywordScored = collapseRecallMatches(
    filterKeywordMatchesBeforeCollapse(corpus, filterClue, { nowMs: RAG_MS_NOW_MS })
      .map(match => applyParsedClueScoreBoosts(match, parsed))
      .filter(match => !isGenericOnlyHitAgainstSpecificClue(filterClue, match.item)),
    { limit: HYBRID_KEYWORD_POOL, noteMatchTerms: corroborationTerms }
  )

  const embeddedCandidates = corpus.flatMap(item => {
    const embedding = item.clues.embedding
    if (!Array.isArray(embedding) || embedding.length === 0) return []
    return [{ id: item.id, embedding }]
  })

  const semanticLimit =
    keywordScored.length === 0
      ? HYBRID_SEMANTIC_NEIGHBOR_LIMIT_EXPANDED
      : HYBRID_SEMANTIC_NEIGHBOR_LIMIT

  const allSemantic = rankIdsByCosineToQuery(queryVector, embeddedCandidates, {
    limit: embeddedCandidates.length
  })
  const allSemanticRaw = rankIdsByCosineToQuery(queryVectorRaw, embeddedCandidates, {
    limit: embeddedCandidates.length
  })
  const semanticNeighbors = allSemantic.slice(0, semanticLimit)
  const itemsById = new Map(corpus.map(item => [item.id, item]))
  const semanticScored: RecallMatch[] = semanticNeighbors.flatMap(neighbor => {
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

  const keywordRank = rankOf(keywordScored, goldId)
  const semanticRank = rankOf(semanticScored, goldId)
  const semanticRankUntruncated = (() => {
    const idx = allSemantic.findIndex(n => n.id === goldId)
    return idx >= 0 ? idx + 1 : null
  })()
  const semanticRankRawClue = (() => {
    const idx = allSemanticRaw.findIndex(n => n.id === goldId)
    return idx >= 0 ? idx + 1 : null
  })()

  const inKeywordPool = keywordRank != null
  const inSemanticPool = semanticRank != null
  const inPool = inKeywordPool || inSemanticPool

  const fused = fuseKeywordAndSemanticPools({
    keywordMatches: keywordScored,
    semanticMatches: semanticScored,
    parsed,
    pageContextMode: 'none'
  })
  const rrfRank = rankOf(fused, goldId)

  const soft1 = filterMatchesByExcludeContentTerms(
    softPenalizeMatchesByContentTermCorroboration(fused, corroborationTerms),
    parsed.excludeContentTerms
  )
  const soft1PositionRank = rankOf(soft1, goldId)
  const soft1ScoreRank = scoreRankOf(soft1, goldId)
  const uncorrAboveSoft1 =
    soft1PositionRank == null
      ? 0
      : soft1
          .slice(0, soft1PositionRank - 1)
          .filter(m => !itemCorroboratesContentTerms(m.item, corroborationTerms)).length

  // pairs：eval 无 outcome pairs → 恒等；仍走 soft2 以复刻双扣
  const withPairs = soft1
  const pairsRank = rankOf(withPairs, goldId)
  const soft2 = filterMatchesByExcludeContentTerms(
    softPenalizeMatchesByContentTermCorroboration(withPairs, corroborationTerms),
    parsed.excludeContentTerms
  )
  const soft2PositionRank = rankOf(soft2, goldId)
  const soft2ScoreRank = scoreRankOf(soft2, goldId)

  const collapsed = collapseRecallMatches(soft2, {
    limit: RECALL_RESULT_POOL_LIMIT + RECALL_COLLAPSE_BACKFILL_EXTRA,
    noteMatchTerms: corroborationTerms
  })
  const collapseRank = rankOf(collapsed, goldId)

  const result = buildRecallResult(clue.clue, collapsed, { contentTerms: corroborationTerms })
  const finalList = [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible]
  const finalRank = rankOf(finalList, goldId)

  // 若 soft1 后按 score 重排 → 硬佐证 → 金标名次（诊断「未重排挤占」）
  const resortedSoft1 = [...soft1].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    return b.item.updatedAt.localeCompare(a.item.updatedAt)
  })
  const hardAfterResort = filterMatchesByContentTermCorroboration(resortedSoft1, corroborationTerms)
  const finalIfResortAfterSoft1 = rankOf(hardAfterResort, goldId)

  const base = {
    clueId: clue.id,
    personaId: clue.personaId,
    stratum: clue.stratum,
    sourceQueryType: clue.sourceQueryType,
    goldId,
    inKeywordPool,
    inSemanticPool,
    inPool,
    goldCorroborates,
    keywordRank,
    semanticRank,
    semanticRankUntruncated,
    rrfRank,
    soft1PositionRank,
    soft1ScoreRank,
    pairsRank,
    soft2PositionRank,
    soft2ScoreRank,
    collapseRank,
    finalRank,
    uncorrAboveSoft1,
    finalIfResortAfterSoft1,
    semanticRankRawClue
  }
  return { ...base, mechanism: classifyMechanism(base) }
}

export async function runHybridRankTrajDiag(): Promise<HybridRankTrajSummary> {
  const scriptDir = dirname(fileURLToPath(import.meta.url))
  const extensionRoot = resolve(scriptDir, '../../..')
  const repoRoot = resolve(extensionRoot, '..')
  loadLocalEnvFiles(repoRoot, extensionRoot)
  const apiBase = resolveApiBase()
  const token = await resolveAccessToken(apiBase)
  const embed = createEmbedClient({ apiBase, accessToken: token })

  const clues = loadDevClues().filter(
    c =>
      c.targetId &&
      (c.stratum === 'exact' ||
        c.stratum === 'semi-vague' ||
        c.stratum === 'vague-associative' ||
        c.stratum === 'false-memory')
  )
  const personas = [...new Set(clues.map(c => c.personaId))]
  const corpusByPersona = new Map<string, MemoryItem[]>()
  for (const personaId of personas) {
    const raw = loadCorpus(personaId)
    corpusByPersona.set(personaId, await withEmbeddings(raw, texts => embed.embedTexts(texts)))
  }

  const rows: HybridRankTrajRow[] = []
  let i = 0
  for (const clue of clues) {
    i += 1
    if (i % 50 === 0 || i === 1) {
      console.log(`[hybrid-rank-traj] clue ${i}/${clues.length}`)
    }
    const corpus = corpusByPersona.get(clue.personaId)!
    const parsed = parseRecallClue(clue.clue, { nowMs: RAG_MS_NOW_MS })
    const embedText = buildClueEmbeddingText({ rawClue: clue.clue, parsed })
    const rawText = clue.clue
    const [queryVector] = await embed.embedTexts([embedText])
    const [queryVectorRaw] =
      embedText === rawText ? [queryVector!] : await embed.embedTexts([rawText])
    rows.push(
      diagnoseOne({
        clue,
        corpus,
        queryVector: queryVector!,
        queryVectorRaw: queryVectorRaw!
      })
    )
  }

  embed.flushCache()

  const emptyCounts = (): Record<DropoutMechanism, number> => ({
    uncorroborated_displacement: 0,
    rrf_weight_imbalance: 0,
    double_soft_penalty: 0,
    collapse_truncation: 0,
    clue_embedding_distortion: 0,
    still_in_top5: 0,
    not_in_scope: 0
  })
  const mechanismCounts = emptyCounts()
  for (const row of rows) {
    mechanismCounts[row.mechanism] += 1
  }

  const inScope = rows.filter(r => r.inPool && r.goldCorroborates)
  const positiveInPoolCorroborated = inScope.filter(r => r.stratum !== 'false-memory').length
  const falseMemoryInPoolCorroborated = inScope.filter(r => r.stratum === 'false-memory').length
  const dropoutFromTop5 = inScope.filter(r => r.finalRank == null || r.finalRank > 5).length
  const dropoutMechanismSum =
    mechanismCounts.uncorroborated_displacement +
    mechanismCounts.rrf_weight_imbalance +
    mechanismCounts.double_soft_penalty +
    mechanismCounts.collapse_truncation +
    mechanismCounts.clue_embedding_distortion

  const outDir = resolve(RAG_MS_RUNS_DIR, 'hybrid-rank-traj-3c')
  mkdirSync(outDir, { recursive: true })
  const rowsPath = resolve(outDir, 'rows.jsonl')
  const summaryPath = resolve(outDir, 'summary.json')
  writeFileSync(rowsPath, rows.map(r => JSON.stringify(r)).join('\n') + '\n', 'utf8')

  const summary: HybridRankTrajSummary = {
    kind: 'ag-opt-03-batch-3c-hybrid-rank-traj',
    understandMode: 'rules_parse_only',
    hostedLlmCalls: 0,
    queryEmbed: 'cache_prefer_buildClueEmbeddingText',
    positiveInPoolCorroborated,
    falseMemoryInPoolCorroborated,
    dropoutFromTop5,
    mechanismCounts,
    dropoutMechanismSum,
    rowsPath,
    summaryPath
  }
  writeFileSync(summaryPath, JSON.stringify(summary, null, 2) + '\n', 'utf8')
  return summary
}
