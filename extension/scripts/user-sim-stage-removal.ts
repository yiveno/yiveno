/**
 * user-sim stage-removal 对照评测：在固定候选集上逐臂拆除粗筛/RRF/领先者/佐证/折叠等，
 * 测量邻域/@5/@1 的 repair 与 breakage。eval-only；不改生产行为。
 *
 * 用法：cd extension && bun scripts/user-sim-stage-removal.mjs
 *
 * 注意：不 import user-sim-filtered-diagnosis.ts（避免与其 CLI 耦合）；
 * 诊断脚本 .ts 无顶层自跑，但仍只复制所需函数到本文件。
 */

import { execSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  applyPageContextToMatches,
  applyStoredOutcomePairsToMatches
} from '@/application/recall/apply-recall-context'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  RECALL_COLLAPSE_BACKFILL_EXTRA,
  RECALL_RESULT_POOL_LIMIT,
  buildRecallResult,
  filterKeywordMatchesBeforeCollapse
} from '@/core/recall/build-recall-result'
import {
  collapseRecallMatches,
  getRecallDuplicateKey,
  recallMatchConflictsWithTopPick,
  serializeRecallDuplicateKey
} from '@/core/recall/collapse-recall-duplicates'
import {
  effectiveContentTermsForRecall,
  filterMatchesByContentTermCorroboration,
  itemCorroboratesContentTerms,
  parsedClueForTimeSoftReopen,
  shouldAttemptTimeSoftReopen,
  softPenalizeMatchesByContentTermCorroboration
} from '@/core/recall/content-term-corroboration'
import { filterMatchesByExcludeContentTerms } from '@/core/recall/exclude-content-terms'
import {
  HYBRID_KEYWORD_POOL,
  HYBRID_MIN_COSINE_SIMILARITY,
  HYBRID_SEMANTIC_NEIGHBOR_LIMIT,
  HYBRID_SEMANTIC_NEIGHBOR_LIMIT_EXPANDED,
  cosineSimilarity,
  preferKeywordLeaderInHybridFusion,
  rankIdsByCosineToQuery,
  scoreFromCosineSimilarity,
  sortIdsByRrf
} from '@/core/recall/hybrid-fusion'
import {
  RECALL_TOP_PICK_MIN_SCORE,
  isGenericOnlyHitAgainstSpecificClue,
  recallTopPickBlockedByGenericPageTitleGate,
  applyStalePenaltiesToMatches
} from '@/core/recall/keyword-filter'
import {
  applyParsedClueScoreBoosts,
  filterMatchesByParsedTimeRange
} from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
import { HYBRID_FAKE_EMBEDDING_DIM, makeFakeEmbedding } from '../tests/eval/hybrid-fake-embedding'
import { runStage2Case } from '../tests/eval/clue-chain/stage2/run-case'
import type { Stage2Task } from '../tests/eval/clue-chain/stage2/types'
import { rankOfGold } from '../tests/eval/metrics'
import { USER_SIM_PERSONAS } from '../tests/eval/user-sim/personas'
import { generateUserSimDataset, type UserSimClueType } from '../tests/eval/user-sim/generate'
import { validateUserSimDataset } from '../tests/eval/user-sim/validate'
import { toStage2Tasks } from '../tests/eval/user-sim/to-stage2'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const extensionRoot = resolve(scriptDir, '..')
const repoRoot = resolve(extensionRoot, '..')
const runsDir = resolve(extensionRoot, 'tests/eval/user-sim/runs')

const END_ISO = '2026-11-28'
const NOW_MS = Date.parse(`${END_ISO}T12:00:00Z`)
const SEED = 42
const COLLAPSE74_LIMIT = RECALL_RESULT_POOL_LIMIT + RECALL_COLLAPSE_BACKFILL_EXTRA
const EXPECTED_CASES = 1040

const ARM_IDS = [
  'FULL',
  'COARSE',
  'FINE_ONLY',
  'NO_KW_COLLAPSE100',
  'NO_RRF',
  'NO_LEADER',
  'NO_CORROB',
  'NO_COLLAPSE74'
] as const

type ArmId = (typeof ARM_IDS)[number]

type ArmCaseOut = {
  rankedIds: string[]
  unionIds?: string[]
  rank: number | null
  adjustedRank: number | null
}

type CaseRecord = {
  personaId: string
  taskId: string
  clueType: UserSimClueType
  tier: Stage2Task['tier']
  targetId: string | null
  arms: Record<ArmId, ArmCaseOut>
}

type ArmAgg = {
  arm: ArmId
  positiveCount: number
  negativeCount: number
  rAt1Strict: number
  rAt5Strict: number
  mrrStrict: number
  rAt1Adjusted: number
  rAt5Adjusted: number
  mrrAdjusted: number
  filteredStrict: number
  filteredAdjusted: number
  negativeFalseHits: number
  avgPoolLen: number
}

