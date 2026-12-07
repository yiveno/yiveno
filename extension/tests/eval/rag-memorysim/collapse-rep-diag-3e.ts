/**
 * AG-OPT-03 Batch 3E：折叠代表 ≠ 金标只读诊断（开发集 · 规则 parse · 缓存向量）。
 * 母集：3C 并入启发式 22 + 3D 仍 collapse 吞没 50；不改生产规则、不调验证集/E3。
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
  filterKeywordMatchesBeforeCollapse,
  RECALL_COLLAPSE_BACKFILL_EXTRA,
  RECALL_RESULT_POOL_LIMIT
} from '@/core/recall/build-recall-result'
import {
  collapseRecallMatches,
  compareRecallDuplicateMembers
} from '@/core/recall/collapse-recall-duplicates'
import {
  itemCorroboratesContentTerms,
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
import type { RecallMatch } from '@/core/recall/recall-result'

import { loadLocalEnvFiles, resolveAccessToken, resolveApiBase } from './auth-env'
import { RAG_MS_FROZEN_DIR, RAG_MS_NOW_MS, RAG_MS_RUNS_DIR } from './constants'
import { createEmbedClient } from './embed-client'
import type { FrozenClue } from './types'
import type { HybridRankTrajRow } from './hybrid-rank-traj-diag'

/** 代表赢在哪一条比较规则。 */
export type RepWinRule =
  | 'score' // 融合分更高
  | 'note' // 同分：有附注
  | 'lastOpenedAt' // 同分：最近打开更晚
  | 'openCount' // 同分：打开次数更多
  | 'createdAt' // 同分：创建更晚
  | 'id' // 同分全平：id 字典序

/** 三类闭合分类。 */
export type CollapseRepClass =
  | 'rule_fixable' // 改代表选择规则能让金标当代表
  | 'needs_sibling_slot' // 金标只能以 siblings 身份再入池
  | 'irrecoverable' // 代表本身就是更好（或同等更好）答案

export type CollapseRepCaseRow = {
  clueId: string
  personaId: string
  stratum: FrozenClue['stratum']
  goldId: string
  /** 是否落在 3D 仍吞没 50 */
  inStill50: boolean
  /** 是否落在 3C 并入启发式 22 */
  inMerge22: boolean
  foldKind: 'bookmark' | 'excerpt' | 'singleton'
  groupSize: number
  soft2PositionRank: number | null
  collapseRank: number | null
  finalRank: number | null
  goldType: MemoryItem['type']
  repId: string
  repType: MemoryItem['type']
  goldScore: number
  repScore: number
  scoreDelta: number
  winRule: RepWinRule
  goldHasNote: boolean
  repHasNote: boolean
  goldLexical: number
  repLexical: number
  lexicalDelta: number
  goldSemantic: number
  repSemantic: number
  semanticDelta: number
  /** 反事实：仅比融合分，同分按 soft2 遭遇序 */
  scoreOnlyRepId: string
  scoreOnlySavesGold: boolean
  /** 反事实：soft2 组内首次遭遇即代表（不重排） */
  firstSeenRepId: string
  firstSeenSavesGold: boolean
  klass: CollapseRepClass
  klassReason: string
}

export type CollapseRepDiagSummary = {
  kind: 'ag-opt-03-batch-3e-collapse-rep-diag'
  understandMode: 'rules_parse_only'
  hostedLlmCalls: 0
  queryEmbed: 'cache_prefer_buildClueEmbeddingText'
  still50: number
  merge22: number
  unionCases: number
  overlapStillAndMerge: number
  classCountsStill50: Record<CollapseRepClass, number>
  classCountsMerge22: Record<CollapseRepClass, number>
  classCountsUnion: Record<CollapseRepClass, number>
  winRuleCountsStill50: Record<RepWinRule, number>
  winRuleCountsMerge22: Record<RepWinRule, number>
  typePairCountsStill50: Record<string, number>
  typePairCountsMerge22: Record<string, number>
  /** 纯融合分优先（同分→soft2 遭遇序）：在仍吞没 50 上救回 */
  scoreOnlySaveStill50: number
  /** 纯融合分优先：在并入 22 上救回 */
  scoreOnlySaveMerge22: number
  /** 纯融合分优先：全开发集「金标已是代表」的多员组上误伤 */
  scoreOnlyHurtGoldWasRep: number
  /** 首次遭遇即代表：仍吞没 50 救回 */
  firstSeenSaveStill50: number
  trajCheck: {
    still50FromRows: number
    merge22FromRows: number
    collapseLimit: number
  }
  rowsPath: string
  summaryPath: string
}

