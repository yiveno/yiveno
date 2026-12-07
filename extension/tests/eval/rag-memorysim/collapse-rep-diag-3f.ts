/**
 * AG-OPT-03 Batch 3F：按线索贴合选折叠代表 · 离线反事实诊断。
 * 母集同 3E（50∪22=51）；不改生产规则、不调验证集/E3。
 *
 * 反事实：
 * - lexical_max：组内 keywordScore（scoreMemoryItem）最高者当代表
 * - semantic_max：组内 clue↔item 余弦最高者当代表
 * - fusion_then_{lexical|semantic}_gap_{50|100|200}：融合分优先；仅当最高−次高 < 阈值时改贴合决胜
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { buildEmbeddingTextFromMemoryItem } from '@/core/memory/build-embedding-text'
import { getMemoryFoldKey, serializeMemoryFoldKey } from '@/core/memory/derive-memory-duplicate-key'
import type { MemoryItem } from '@/core/memory/memory-item'
import { fuseKeywordAndSemanticPools } from '@/application/recall/backends/hybrid-recall-backend'
import { buildClueEmbeddingText } from '@/core/recall/build-clue-embedding-text'
import {
  buildRecallResult,
  filterKeywordMatchesBeforeCollapse,
  RECALL_COLLAPSE_BACKFILL_EXTRA,
  RECALL_RESULT_POOL_LIMIT
} from '@/core/recall/build-recall-result'
import {
  collapseRecallMatches,
  compareRecallDuplicateMembers,
  getRecallDuplicateKey,
  serializeRecallDuplicateKey
} from '@/core/recall/collapse-recall-duplicates'
import {
  retrievalContentTerms,
  softPenalizeMatchesByContentTermCorroboration
} from '@/core/recall/content-term-corroboration'
import { filterMatchesByExcludeContentTerms } from '@/core/recall/exclude-content-terms'
import {
  cosineSimilarity,
  HYBRID_KEYWORD_POOL,
  HYBRID_SEMANTIC_NEIGHBOR_LIMIT,
  HYBRID_SEMANTIC_NEIGHBOR_LIMIT_EXPANDED,
  rankIdsByCosineToQuery,
  scoreFromCosineSimilarity
} from '@/core/recall/hybrid-fusion'
import { isGenericOnlyHitAgainstSpecificClue, scoreMemoryItem } from '@/core/recall/keyword-filter'
import {
  applyParsedClueScoreBoosts,
  buildFilterClueFromParsed
} from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import type { RecallDuplicateGroup, RecallMatch } from '@/core/recall/recall-result'

import { loadLocalEnvFiles, resolveAccessToken, resolveApiBase } from './auth-env'
import { RAG_MS_FROZEN_DIR, RAG_MS_NOW_MS, RAG_MS_RUNS_DIR } from './constants'
import { createEmbedClient } from './embed-client'
import { computeMetricBlock } from './metrics-agg'
import type { ArmClueOutput, FrozenClue } from './types'
import type { HybridRankTrajRow } from './hybrid-rank-traj-diag'

/** 融合分差阈值档。 */
export const FUSION_GAP_THRESHOLDS = [50, 100, 200] as const

export type FitKind = 'lexical' | 'semantic'

export type RepPolicyId =
  | 'baseline'
  | 'lexical_max'
  | 'semantic_max'
  | `fusion_then_lexical_gap_${(typeof FUSION_GAP_THRESHOLDS)[number]}`
  | `fusion_then_semantic_gap_${(typeof FUSION_GAP_THRESHOLDS)[number]}`

export type CollapseRepCaseRow3f = {
  clueId: string
  personaId: string
  stratum: FrozenClue['stratum']
  goldId: string
  inStill50: boolean
  inMerge22: boolean
  groupSize: number
  soft2PositionRank: number | null
  baselineRepId: string
  goldIsBaselineRep: boolean
  goldScore: number
  repScore: number
  scoreGapTop2: number
  goldLexical: number
  repLexical: number
  goldSemantic: number
  repSemantic: number
  /** 各反事实：新代表 id / 是否救回（金标当代表且 Top5） / 是否误伤（原金标代表被换掉） */
  policies: Record<
    Exclude<RepPolicyId, 'baseline'>,
    {
      repId: string
      goldIsRep: boolean
      finalRank: number | null
      saves: boolean
      hurts: boolean
    }
  >
}