type PairwiseLayer = {
  repair: number
  breakage: number
}

type PairwiseArm = {
  arm: ArmId
  neighborhoodStrict: PairwiseLayer
  neighborhoodAdjusted: PairwiseLayer
  at5Strict: PairwiseLayer
  at1Strict: PairwiseLayer
  /** COARSE only：union 相对 FULL 下游 */
  coarseUnionDownstream?: {
    breakage: number
    repair: number
  }
}

type StageLedger = {
  kwBeforeIn: number
  kwCollapsedIn: number
  semIn: number
  union: number
  fusedIn: number
  softIn: number
  collapse74In: number
  finalIn: number
  segments: {
    notInEitherPool: number
    lostUnionToFused: number
    lostFusedToCollapse74: number
    lostCollapse74ToFinal: number
  }
  stageBreakageRepair: {
    kwBefore_to_kwCollapsed: PairwiseLayer
    kwCollapsed_or_sem_to_union: PairwiseLayer
    union_to_fused: PairwiseLayer
    fused_to_soft: PairwiseLayer
    soft_to_collapse74: PairwiseLayer
    collapse74_to_final: PairwiseLayer
  }
  closure: {
    positiveCount: number
    finalInPlusFiltered: number
    filteredSum: number
    ok: boolean
  }
}

function resolveGitHead(): string {
  try {
    return execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

function rankedIdsFromResult(result: RecallResult | null): string[] {
  if (!result) return []
  const ids: string[] = []
  if (result.topPick) ids.push(result.topPick.item.id)
  for (const match of result.alsoPossible) ids.push(match.item.id)
  return ids
}

function dupKeyOf(item: MemoryItem): string {
  return serializeRecallDuplicateKey(getRecallDuplicateKey(item))
}

function idInMatches(matches: readonly RecallMatch[], id: string): boolean {
  return matches.some(m => m.item.id === id)
}

/** 诊断脚本同款：可关佐证硬滤 / Top 互斥（不碰生产常量）。 */
function buildRecallResultForCounterfactual(
  clue: string,
  collapsedGroups: RecallMatch[],
  options: {
    contentTerms?: readonly string[]
    poolLimit: number
    skipCorroboration: boolean
    skipTopConflict: boolean
  }
): RecallResult {
  const contentTerms = options.contentTerms
  const groups =
    !options.skipCorroboration && contentTerms && contentTerms.length > 0
      ? collapsedGroups.filter(match => itemCorroboratesContentTerms(match.item, contentTerms))
      : collapsedGroups

  if (groups.length === 0) {
    return {
      outcome: 'no_match',
      topPick: null,
      alsoPossible: [],
      totalRankedCount: 0,
      clue
    }
  }

  const best = groups[0]!
  if (
    !options.skipCorroboration &&
    contentTerms &&
    contentTerms.length > 0 &&
    !itemCorroboratesContentTerms(best.item, contentTerms)
  ) {
    return {
      outcome: 'no_match',
      topPick: null,
      alsoPossible: [],
      totalRankedCount: 0,
      clue
    }
  }

  const withTopConflictFilter =
    !options.skipTopConflict &&
    best.score >= RECALL_TOP_PICK_MIN_SCORE &&
    !recallTopPickBlockedByGenericPageTitleGate(clue, best.matchedFields)

  let pool: RecallMatch[]
  if (!withTopConflictFilter) {
    pool = groups.slice(0, options.poolLimit)
    return {
      outcome: 'need_a_clue',
      topPick: null,
      alsoPossible: pool,
      totalRankedCount: pool.length,
      clue
    }
  }

  pool = [best]
  for (const candidate of groups.slice(1)) {
    if (recallMatchConflictsWithTopPick(best, candidate)) continue
    pool.push(candidate)
    if (pool.length >= options.poolLimit) break
  }
  return {
    outcome: 'top_pick',
    topPick: pool[0] ?? best,
    alsoPossible: pool.slice(1),
    totalRankedCount: pool.length,
    clue
  }
}

/** 生产 fuseScoredPools 本地复刻，加 useRrf / useLeader 开关。 */
function fuseScoredPoolsLocal(input: {
  keywordMatches: RecallMatch[]
  semanticMatches: RecallMatch[]
  parsed: ParsedRecallClue
  useRrf: boolean
  useLeader: boolean
}): RecallMatch[] {
  const keywordTimed = filterMatchesByParsedTimeRange(input.keywordMatches, input.parsed)
  const semanticTimed = filterMatchesByParsedTimeRange(input.semanticMatches, input.parsed)
  if (semanticTimed.length === 0 && keywordTimed.length === 0) {
    return []
  }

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

  let fusedMatches: RecallMatch[]
  if (input.useRrf) {
    const keywordOrder = keywordTimed.map(match => match.item.id)
    const semanticOrder = semanticTimed.map(match => match.item.id)
    const lists = [keywordOrder, semanticOrder].filter(list => list.length > 0)
    if (lists.length === 0) return []
    const fusedIds = sortIdsByRrf(lists)
    fusedMatches = []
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
  } else {
    fusedMatches = [...byId.values()].sort((left, right) => {
      if (right.score !== left.score) return right.score - left.score
      return right.item.updatedAt.localeCompare(left.item.updatedAt)
    })
  }

  const keywordScoreOrder = [...keywordTimed].sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score
    return right.item.updatedAt.localeCompare(left.item.updatedAt)
  })

  const guardedFused = input.useLeader
    ? preferKeywordLeaderInHybridFusion(
        fusedMatches.map(match => ({
          id: match.item.id,
          score: match.score,
          match
        })),
        keywordScoreOrder.map(match => ({
          id: match.item.id,
          score: match.score,
          match
        }))
      ).map(entry => {
        const base = entry.match
        if (base.score === entry.score) return base
        return { ...base, score: entry.score }
      })
    : fusedMatches

  const withPageContext = applyPageContextToMatches(
    guardedFused.map(match => applyParsedClueScoreBoosts(match, input.parsed)),
    { pageContextMode: 'none' }
  )
  const keywordScoredIds = new Set(input.keywordMatches.map(match => match.item.id))
  const withStale = applyStalePenaltiesToMatches(
    withPageContext,
    undefined,
    'default',
    keywordScoredIds
  )
  withStale.sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score
    return right.item.updatedAt.localeCompare(left.item.updatedAt)
  })
  return withStale
}