function emptyClassCounts(): Record<CollapseRepClass, number> {
  return { rule_fixable: 0, needs_sibling_slot: 0, irrecoverable: 0 }
}

function emptyWinRuleCounts(): Record<RepWinRule, number> {
  return { score: 0, note: 0, lastOpenedAt: 0, openCount: 0, createdAt: 0, id: 0 }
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

function hasNote(match: RecallMatch): boolean {
  return Boolean(match.item.clues.note?.trim())
}

function lastOpenedMs(match: RecallMatch): number {
  const raw = match.item.clues.lastOpenedAt
  if (!raw) return 0
  const parsed = Date.parse(raw)
  return Number.isFinite(parsed) ? parsed : 0
}

function openCountOf(match: RecallMatch): number {
  return match.item.clues.openCount ?? 0
}

function createdMs(match: RecallMatch): number {
  const parsed = Date.parse(match.item.createdAt)
  return Number.isFinite(parsed) ? parsed : 0
}

/** 判定代表相对金标赢在哪条规则（假设代表已由 compare 胜出）。 */
function winRuleOf(rep: RecallMatch, gold: RecallMatch): RepWinRule {
  if (rep.score !== gold.score) return 'score'
  if (Number(hasNote(rep)) !== Number(hasNote(gold))) return 'note'
  if (lastOpenedMs(rep) !== lastOpenedMs(gold)) return 'lastOpenedAt'
  if (openCountOf(rep) !== openCountOf(gold)) return 'openCount'
  if (createdMs(rep) !== createdMs(gold)) return 'createdAt'
  return 'id'
}

function compareScoreThenSoft2Order(
  a: RecallMatch,
  b: RecallMatch,
  soft2Index: Map<string, number>
): number {
  if (b.score !== a.score) return b.score - a.score
  const ai = soft2Index.get(a.item.id) ?? Number.MAX_SAFE_INTEGER
  const bi = soft2Index.get(b.item.id) ?? Number.MAX_SAFE_INTEGER
  if (ai !== bi) return ai - bi
  return a.item.id.localeCompare(b.item.id)
}

function pickBy(
  members: RecallMatch[],
  cmp: (a: RecallMatch, b: RecallMatch) => number
): RecallMatch {
  const sorted = [...members].sort(cmp)
  return sorted[0]!
}

function itemTypeLabel(type: MemoryItem['type']): 'bookmark' | 'excerpt' {
  return type === 'bookmark' ? 'bookmark' : 'excerpt'
}

function foldKindOf(item: MemoryItem): 'bookmark' | 'excerpt' | 'singleton' {
  return getMemoryFoldKey(item).kind
}

function classifyCase(input: {
  gold: RecallMatch
  rep: RecallMatch
  scoreOnlyRepId: string
  firstSeenRepId: string
  lexicalDelta: number
  semanticDelta: number
}): { klass: CollapseRepClass; klassReason: string } {
  const { gold, rep, scoreOnlyRepId, firstSeenRepId, lexicalDelta, semanticDelta } = input
  const goldId = gold.item.id

  // 当前金标已是代表（3C 并入母集里 3D 已救回的残差）
  if (rep.item.id === goldId) {
    return {
      klass: 'rule_fixable',
      klassReason: 'already_gold_is_representative'
    }
  }

  // 改规则可救：当前不是代表，但纯融合分优先或组内首次遭遇能让金标当代表
  if (scoreOnlyRepId === goldId || firstSeenRepId === goldId) {
    const via =
      scoreOnlyRepId === goldId && firstSeenRepId === goldId
        ? 'score_only+first_seen'
        : scoreOnlyRepId === goldId
          ? 'score_only'
          : 'first_seen'
    return {
      klass: 'rule_fixable',
      klassReason: `counterfactual_${via}_makes_gold_rep`
    }
  }

  // 金标在词面或语义上相对代表更贴线索 → 值得独立出路（siblings 再入池 / 命中计 siblings）
  if (lexicalDelta > 0 || semanticDelta > 0) {
    return {
      klass: 'needs_sibling_slot',
      klassReason:
        lexicalDelta > 0 && semanticDelta > 0
          ? 'gold_better_lexical_and_semantic'
          : lexicalDelta > 0
            ? 'gold_better_lexical'
            : 'gold_better_semantic'
    }
  }

  // 代表融合分更高且线索贴合不弱于金标 → 不可救（代表是更好/同等答案）
  return {
    klass: 'irrecoverable',
    klassReason:
      rep.score > gold.score
        ? 'rep_higher_fusion_and_not_worse_on_clue_fit'
        : 'rep_tie_or_edge_and_not_worse_on_clue_fit'
  }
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

export async function runCollapseRepDiag3e(): Promise<CollapseRepDiagSummary> {
  const scriptDir = dirname(fileURLToPath(import.meta.url))
  const extensionRoot = resolve(scriptDir, '../../..')
  const repoRoot = resolve(extensionRoot, '..')
  loadLocalEnvFiles(repoRoot, extensionRoot)
  const apiBase = resolveApiBase()
  const token = await resolveAccessToken(apiBase)
  const embed = createEmbedClient({ apiBase, accessToken: token })

  const rows3c = loadTrajRows('hybrid-rank-traj-3c')
  const rows3d = loadTrajRows('hybrid-rank-traj-3d')
  const byKey3d = new Map(rows3d.map(r => [`${r.clueId}::${r.goldId}`, r] as const))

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

  const clues = loadDevClues().filter(
    c =>
      c.targetId &&
      (c.stratum === 'exact' ||
        c.stratum === 'semi-vague' ||
        c.stratum === 'vague-associative' ||
        c.stratum === 'false-memory')
  )
  const clueById = new Map(clues.map(c => [c.id, c]))

  const neededPersonaIds = new Set<string>()
  for (const key of unionKeys) {
    const clueId = key.split('::')[0]!
    const clue = clueById.get(clueId)
    if (clue) neededPersonaIds.add(clue.personaId)
  }
  // 误伤扫描：需要全开发集 persona（金标已是代表的多员组）
  for (const c of clues) neededPersonaIds.add(c.personaId)

  const corpusByPersona = new Map<string, MemoryItem[]>()
  for (const personaId of neededPersonaIds) {
    const raw = loadCorpus(personaId)
    corpusByPersona.set(personaId, await withEmbeddings(raw, texts => embed.embedTexts(texts)))
  }

  const caseRows: CollapseRepCaseRow[] = []
  let scoreOnlyHurtGoldWasRep = 0
  let processed = 0

  for (const clue of clues) {
    processed += 1
    if (processed % 50 === 0 || processed === 1) {
      console.log(`[collapse-rep-3e] clue ${processed}/${clues.length}`)
    }
    const goldId = clue.targetId!
    const key = `${clue.id}::${goldId}`
    const corpus = corpusByPersona.get(clue.personaId)!
    const parsed = parseRecallClue(clue.clue, { nowMs: RAG_MS_NOW_MS })
    const embedText = buildClueEmbeddingText({ rawClue: clue.clue, parsed })
    const [queryVector] = await embed.embedTexts([embedText])
    const { soft2, filterClue } = buildSoft2({
      clue,
      corpus,
      queryVector: queryVector!
    })
    const soft2Index = new Map(soft2.map((m, i) => [m.item.id, i]))
    const members = collectGroupMembers(soft2, goldId)

    // 误伤：金标当前是代表，且组内 ≥2，纯融合分优先换成别人
    if (members && members.length >= 2) {
      const currentRep = pickBy(members, compareRecallDuplicateMembers)
      if (currentRep.item.id === goldId) {
        const scoreOnlyRep = pickBy(members, (a, b) => compareScoreThenSoft2Order(a, b, soft2Index))
        if (scoreOnlyRep.item.id !== goldId) {
          scoreOnlyHurtGoldWasRep += 1
        }
      }
    }

    if (!unionKeys.has(key)) continue
    if (!members || members.length === 0) {
      throw new Error(`collapse-rep-3e: soft2 找不到金标组 ${key}`)
    }

    const goldMatch = members.find(m => m.item.id === goldId)!
    const rep = pickBy(members, compareRecallDuplicateMembers)
    const scoreOnlyRep = pickBy(members, (a, b) => compareScoreThenSoft2Order(a, b, soft2Index))
    // 首次遭遇：soft2 遍历序中该键第一个成员
    const firstSeenRep = [...members].sort(
      (a, b) => (soft2Index.get(a.item.id) ?? 0) - (soft2Index.get(b.item.id) ?? 0)
    )[0]!

    const goldLexical = scoreMemoryItem(goldMatch.item, filterClue, {
      nowMs: RAG_MS_NOW_MS
    }).score
    const repLexical = scoreMemoryItem(rep.item, filterClue, { nowMs: RAG_MS_NOW_MS }).score
    const goldEmb = goldMatch.item.clues.embedding
    const repEmb = rep.item.clues.embedding
    const goldSemantic =
      Array.isArray(goldEmb) && goldEmb.length > 0 ? cosineSimilarity(queryVector!, goldEmb) : 0
    const repSemantic =
      Array.isArray(repEmb) && repEmb.length > 0 ? cosineSimilarity(queryVector!, repEmb) : 0

    const lexicalDelta = goldLexical - repLexical
    const semanticDelta = goldSemantic - repSemantic
    const goldAlreadyRep = rep.item.id === goldId
    // 金标已是代表时无「被并入决胜」；占位 id 便于 schema 稳定
    const winRule: RepWinRule = goldAlreadyRep ? 'id' : winRuleOf(rep, goldMatch)
    const { klass, klassReason } = classifyCase({
      gold: goldMatch,
      rep,
      scoreOnlyRepId: scoreOnlyRep.item.id,
      firstSeenRepId: firstSeenRep.item.id,
      lexicalDelta,
      semanticDelta
    })

    const traj = byKey3d.get(key)
    caseRows.push({
      clueId: clue.id,
      personaId: clue.personaId,
      stratum: clue.stratum,
      goldId,
      inStill50: stillKeys.has(key),
      inMerge22: mergeKeys.has(key),
      foldKind: foldKindOf(goldMatch.item),
      groupSize: members.length,
      soft2PositionRank: traj?.soft2PositionRank ?? soft2Index.get(goldId)! + 1,
      collapseRank: traj?.collapseRank ?? null,
      finalRank: traj?.finalRank ?? null,
      goldType: goldMatch.item.type,
      repId: rep.item.id,
      repType: rep.item.type,
      goldScore: goldMatch.score,
      repScore: rep.score,
      scoreDelta: goldMatch.score - rep.score,
      winRule,
      goldHasNote: hasNote(goldMatch),
      repHasNote: hasNote(rep),
      goldLexical,
      repLexical,
      lexicalDelta,
      goldSemantic,
      repSemantic,
      semanticDelta,
      scoreOnlyRepId: scoreOnlyRep.item.id,
      // 「救回」= 当前代表≠金标，且反事实后金标成为代表
      scoreOnlySavesGold: rep.item.id !== goldId && scoreOnlyRep.item.id === goldId,
      firstSeenRepId: firstSeenRep.item.id,
      firstSeenSavesGold: rep.item.id !== goldId && firstSeenRep.item.id === goldId,
      klass,
      klassReason
    })
  }

  embed.flushCache()

  if (caseRows.length !== unionKeys.size) {
    throw new Error(`collapse-rep-3e: 产出 ${caseRows.length} ≠ union ${unionKeys.size}`)
  }

  const classCountsStill50 = emptyClassCounts()
  const classCountsMerge22 = emptyClassCounts()
  const classCountsUnion = emptyClassCounts()
  const winRuleCountsStill50 = emptyWinRuleCounts()
  const winRuleCountsMerge22 = emptyWinRuleCounts()
  const typePairCountsStill50: Record<string, number> = {}
  const typePairCountsMerge22: Record<string, number> = {}
  let scoreOnlySaveStill50 = 0
  let scoreOnlySaveMerge22 = 0
  let firstSeenSaveStill50 = 0

  for (const row of caseRows) {
    classCountsUnion[row.klass] += 1
    const pair = `${itemTypeLabel(row.goldType)}→${itemTypeLabel(row.repType)}`
    if (row.inStill50) {
      classCountsStill50[row.klass] += 1
      if (row.repId !== row.goldId) {
        winRuleCountsStill50[row.winRule] += 1
      }
      typePairCountsStill50[pair] = (typePairCountsStill50[pair] ?? 0) + 1
      if (row.scoreOnlySavesGold) scoreOnlySaveStill50 += 1
      if (row.firstSeenSavesGold) firstSeenSaveStill50 += 1
    }
    if (row.inMerge22) {
      classCountsMerge22[row.klass] += 1
      if (row.repId !== row.goldId) {
        winRuleCountsMerge22[row.winRule] += 1
      }
      typePairCountsMerge22[pair] = (typePairCountsMerge22[pair] ?? 0) + 1
      if (row.scoreOnlySavesGold) scoreOnlySaveMerge22 += 1
    }
  }

  const sumStill =
    classCountsStill50.rule_fixable +
    classCountsStill50.needs_sibling_slot +
    classCountsStill50.irrecoverable
  const sumMerge =
    classCountsMerge22.rule_fixable +
    classCountsMerge22.needs_sibling_slot +
    classCountsMerge22.irrecoverable
  if (sumStill !== stillKeys.size) {
    throw new Error(`still50 分类和 ${sumStill} ≠ ${stillKeys.size}`)
  }
  if (sumMerge !== mergeKeys.size) {
    throw new Error(`merge22 分类和 ${sumMerge} ≠ ${mergeKeys.size}`)
  }

  const outDir = resolve(RAG_MS_RUNS_DIR, 'collapse-rep-diag-3e')
  mkdirSync(outDir, { recursive: true })
  const rowsPath = resolve(outDir, 'rows.jsonl')
  const summaryPath = resolve(outDir, 'summary.json')
  writeFileSync(rowsPath, caseRows.map(r => JSON.stringify(r)).join('\n') + '\n', 'utf8')

  const summary: CollapseRepDiagSummary = {
    kind: 'ag-opt-03-batch-3e-collapse-rep-diag',
    understandMode: 'rules_parse_only',
    hostedLlmCalls: 0,
    queryEmbed: 'cache_prefer_buildClueEmbeddingText',
    still50: stillKeys.size,
    merge22: mergeKeys.size,
    unionCases: unionKeys.size,
    overlapStillAndMerge: [...unionKeys].filter(k => stillKeys.has(k) && mergeKeys.has(k)).length,
    classCountsStill50,
    classCountsMerge22,
    classCountsUnion,
    winRuleCountsStill50,
    winRuleCountsMerge22,
    typePairCountsStill50,
    typePairCountsMerge22,
    scoreOnlySaveStill50,
    scoreOnlySaveMerge22,
    scoreOnlyHurtGoldWasRep,
    firstSeenSaveStill50,
    trajCheck: {
      still50FromRows: stillKeys.size,
      merge22FromRows: mergeKeys.size,
      collapseLimit: RECALL_RESULT_POOL_LIMIT + RECALL_COLLAPSE_BACKFILL_EXTRA
    },
    rowsPath,
    summaryPath
  }
  writeFileSync(summaryPath, JSON.stringify(summary, null, 2) + '\n', 'utf8')
  return summary
}