export type PolicyRescueHurt = {
  policy: Exclude<RepPolicyId, 'baseline'>
  /** 并集 51：救回（金标当代表且 Top5） */
  saveUnion51: number
  /** 仍吞没 50 上救回 */
  saveStill50: number
  /** 并入 22 上救回 */
  saveMerge22: number
  /** 并集 51 内：原金标已是代表 → 被换掉 */
  hurtUnion51: number
  /** 全开发集：金标已是多员组代表 → 被换掉 */
  hurtFullDevGoldWasRep: number
}

export type DevRetestBlock = {
  policy: RepPolicyId
  n: number
  recallAt5: number | null
  falseMemoryRescueRate: number | null
  negativeFalseHitRate: number | null
  negativeAbstainRate: number | null
  deltaRecallAt5: number | null
  deltaFmRescue: number | null
  deltaNegFH: number | null
  deltaNegAbs: number | null
  /** negFH 增量 > +0.010 → 不可用 */
  negFhUnavailable: boolean
}

export type CollapseRepDiag3fSummary = {
  kind: 'ag-opt-03-batch-3f-collapse-rep-clue-fit'
  understandMode: 'rules_parse_only'
  hostedLlmCalls: 0
  queryEmbed: 'cache_prefer_buildClueEmbeddingText'
  still50: number
  merge22: number
  unionCases: number
  overlapStillAndMerge: number
  rescueHurt: PolicyRescueHurt[]
  /** 三种主反事实 + 组合三档（lexical/semantic 各一）全开发集复测 */
  devRetest: DevRetestBlock[]
  publishedBaselineRef: {
    runId: 'run-2026-12-07_07-07-55'
    recallAt5: number
    falseMemoryRescueRate: number
    negativeFalseHitRate: number
    negativeAbstainRate: number
  }
  samePathBaseline: {
    recallAt5: number | null
    falseMemoryRescueRate: number | null
    negativeFalseHitRate: number | null
    negativeAbstainRate: number | null
  }
  conclusion: 'worth_fix_batch' | 'veto_like_score_only'
  conclusionReason: string
  rowsPath: string
  summaryPath: string
}