function mergeScoreSortTruncate(
  keywordMatches: RecallMatch[],
  semanticMatches: RecallMatch[],
  limit: number
): { unionIds: string[]; rankedIds: string[] } {
  const byId = new Map<string, RecallMatch>()
  for (const match of keywordMatches) {
    byId.set(match.item.id, match)
  }
  for (const match of semanticMatches) {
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
  const unionIds = [...byId.keys()]
  const ranked = [...byId.values()].sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score
    return right.item.updatedAt.localeCompare(left.item.updatedAt)
  })
  return {
    unionIds,
    rankedIds: ranked.slice(0, limit).map(m => m.item.id)
  }
}

function computeAdjustedRank(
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

type SharedPools = {
  parsed: ParsedRecallClue
  filterClue: string
  corroborationTerms: string[]
  queryVector: number[]
  keywordBeforeCollapse: RecallMatch[]
  keywordScored: RecallMatch[]
  semanticScored: RecallMatch[]
  semanticAll: RecallMatch[]
  itemsById: Map<string, MemoryItem>
}

function buildSharedPools(input: {
  clue: string
  items: MemoryItem[]
  task: Stage2Task
}): SharedPools {
  const parsed = parseRecallClue(input.clue, { nowMs: NOW_MS })
  const contentTerms = [...(parsed.contentTerms ?? [])]
  const filterClue = contentTerms.join(' ').trim() || parsed.raw
  const corroborationTerms = effectiveContentTermsForRecall(parsed)
  const queryVector = makeFakeEmbedding(input.task.embeddingAnchor, HYBRID_FAKE_EMBEDDING_DIM)
  const itemsById = new Map(input.items.map(item => [item.id, item]))

  const keywordBeforeCollapse = filterKeywordMatchesBeforeCollapse(input.items, filterClue, {})
    .map(match => applyParsedClueScoreBoosts(match, parsed))
    .filter(match => !isGenericOnlyHitAgainstSpecificClue(filterClue, match.item))

  const keywordScored = collapseRecallMatches(keywordBeforeCollapse, {
    limit: HYBRID_KEYWORD_POOL,
    noteMatchTerms: corroborationTerms
  })

  const embeddedCandidates = input.items.flatMap(item => {
    const embedding = item.clues.embedding
    if (!Array.isArray(embedding) || embedding.length === 0) return []
    return [{ id: item.id, embedding }]
  })

  const allCosine = embeddedCandidates
    .map(c => ({
      id: c.id,
      similarity: cosineSimilarity(queryVector, c.embedding)
    }))
    .sort((a, b) => b.similarity - a.similarity)

  const semanticLimit =
    keywordScored.length === 0
      ? HYBRID_SEMANTIC_NEIGHBOR_LIMIT_EXPANDED
      : HYBRID_SEMANTIC_NEIGHBOR_LIMIT

  const semanticScored = rankIdsByCosineToQuery(queryVector, embeddedCandidates, {
    limit: semanticLimit,
    minSimilarity: HYBRID_MIN_COSINE_SIMILARITY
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

  const semanticAll = allCosine.flatMap(neighbor => {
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

  return {
    parsed,
    filterClue,
    corroborationTerms,
    queryVector,
    keywordBeforeCollapse,
    keywordScored,
    semanticScored,
    semanticAll,
    itemsById
  }
}

type PipelineOut = {
  rankedIds: string[]
  fused: RecallMatch[]
  softRanked: RecallMatch[]
  collapsed: RecallMatch[]
  result: RecallResult | null
}

async function runFusedPipeline(input: {
  clue: string
  keywordMatches: RecallMatch[]
  semanticMatches: RecallMatch[]
  parsed: ParsedRecallClue
  corroborationTerms: string[]
  useRrf: boolean
  useLeader: boolean
  skipCollapse74: boolean
  skipCorroboration: boolean
}): Promise<PipelineOut> {
  if (input.keywordMatches.length === 0 && input.semanticMatches.length === 0) {
    return {
      rankedIds: [],
      fused: [],
      softRanked: [],
      collapsed: [],
      result: null
    }
  }

  const fuseWithParsed = (p: ParsedRecallClue): RecallMatch[] =>
    fuseScoredPoolsLocal({
      keywordMatches: input.keywordMatches,
      semanticMatches: input.semanticMatches,
      parsed: p,
      useRrf: input.useRrf,
      useLeader: input.useLeader
    })

  let fused = fuseWithParsed(input.parsed)
  let softRanked = softPenalizeMatchesByContentTermCorroboration(
    fused,
    input.corroborationTerms,
    undefined
  )
  softRanked = filterMatchesByExcludeContentTerms(softRanked, input.parsed.excludeContentTerms)

  const hardCorroboratedCount = filterMatchesByExcludeContentTerms(
    filterMatchesByContentTermCorroboration(fused, input.corroborationTerms, undefined),
    input.parsed.excludeContentTerms
  ).length

  let effectiveParsed = input.parsed
  if (shouldAttemptTimeSoftReopen(input.parsed, hardCorroboratedCount)) {
    effectiveParsed = parsedClueForTimeSoftReopen(input.parsed)
    fused = fuseWithParsed(effectiveParsed)
    softRanked = softPenalizeMatchesByContentTermCorroboration(
      fused,
      input.corroborationTerms,
      undefined
    )
    softRanked = filterMatchesByExcludeContentTerms(softRanked, effectiveParsed.excludeContentTerms)
  }

  if (softRanked.length === 0) {
    return {
      rankedIds: [],
      fused,
      softRanked: [],
      collapsed: [],
      result: null
    }
  }

  const withPairs = await applyStoredOutcomePairsToMatches(softRanked, input.clue, {
    contentTerms: input.corroborationTerms
  })
  let afterPairs = softPenalizeMatchesByContentTermCorroboration(
    withPairs,
    input.corroborationTerms,
    undefined
  )
  afterPairs = filterMatchesByExcludeContentTerms(afterPairs, effectiveParsed.excludeContentTerms)

  const collapsed = input.skipCollapse74
    ? afterPairs
    : collapseRecallMatches(afterPairs, {
        limit: COLLAPSE74_LIMIT,
        noteMatchTerms: input.corroborationTerms
      })

  const result = input.skipCorroboration
    ? buildRecallResultForCounterfactual(input.clue, collapsed, {
        contentTerms: input.corroborationTerms,
        poolLimit: RECALL_RESULT_POOL_LIMIT,
        skipCorroboration: true,
        skipTopConflict: false
      })
    : buildRecallResult(input.clue, collapsed, {
        contentTerms: input.corroborationTerms
      })

  if (result.outcome === 'no_match') {
    return {
      rankedIds: [],
      fused,
      softRanked: afterPairs,
      collapsed,
      result: null
    }
  }

  return {
    rankedIds: rankedIdsFromResult(result),
    fused,
    softRanked: afterPairs,
    collapsed,
    result
  }
}

function emptyArmAgg(arm: ArmId): ArmAgg {
  return {
    arm,
    positiveCount: 0,
    negativeCount: 0,
    rAt1Strict: 0,
    rAt5Strict: 0,
    mrrStrict: 0,
    rAt1Adjusted: 0,
    rAt5Adjusted: 0,
    mrrAdjusted: 0,
    filteredStrict: 0,
    filteredAdjusted: 0,
    negativeFalseHits: 0,
    avgPoolLen: 0
  }
}

function emptyPairwise(arm: ArmId): PairwiseArm {
  return {
    arm,
    neighborhoodStrict: { repair: 0, breakage: 0 },
    neighborhoodAdjusted: { repair: 0, breakage: 0 },
    at5Strict: { repair: 0, breakage: 0 },
    at1Strict: { repair: 0, breakage: 0 }
  }
}

function hitAt(rank: number | null, k: number): boolean {
  return rank !== null && rank <= k
}

function mrrOf(rank: number | null): number {
  return rank === null ? 0 : 1 / rank
}

function bumpPair(layer: PairwiseLayer, fullHit: boolean, armHit: boolean): void {
  if (armHit && !fullHit) layer.repair += 1
  if (fullHit && !armHit) layer.breakage += 1
}

function printMetricsTable(arms: ArmAgg[]): void {
  console.log('\n=== 每臂指标 ===')
  console.log(
    [
      'arm',
      'R@1',
      'R@5',
      'MRR',
      'R@1adj',
      'R@5adj',
      'MRRadj',
      'filt',
      'filtAdj',
      'negFH',
      'avgPool'
    ].join('\t')
  )
  for (const a of arms) {
    const n = Math.max(a.positiveCount, 1)
    console.log(
      [
        a.arm,
        (a.rAt1Strict / n).toFixed(4),
        (a.rAt5Strict / n).toFixed(4),
        (a.mrrStrict / n).toFixed(4),
        (a.rAt1Adjusted / n).toFixed(4),
        (a.rAt5Adjusted / n).toFixed(4),
        (a.mrrAdjusted / n).toFixed(4),
        String(a.filteredStrict),
        String(a.filteredAdjusted),
        String(a.negativeFalseHits),
        a.avgPoolLen.toFixed(2)
      ].join('\t')
    )
  }
}

function printPairwiseTable(rows: PairwiseArm[]): void {
  console.log('\n=== pairwise vs FULL（strict；邻域另 adj）===')
  console.log(
    [
      'arm',
      'nb_rep',
      'nb_brk',
      'nbAdj_rep',
      'nbAdj_brk',
      '@5_rep',
      '@5_brk',
      '@1_rep',
      '@1_brk',
      'union_dn_brk',
      'union_dn_rep'
    ].join('\t')
  )
  for (const r of rows) {
    if (r.arm === 'FULL') continue
    console.log(
      [
        r.arm,
        r.neighborhoodStrict.repair,
        r.neighborhoodStrict.breakage,
        r.neighborhoodAdjusted.repair,
        r.neighborhoodAdjusted.breakage,
        r.at5Strict.repair,
        r.at5Strict.breakage,
        r.at1Strict.repair,
        r.at1Strict.breakage,
        r.coarseUnionDownstream?.breakage ?? '-',
        r.coarseUnionDownstream?.repair ?? '-'
      ].join('\t')
    )
  }
}

function printStageLedger(ledger: StageLedger): void {
  console.log('\n=== FULL 阶段总账（正例）===')
  console.log(
    [
      `kwBeforeIn=${ledger.kwBeforeIn}`,
      `kwCollapsedIn=${ledger.kwCollapsedIn}`,
      `semIn=${ledger.semIn}`,
      `union=${ledger.union}`,
      `fusedIn=${ledger.fusedIn}`,
      `softIn=${ledger.softIn}`,
      `collapse74In=${ledger.collapse74In}`,
      `finalIn=${ledger.finalIn}`
    ].join('\t')
  )
  console.log(
    'segments:',
    JSON.stringify(ledger.segments),
    'closure:',
    JSON.stringify(ledger.closure)
  )
  console.log('stage breakage/repair:', JSON.stringify(ledger.stageBreakageRepair))
}

export async function run(): Promise<void> {
  const head = resolveGitHead()
  const startedAt = new Date()
  const caseRecords: CaseRecord[] = []

  const armAggs = Object.fromEntries(ARM_IDS.map(id => [id, emptyArmAgg(id)])) as Record<
    ArmId,
    ArmAgg
  >
  const pairwise = Object.fromEntries(ARM_IDS.map(id => [id, emptyPairwise(id)])) as Record<
    ArmId,
    PairwiseArm
  >
  pairwise.COARSE.coarseUnionDownstream = { breakage: 0, repair: 0 }

  const ledger: StageLedger = {
    kwBeforeIn: 0,
    kwCollapsedIn: 0,
    semIn: 0,
    union: 0,
    fusedIn: 0,
    softIn: 0,
    collapse74In: 0,
    finalIn: 0,
    segments: {
      notInEitherPool: 0,
      lostUnionToFused: 0,
      lostFusedToCollapse74: 0,
      lostCollapse74ToFinal: 0
    },
    stageBreakageRepair: {
      kwBefore_to_kwCollapsed: { repair: 0, breakage: 0 },
      kwCollapsed_or_sem_to_union: { repair: 0, breakage: 0 },
      union_to_fused: { repair: 0, breakage: 0 },
      fused_to_soft: { repair: 0, breakage: 0 },
      soft_to_collapse74: { repair: 0, breakage: 0 },
      collapse74_to_final: { repair: 0, breakage: 0 }
    },
    closure: {
      positiveCount: 0,
      finalInPlusFiltered: 0,
      filteredSum: 0,
      ok: false
    }
  }

  let poolLenSum: Record<ArmId, number> = Object.fromEntries(ARM_IDS.map(id => [id, 0])) as Record<
    ArmId,
    number
  >
  let totalCases = 0
  let rankedIdsMatchFull = 0

  if (USER_SIM_PERSONAS.length !== 13) {
    throw new Error(`期望 13 persona，实际 ${USER_SIM_PERSONAS.length}`)
  }

  for (const persona of USER_SIM_PERSONAS) {
    const data = generateUserSimDataset({ seed: SEED, endIso: END_ISO, personaId: persona.id })
    const problems = validateUserSimDataset(data)
    if (problems.length > 0) {
      throw new Error(`user-sim validate failed for ${persona.id}: ${problems.join('; ')}`)
    }
    const tasks = toStage2Tasks(data)
    const queryByTaskId = new Map(
      data.groundTruth.queries.map(q => [`${data.meta.persona}:${q.id}`, q] as const)
    )

    for (const task of tasks) {
      totalCases += 1
      const baseline = await runStage2Case({
        task,
        corpus: data.memoryItems,
        nowMs: NOW_MS
      })
      const q = queryByTaskId.get(task.id)
      const clueType: UserSimClueType = q?.type ?? (task.tier === 'negative' ? 'negative' : 'vague')

      const shared = buildSharedPools({
        clue: task.clue,
        items: [...data.memoryItems],
        task
      })

      const fullPipe = await runFusedPipeline({
        clue: task.clue,
        keywordMatches: shared.keywordScored,
        semanticMatches: shared.semanticScored,
        parsed: shared.parsed,
        corroborationTerms: shared.corroborationTerms,
        useRrf: true,
        useLeader: true,
        skipCollapse74: false,
        skipCorroboration: false
      })

      const fullMatch =
        baseline.rankedIds.length === fullPipe.rankedIds.length &&
        baseline.rankedIds.every((id, i) => id === fullPipe.rankedIds[i])
      if (!fullMatch) {
        console.error('HARD FAIL: FULL rankedIds ≠ runStage2Case', {
          persona: persona.id,
          taskId: task.id,
          baseline: baseline.rankedIds,
          full: fullPipe.rankedIds
        })
        throw new Error(
          `硬验收失败：首个不一致案 ${persona.id} / ${task.id}；baseline=${JSON.stringify(baseline.rankedIds)} full=${JSON.stringify(fullPipe.rankedIds)}`
        )
      }
      rankedIdsMatchFull += 1

      const coarse = mergeScoreSortTruncate(
        shared.keywordScored,
        shared.semanticScored,
        RECALL_RESULT_POOL_LIMIT
      )

      const fineOnly = await runFusedPipeline({
        clue: task.clue,
        keywordMatches: shared.keywordBeforeCollapse,
        semanticMatches: shared.semanticAll,
        parsed: shared.parsed,
        corroborationTerms: shared.corroborationTerms,
        useRrf: true,
        useLeader: true,
        skipCollapse74: false,
        skipCorroboration: false
      })

      const noKwCollapse = await runFusedPipeline({
        clue: task.clue,
        keywordMatches: shared.keywordBeforeCollapse,
        semanticMatches: shared.semanticScored,
        parsed: shared.parsed,
        corroborationTerms: shared.corroborationTerms,
        useRrf: true,
        useLeader: true,
        skipCollapse74: false,
        skipCorroboration: false
      })

      const noRrf = await runFusedPipeline({
        clue: task.clue,
        keywordMatches: shared.keywordScored,
        semanticMatches: shared.semanticScored,
        parsed: shared.parsed,
        corroborationTerms: shared.corroborationTerms,
        useRrf: false,
        useLeader: true,
        skipCollapse74: false,
        skipCorroboration: false
      })

      const noLeader = await runFusedPipeline({
        clue: task.clue,
        keywordMatches: shared.keywordScored,
        semanticMatches: shared.semanticScored,
        parsed: shared.parsed,
        corroborationTerms: shared.corroborationTerms,
        useRrf: true,
        useLeader: false,
        skipCollapse74: false,
        skipCorroboration: false
      })

      const noCorrob = await runFusedPipeline({
        clue: task.clue,
        keywordMatches: shared.keywordScored,
        semanticMatches: shared.semanticScored,
        parsed: shared.parsed,
        corroborationTerms: shared.corroborationTerms,
        useRrf: true,
        useLeader: true,
        skipCollapse74: false,
        skipCorroboration: true
      })

      const noCollapse74 = await runFusedPipeline({
        clue: task.clue,
        keywordMatches: shared.keywordScored,
        semanticMatches: shared.semanticScored,
        parsed: shared.parsed,
        corroborationTerms: shared.corroborationTerms,
        useRrf: true,
        useLeader: true,
        skipCollapse74: true,
        skipCorroboration: false
      })

      const armRanked: Record<ArmId, string[]> = {
        FULL: fullPipe.rankedIds,
        COARSE: coarse.rankedIds,
        FINE_ONLY: fineOnly.rankedIds,
        NO_KW_COLLAPSE100: noKwCollapse.rankedIds,
        NO_RRF: noRrf.rankedIds,
        NO_LEADER: noLeader.rankedIds,
        NO_CORROB: noCorrob.rankedIds,
        NO_COLLAPSE74: noCollapse74.rankedIds
      }

      const armsOut = {} as Record<ArmId, ArmCaseOut>
      for (const arm of ARM_IDS) {
        const rankedIds = armRanked[arm]
        let rank: number | null = null
        let adjustedRank: number | null = null
        if (task.targetId) {
          // COARSE：邻域存在性按 unionIds（聚合层）；rank/@k 按 coarseRankedIds
          rank = rankOfGold(rankedIds, task.targetId)
          adjustedRank = computeAdjustedRank(rankedIds, task.targetId, shared.itemsById)
        }
        armsOut[arm] = {
          rankedIds,
          ...(arm === 'COARSE' ? { unionIds: coarse.unionIds } : {}),
          rank,
          adjustedRank
        }
        poolLenSum[arm] += rankedIds.length
      }

      caseRecords.push({
        personaId: persona.id,
        taskId: task.id,
        clueType,
        tier: task.tier,
        targetId: task.targetId,
        arms: armsOut
      })

      const isNegative = task.tier === 'negative' || task.targetId == null
      if (isNegative) {
        for (const arm of ARM_IDS) {
          armAggs[arm].negativeCount += 1
          if (armRanked[arm].length > 0) armAggs[arm].negativeFalseHits += 1
        }
      } else {
        const targetId = task.targetId!
        ledger.closure.positiveCount += 1

        const kwBefore = idInMatches(shared.keywordBeforeCollapse, targetId)
        const kwCollapsed = idInMatches(shared.keywordScored, targetId)
        const sem = idInMatches(shared.semanticScored, targetId)
        const union = kwCollapsed || sem
        const fused = idInMatches(fullPipe.fused, targetId)
        const soft = idInMatches(fullPipe.softRanked, targetId)
        const collapse74 = idInMatches(fullPipe.collapsed, targetId)
        const finalIn = fullPipe.rankedIds.includes(targetId)

        if (kwBefore) ledger.kwBeforeIn += 1
        if (kwCollapsed) ledger.kwCollapsedIn += 1
        if (sem) ledger.semIn += 1
        if (union) ledger.union += 1
        if (fused) ledger.fusedIn += 1
        if (soft) ledger.softIn += 1
        if (collapse74) ledger.collapse74In += 1
        if (finalIn) ledger.finalIn += 1

        if (!union) ledger.segments.notInEitherPool += 1
        else if (!fused) ledger.segments.lostUnionToFused += 1
        else if (!collapse74) ledger.segments.lostFusedToCollapse74 += 1
        else if (!finalIn) ledger.segments.lostCollapse74ToFinal += 1

        bumpPair(ledger.stageBreakageRepair.kwBefore_to_kwCollapsed, kwBefore, kwCollapsed)
        // union ⊇ kwCollapsed∪sem 恒等；repair/breakage 相对「或」恒 0，保留字段
        bumpPair(ledger.stageBreakageRepair.kwCollapsed_or_sem_to_union, kwCollapsed || sem, union)
        bumpPair(ledger.stageBreakageRepair.union_to_fused, union, fused)
        bumpPair(ledger.stageBreakageRepair.fused_to_soft, fused, soft)
        bumpPair(ledger.stageBreakageRepair.soft_to_collapse74, soft, collapse74)
        bumpPair(ledger.stageBreakageRepair.collapse74_to_final, collapse74, finalIn)

        const fullRank = armsOut.FULL.rank
        const fullAdj = armsOut.FULL.adjustedRank
        const fullNb = fullRank !== null
        const fullNbAdj = fullAdj !== null
        const fullAt5 = hitAt(fullRank, 5)
        const fullAt1 = hitAt(fullRank, 1)

        for (const arm of ARM_IDS) {
          const agg = armAggs[arm]
          agg.positiveCount += 1
          let rank = armsOut[arm].rank
          let adj = armsOut[arm].adjustedRank

          // COARSE 邻域存在性按 unionIds；指标 R@k 仍用 coarseRankedIds 位次
          const nbStrict = arm === 'COARSE' ? coarse.unionIds.includes(targetId) : rank !== null
          const nbAdj =
            arm === 'COARSE'
              ? coarse.unionIds.includes(targetId) ||
                coarse.unionIds.some(id => {
                  const item = shared.itemsById.get(id)
                  const target = shared.itemsById.get(targetId)
                  return Boolean(item && target && dupKeyOf(item) === dupKeyOf(target))
                })
              : adj !== null

          if (hitAt(rank, 1)) agg.rAt1Strict += 1
          if (hitAt(rank, 5)) agg.rAt5Strict += 1
          agg.mrrStrict += mrrOf(rank)
          if (hitAt(adj, 1)) agg.rAt1Adjusted += 1
          if (hitAt(adj, 5)) agg.rAt5Adjusted += 1
          agg.mrrAdjusted += mrrOf(adj)
          if (!nbStrict) agg.filteredStrict += 1
          if (!nbAdj) agg.filteredAdjusted += 1

          if (arm !== 'FULL') {
            const pw = pairwise[arm]
            bumpPair(pw.neighborhoodStrict, fullNb, nbStrict)
            bumpPair(pw.neighborhoodAdjusted, fullNbAdj, nbAdj)
            bumpPair(pw.at5Strict, fullAt5, hitAt(rank, 5))
            bumpPair(pw.at1Strict, fullAt1, hitAt(rank, 1))
          }
        }

        const unionHit = coarse.unionIds.includes(targetId)
        const dn = pairwise.COARSE.coarseUnionDownstream!
        if (unionHit && !fullNb) dn.breakage += 1
        if (fullNb && !unionHit) dn.repair += 1
      }
    }

    console.log(`stage-removal · ${persona.id} · cases=${tasks.length}`)
  }

  const filteredStrictFromLedger =
    ledger.segments.notInEitherPool +
    ledger.segments.lostUnionToFused +
    ledger.segments.lostFusedToCollapse74 +
    ledger.segments.lostCollapse74ToFinal

  ledger.closure.finalInPlusFiltered = ledger.finalIn + armAggs.FULL.filteredStrict
  ledger.closure.filteredSum = filteredStrictFromLedger
  ledger.closure.ok =
    ledger.closure.positiveCount === ledger.closure.finalInPlusFiltered &&
    armAggs.FULL.filteredStrict === filteredStrictFromLedger &&
    ledger.segments.notInEitherPool >= 0 &&
    ledger.segments.lostUnionToFused >= 0 &&
    ledger.segments.lostFusedToCollapse74 >= 0 &&
    ledger.segments.lostCollapse74ToFinal >= 0 &&
    filteredStrictFromLedger === armAggs.FULL.filteredStrict

  if (!ledger.closure.ok) {
    throw new Error(
      `闭合校验失败：positive=${ledger.closure.positiveCount} finalIn+filt=${ledger.closure.finalInPlusFiltered} filtAgg=${armAggs.FULL.filteredStrict} filtSeg=${filteredStrictFromLedger} segs=${JSON.stringify(ledger.segments)}`
    )
  }

  for (const arm of ARM_IDS) {
    const denom = totalCases
    armAggs[arm].avgPoolLen = denom > 0 ? poolLenSum[arm] / denom : 0
  }

  const armsList = ARM_IDS.map(id => {
    const a = armAggs[id]
    const n = Math.max(a.positiveCount, 1)
    return {
      ...a,
      rAt1StrictRate: a.rAt1Strict / n,
      rAt5StrictRate: a.rAt5Strict / n,
      mrrStrictMean: a.mrrStrict / n,
      rAt1AdjustedRate: a.rAt1Adjusted / n,
      rAt5AdjustedRate: a.rAt5Adjusted / n,
      mrrAdjustedMean: a.mrrAdjusted / n
    }
  })

  const pairwiseList = ARM_IDS.filter(id => id !== 'FULL').map(id => pairwise[id])

  const report = {
    schemaVersion: 1,
    kind: 'user-sim-stage-removal',
    head,
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    seed: SEED,
    endIso: END_ISO,
    nowMs: NOW_MS,
    hardAccept: {
      totalCases,
      rankedIdsMatchFull
    },
    arms: armsList,
    pairwise: pairwiseList,
    stageLedger: ledger,
    cases: caseRecords
  }

  mkdirSync(runsDir, { recursive: true })
  const outPath = resolve(runsDir, 'stage-removal.json')
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')

  console.log(
    `\n硬验收: ${rankedIdsMatchFull === EXPECTED_CASES && totalCases === EXPECTED_CASES ? 'PASS' : 'FAIL'} (${rankedIdsMatchFull}/${totalCases}，期望 ${EXPECTED_CASES})`
  )
  console.log(`闭合校验: ${ledger.closure.ok ? 'PASS' : 'FAIL'}`)
  printMetricsTable(ARM_IDS.map(id => armAggs[id]))
  printPairwiseTable(pairwiseList)
  printStageLedger(ledger)
  console.log(`wrote → ${outPath}`)

  if (totalCases !== EXPECTED_CASES || rankedIdsMatchFull !== EXPECTED_CASES) {
    throw new Error(
      `硬验收数量不符：total=${totalCases} match=${rankedIdsMatchFull} expected=${EXPECTED_CASES}`
    )
  }
}