function loadTrajRows(dirName: string): HybridRankTrajRow[] {
  const path = resolve(RAG_MS_RUNS_DIR, dirName, 'rows.jsonl')
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map(line => JSON.parse(line) as HybridRankTrajRow)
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

function stripDuplicateGroup(match: RecallMatch): RecallMatch {
  if (!match.duplicateGroup) return match
  return {
    item: match.item,
    score: match.score,
    matchedFields: match.matchedFields,
    ...(match.noteProvenance ? { noteProvenance: match.noteProvenance } : {})
  }
}

/** 诊断用折叠：组内代表由 pickRep 决定（不改生产 compare）。 */
function collapseWithPickRep(
  matches: RecallMatch[],
  pickRep: (members: RecallMatch[]) => RecallMatch,
  options: { limit: number }
): RecallMatch[] {
  const limit = options.limit
  if (limit <= 0 || matches.length === 0) return []

  const groups = new Map<string, RecallMatch[]>()
  const keyOrder: string[] = []
  for (const match of matches) {
    const clean = stripDuplicateGroup(match)
    const key = serializeRecallDuplicateKey(getRecallDuplicateKey(clean.item))
    const existing = groups.get(key)
    if (existing) {
      existing.push(clean)
      continue
    }
    groups.set(key, [clean])
    keyOrder.push(key)
  }

  const collapsed: RecallMatch[] = []
  for (const key of keyOrder) {
    const members = groups.get(key)
    if (!members || members.length === 0) continue
    const representative = pickRep(members)
    const siblings = members
      .filter(m => m.item.id !== representative.item.id)
      .map(stripDuplicateGroup)
    if (siblings.length === 0) {
      collapsed.push(representative)
    } else {
      const duplicateGroup: RecallDuplicateGroup = {
        totalCount: members.length,
        siblings
      }
      collapsed.push({ ...representative, duplicateGroup })
    }
    if (collapsed.length >= limit) break
  }
  return collapsed
}

function buildSoft2(input: { clue: FrozenClue; corpus: MemoryItem[]; queryVector: number[] }): {
  soft2: RecallMatch[]
  filterClue: string
  corroborationTerms: string[]
} {
  const { clue, corpus, queryVector } = input
  const parsed = parseRecallClue(clue.clue, { nowMs: RAG_MS_NOW_MS })
  const filterClue = buildFilterClueFromParsed(parsed) || clue.clue
  const corroborationTerms = retrievalContentTerms(parsed)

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
  const semanticNeighbors = rankIdsByCosineToQuery(queryVector, embeddedCandidates, {
    limit: semanticLimit
  })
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

  const fused = fuseKeywordAndSemanticPools({
    keywordMatches: keywordScored,
    semanticMatches: semanticScored,
    parsed,
    pageContextMode: 'none'
  })
  const soft1 = filterMatchesByExcludeContentTerms(
    softPenalizeMatchesByContentTermCorroboration(fused, corroborationTerms),
    parsed.excludeContentTerms
  )
  const soft2 = filterMatchesByExcludeContentTerms(
    softPenalizeMatchesByContentTermCorroboration(soft1, corroborationTerms),
    parsed.excludeContentTerms
  )
  return { soft2, filterClue, corroborationTerms }
}

function collectGroupMembers(soft2: RecallMatch[], goldId: string): RecallMatch[] | null {
  const gold = soft2.find(m => m.item.id === goldId)
  if (!gold) return null
  const key = serializeMemoryFoldKey(getMemoryFoldKey(gold.item))
  return soft2.filter(m => serializeMemoryFoldKey(getMemoryFoldKey(m.item)) === key)
}

function lexicalOf(match: RecallMatch, filterClue: string): number {
  return scoreMemoryItem(match.item, filterClue, { nowMs: RAG_MS_NOW_MS }).score
}

function semanticOf(match: RecallMatch, queryVector: number[]): number {
  const emb = match.item.clues.embedding
  if (!Array.isArray(emb) || emb.length === 0) return Number.NEGATIVE_INFINITY
  return cosineSimilarity(queryVector, emb)
}

function scoreGapTop2(members: RecallMatch[]): number {
  if (members.length < 2) return Number.POSITIVE_INFINITY
  const scores = members.map(m => m.score).sort((a, b) => b - a)
  return scores[0]! - scores[1]!
}

function pickBaseline(members: RecallMatch[]): RecallMatch {
  return [...members].sort(compareRecallDuplicateMembers)[0]!
}

function pickLexicalMax(members: RecallMatch[], filterClue: string): RecallMatch {
  return [...members].sort((a, b) => {
    const d = lexicalOf(b, filterClue) - lexicalOf(a, filterClue)
    if (d !== 0) return d
    return compareRecallDuplicateMembers(a, b)
  })[0]!
}

function pickSemanticMax(members: RecallMatch[], queryVector: number[]): RecallMatch {
  return [...members].sort((a, b) => {
    const d = semanticOf(b, queryVector) - semanticOf(a, queryVector)
    if (d !== 0) return d
    return compareRecallDuplicateMembers(a, b)
  })[0]!
}

/**
 * 融合分优先；最高与次高融合分差 < 阈值时改按贴合决胜。
 * 「最高/次高」按融合分排序取前二，与生产 score 第一优先一致。
 */
function pickFusionThenFit(
  members: RecallMatch[],
  gapThreshold: number,
  fit: FitKind,
  filterClue: string,
  queryVector: number[]
): RecallMatch {
  if (members.length < 2) return pickBaseline(members)
  const byScore = [...members].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    return a.item.id.localeCompare(b.item.id)
  })
  const gap = byScore[0]!.score - byScore[1]!.score
  if (gap >= gapThreshold) {
    return pickBaseline(members)
  }
  return fit === 'lexical'
    ? pickLexicalMax(members, filterClue)
    : pickSemanticMax(members, queryVector)
}

function makePickRep(
  policy: RepPolicyId,
  filterClue: string,
  queryVector: number[]
): (members: RecallMatch[]) => RecallMatch {
  if (policy === 'baseline') return pickBaseline
  if (policy === 'lexical_max') return m => pickLexicalMax(m, filterClue)
  if (policy === 'semantic_max') return m => pickSemanticMax(m, queryVector)
  const lexMatch = /^fusion_then_lexical_gap_(\d+)$/.exec(policy)
  if (lexMatch) {
    const gap = Number(lexMatch[1])
    return m => pickFusionThenFit(m, gap, 'lexical', filterClue, queryVector)
  }
  const semMatch = /^fusion_then_semantic_gap_(\d+)$/.exec(policy)
  if (semMatch) {
    const gap = Number(semMatch[1])
    return m => pickFusionThenFit(m, gap, 'semantic', filterClue, queryVector)
  }
  throw new Error(`unknown policy ${policy}`)
}

const COUNTERFACTUAL_POLICIES: Exclude<RepPolicyId, 'baseline'>[] = [
  'lexical_max',
  'semantic_max',
  ...FUSION_GAP_THRESHOLDS.map(g => `fusion_then_lexical_gap_${g}` as const),
  ...FUSION_GAP_THRESHOLDS.map(g => `fusion_then_semantic_gap_${g}` as const)
]

/** 全开发集复测跑的三种主反事实 + 组合语义三档（与 Brief「三种」对齐：词面 / 语义 / 组合）。 */
const DEV_RETEST_POLICIES: RepPolicyId[] = [
  'baseline',
  'lexical_max',
  'semantic_max',
  ...FUSION_GAP_THRESHOLDS.map(g => `fusion_then_semantic_gap_${g}` as const)
]

function rankedFromResult(result: ReturnType<typeof buildRecallResult>): {
  id: string
  score: number
}[] {
  const out: { id: string; score: number }[] = []
  if (result.topPick) out.push({ id: result.topPick.item.id, score: result.topPick.score })
  for (const m of result.alsoPossible) out.push({ id: m.item.id, score: m.score })
  return out.slice(0, 10)
}

function finalRankOf(
  soft2: RecallMatch[],
  pickRep: (members: RecallMatch[]) => RecallMatch,
  corroborationTerms: string[],
  displayClue: string,
  goldId: string
): {
  repIdForGoldGroup: string | null
  finalRank: number | null
  ranked: { id: string; score: number }[]
} {
  const collapsed = collapseWithPickRep(soft2, pickRep, {
    limit: RECALL_RESULT_POOL_LIMIT + RECALL_COLLAPSE_BACKFILL_EXTRA
  })
  const goldGroup = collectGroupMembers(soft2, goldId)
  const repIdForGoldGroup = goldGroup && goldGroup.length > 0 ? pickRep(goldGroup).item.id : null
  const result = buildRecallResult(displayClue, collapsed, { contentTerms: corroborationTerms })
  const ranked = rankedFromResult(result)
  const idx = ranked.findIndex(r => r.id === goldId)
  return {
    repIdForGoldGroup,
    finalRank: idx >= 0 ? idx + 1 : null,
    ranked
  }
}

function deltaOrNull(next: number | null, base: number | null): number | null {
  if (next == null || base == null) return null
  return next - base
}

export async function runCollapseRepDiag3f(): Promise<CollapseRepDiag3fSummary> {
  const scriptDir = dirname(fileURLToPath(import.meta.url))
  const extensionRoot = resolve(scriptDir, '../../..')
  const repoRoot = resolve(extensionRoot, '..')
  loadLocalEnvFiles(repoRoot, extensionRoot)
  const apiBase = resolveApiBase()
  const token = await resolveAccessToken(apiBase)
  const embed = createEmbedClient({ apiBase, accessToken: token })

  const rows3c = loadTrajRows('hybrid-rank-traj-3c')
  const rows3d = loadTrajRows('hybrid-rank-traj-3d')
  const byKey3d = new Map(rows3d.map(r => [`${r.clueId}::${r.goldId}`, r]))

  const collapse3c = rows3c.filter(r => r.mechanism === 'collapse_truncation')
  const merge22 = collapse3c.filter(r => r.soft2PositionRank != null && r.soft2PositionRank <= 74)
  const still50 = collapse3c.filter(r => {
    const nd = byKey3d.get(`${r.clueId}::${r.goldId}`)
    return (
      nd != null &&
      nd.collapseRank == null &&
      nd.soft2PositionRank != null &&
      (nd.finalRank == null || nd.finalRank > 5)
    )
  })
  const mergeKeys = new Set(merge22.map(r => `${r.clueId}::${r.goldId}`))
  const stillKeys = new Set(still50.map(r => `${r.clueId}::${r.goldId}`))
  const unionKeys = new Set([...mergeKeys, ...stillKeys])

  const allClues = loadDevClues()

  const neededPersonaIds = new Set(allClues.map(c => c.personaId))
  const corpusByPersona = new Map<string, MemoryItem[]>()
  for (const personaId of neededPersonaIds) {
    const raw = loadCorpus(personaId)
    corpusByPersona.set(personaId, await withEmbeddings(raw, texts => embed.embedTexts(texts)))
  }

  const caseRows: CollapseRepCaseRow3f[] = []
  const hurtFullDev: Record<Exclude<RepPolicyId, 'baseline'>, number> = Object.fromEntries(
    COUNTERFACTUAL_POLICIES.map(p => [p, 0])
  ) as Record<Exclude<RepPolicyId, 'baseline'>, number>

  /** 全开发集各策略输出（含 negative） */
  const outputsByPolicy = new Map<RepPolicyId, ArmClueOutput[]>()
  for (const p of DEV_RETEST_POLICIES) outputsByPolicy.set(p, [])

  let processed = 0
  for (const clue of allClues) {
    processed += 1
    if (processed % 50 === 0 || processed === 1) {
      console.log(`[collapse-rep-3f] clue ${processed}/${allClues.length}`)
    }
    const corpus = corpusByPersona.get(clue.personaId)!
    const parsed = parseRecallClue(clue.clue, { nowMs: RAG_MS_NOW_MS })
    const embedText = buildClueEmbeddingText({ rawClue: clue.clue, parsed })
    const [queryVector] = await embed.embedTexts([embedText])
    const { soft2, filterClue, corroborationTerms } = buildSoft2({
      clue,
      corpus,
      queryVector: queryVector!
    })

    // 全开发集复测：各策略折叠 → 交付 Top10
    for (const policy of DEV_RETEST_POLICIES) {
      const pickRep = makePickRep(policy, filterClue, queryVector!)
      const collapsed = collapseWithPickRep(soft2, pickRep, {
        limit: RECALL_RESULT_POOL_LIMIT + RECALL_COLLAPSE_BACKFILL_EXTRA
      })
      const result = buildRecallResult(clue.clue, collapsed, { contentTerms: corroborationTerms })
      const ranked = rankedFromResult(result)
      const abstain = ranked.length === 0 || result.outcome === 'no_match'
      outputsByPolicy.get(policy)!.push({
        clueId: clue.id,
        arm: 'yiveno_core',
        personaId: clue.personaId,
        ranked,
        abstain,
        latencyMs: 1,
        llmCalls: 0,
        embedCalls: 1,
        error: null,
        cacheHit: true,
        cacheState: { queryEmbedCacheHit: true, parseHostedReuse: 'n/a' }
      })
    }

    // 误伤：有金标且当前为多员组代表
    const goldIdForHurt = clue.targetId
    if (goldIdForHurt) {
      const members = collectGroupMembers(soft2, goldIdForHurt)
      if (members && members.length >= 2) {
        const baselineRep = pickBaseline(members)
        if (baselineRep.item.id === goldIdForHurt) {
          for (const policy of COUNTERFACTUAL_POLICIES) {
            const cfRep = makePickRep(policy, filterClue, queryVector!)(members)
            if (cfRep.item.id !== goldIdForHurt) {
              hurtFullDev[policy] += 1
            }
          }
        }
      }
    }

    const unionGoldId = clue.targetId
    if (!unionGoldId) continue
    const key = `${clue.id}::${unionGoldId}`
    if (!unionKeys.has(key)) continue

    const members = collectGroupMembers(soft2, unionGoldId)
    if (!members || members.length === 0) {
      throw new Error(`collapse-rep-3f: soft2 找不到金标组 ${key}`)
    }
    const goldMatch = members.find(m => m.item.id === unionGoldId)!
    const baselineRep = pickBaseline(members)
    const goldIsBaselineRep = baselineRep.item.id === unionGoldId
    const traj = byKey3d.get(key)
    const soft2Index = soft2.findIndex(m => m.item.id === unionGoldId)

    const goldLexical = lexicalOf(goldMatch, filterClue)
    const repLexical = lexicalOf(baselineRep, filterClue)
    const goldSemantic = semanticOf(goldMatch, queryVector!)
    const repSemantic = semanticOf(baselineRep, queryVector!)

    const policies = {} as CollapseRepCaseRow3f['policies']
    for (const policy of COUNTERFACTUAL_POLICIES) {
      const pickRep = makePickRep(policy, filterClue, queryVector!)
      const { repIdForGoldGroup, finalRank } = finalRankOf(
        soft2,
        pickRep,
        corroborationTerms,
        clue.clue,
        unionGoldId
      )
      const repId = repIdForGoldGroup ?? pickRep(members).item.id
      const goldIsRep = repId === unionGoldId
      const saves = !goldIsBaselineRep && goldIsRep && finalRank != null && finalRank <= 5
      const hurts = goldIsBaselineRep && !goldIsRep
      policies[policy] = { repId, goldIsRep, finalRank, saves, hurts }
    }

    caseRows.push({
      clueId: clue.id,
      personaId: clue.personaId,
      stratum: clue.stratum,
      goldId: unionGoldId,
      inStill50: stillKeys.has(key),
      inMerge22: mergeKeys.has(key),
      groupSize: members.length,
      soft2PositionRank: traj?.soft2PositionRank ?? (soft2Index >= 0 ? soft2Index + 1 : null),
      baselineRepId: baselineRep.item.id,
      goldIsBaselineRep,
      goldScore: goldMatch.score,
      repScore: baselineRep.score,
      scoreGapTop2: scoreGapTop2(members),
      goldLexical,
      repLexical,
      goldSemantic,
      repSemantic,
      policies
    })
  }

  embed.flushCache()

  if (caseRows.length !== unionKeys.size) {
    throw new Error(`collapse-rep-3f: 产出 ${caseRows.length} ≠ union ${unionKeys.size}`)
  }

  const rescueHurt: PolicyRescueHurt[] = COUNTERFACTUAL_POLICIES.map(policy => {
    let saveUnion51 = 0
    let saveStill50 = 0
    let saveMerge22 = 0
    let hurtUnion51 = 0
    for (const row of caseRows) {
      const p = row.policies[policy]
      if (p.saves) {
        saveUnion51 += 1
        if (row.inStill50) saveStill50 += 1
        if (row.inMerge22) saveMerge22 += 1
      }
      if (p.hurts) hurtUnion51 += 1
    }
    return {
      policy,
      saveUnion51,
      saveStill50,
      saveMerge22,
      hurtUnion51,
      hurtFullDevGoldWasRep: hurtFullDev[policy]
    }
  })

  const baselineMetrics = computeMetricBlock(allClues, outputsByPolicy.get('baseline')!)
  const samePathBaseline = {
    recallAt5: baselineMetrics.recallAt5,
    falseMemoryRescueRate: baselineMetrics.falseMemoryRescueRate,
    negativeFalseHitRate: baselineMetrics.negativeFalseHitRate,
    negativeAbstainRate: baselineMetrics.negativeAbstainRate
  }

  const publishedBaselineRef = {
    runId: 'run-2026-12-07_07-07-55' as const,
    recallAt5: 0.28852459016393445,
    falseMemoryRescueRate: 0.21428571428571427,
    negativeFalseHitRate: 0.1346153846153846,
    negativeAbstainRate: 0.8653846153846154
  }

  const devRetest: DevRetestBlock[] = DEV_RETEST_POLICIES.map(policy => {
    const block = computeMetricBlock(allClues, outputsByPolicy.get(policy)!)
    const deltaNegFH = deltaOrNull(
      block.negativeFalseHitRate,
      samePathBaseline.negativeFalseHitRate
    )
    return {
      policy,
      n: block.n,
      recallAt5: block.recallAt5,
      falseMemoryRescueRate: block.falseMemoryRescueRate,
      negativeFalseHitRate: block.negativeFalseHitRate,
      negativeAbstainRate: block.negativeAbstainRate,
      deltaRecallAt5: deltaOrNull(block.recallAt5, samePathBaseline.recallAt5),
      deltaFmRescue: deltaOrNull(
        block.falseMemoryRescueRate,
        samePathBaseline.falseMemoryRescueRate
      ),
      deltaNegFH,
      deltaNegAbs: deltaOrNull(block.negativeAbstainRate, samePathBaseline.negativeAbstainRate),
      negFhUnavailable: deltaNegFH != null && deltaNegFH > 0.01
    }
  })

  // 结论：须「救回显著 + 误伤可控 + negFH 护栏 + 全库 R@5 净增益」同时成立；否则否决（同 3E 纯融合分优先）
  const semanticMax = rescueHurt.find(r => r.policy === 'semantic_max')!
  const lexicalMax = rescueHurt.find(r => r.policy === 'lexical_max')!
  const fusionSem = rescueHurt.filter(r => r.policy.startsWith('fusion_then_semantic_gap_'))
  const bestFusionSave = Math.max(...fusionSem.map(r => r.saveUnion51), 0)
  const anyNegFhBreak = devRetest.some(d => d.policy !== 'baseline' && d.negFhUnavailable)
  const r5Gain = Math.max(
    ...devRetest.filter(d => d.policy !== 'baseline').map(d => d.deltaRecallAt5 ?? 0),
    Number.NEGATIVE_INFINITY
  )
  const semanticHurtDominates =
    semanticMax.hurtFullDevGoldWasRep > Math.max(2, semanticMax.saveUnion51)
  const fusionHurtDominates = fusionSem.some(
    r => r.saveUnion51 > 0 && r.hurtFullDevGoldWasRep > Math.max(2, r.saveUnion51)
  )

  let conclusion: CollapseRepDiag3fSummary['conclusion'] = 'veto_like_score_only'
  let conclusionReason = ''
  if (anyNegFhBreak) {
    conclusion = 'veto_like_score_only'
    conclusionReason = '至少一个反事实 negFH 增量 > +0.010，记为不可用'
  } else if (
    lexicalMax.saveUnion51 === 0 &&
    semanticMax.saveUnion51 > 0 &&
    !semanticHurtDominates &&
    !fusionHurtDominates &&
    r5Gain >= 0.005
  ) {
    conclusion = 'worth_fix_batch'
    conclusionReason = `语义贴合救回 ${semanticMax.saveUnion51}、误伤可控、R@5 净增 ≥0.005、negFH 未破`
  } else {
    conclusion = 'veto_like_score_only'
    conclusionReason =
      `词面救回 ${lexicalMax.saveUnion51}；语义救回 ${semanticMax.saveUnion51} 但全库误伤 ${semanticMax.hurtFullDevGoldWasRep}` +
      `；组合语义最大救回 ${bestFusionSave}；R@5 最大Δ=${r5Gain === Number.NEGATIVE_INFINITY ? 'n/a' : r5Gain.toFixed(4)}` +
      `；误伤主导或增益不足 → 与纯融合分优先一样否决`
  }

  const outDir = resolve(RAG_MS_RUNS_DIR, 'collapse-rep-diag-3f')
  mkdirSync(outDir, { recursive: true })
  const rowsPath = resolve(outDir, 'rows.jsonl')
  const summaryPath = resolve(outDir, 'summary.json')
  writeFileSync(rowsPath, caseRows.map(r => JSON.stringify(r)).join('\n') + '\n', 'utf8')

  const summary: CollapseRepDiag3fSummary = {
    kind: 'ag-opt-03-batch-3f-collapse-rep-clue-fit',
    understandMode: 'rules_parse_only',
    hostedLlmCalls: 0,
    queryEmbed: 'cache_prefer_buildClueEmbeddingText',
    still50: stillKeys.size,
    merge22: mergeKeys.size,
    unionCases: unionKeys.size,
    overlapStillAndMerge: [...unionKeys].filter(k => stillKeys.has(k) && mergeKeys.has(k)).length,
    rescueHurt,
    devRetest,
    publishedBaselineRef,
    samePathBaseline,
    conclusion,
    conclusionReason,
    rowsPath,
    summaryPath
  }
  writeFileSync(summaryPath, JSON.stringify(summary, null, 2) + '\n', 'utf8')
  return summary
}
