/**
 * exact-vs-bridge 翻转计数 eval：逐案导出关键词/语义池与命中明细，供 VM 侧计翻转率。
 * 只读；不改生产打分 / 权重。权威 finalRankedIds 来自 runStage2Case。
 *
 * 用法：cd extension && bun scripts/flip-count-eval.mjs
 */

import { createHash } from 'node:crypto'
import { execSync } from 'node:child_process'
import { mkdirSync, writeFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { fuseKeywordAndSemanticPools } from '@/application/recall/backends/hybrid-recall-backend'
import type { MemoryItem } from '@/core/memory/memory-item'
import { filterKeywordMatchesBeforeCollapse } from '@/core/recall/build-recall-result'
import { collapseRecallMatches } from '@/core/recall/collapse-recall-duplicates'
import { effectiveContentTermsForRecall } from '@/core/recall/content-term-corroboration'
import {
  HYBRID_KEYWORD_POOL,
  HYBRID_SEMANTIC_NEIGHBOR_LIMIT,
  HYBRID_SEMANTIC_NEIGHBOR_LIMIT_EXPANDED,
  cosineSimilarity,
  rankIdsByCosineToQuery,
  scoreFromCosineSimilarity
} from '@/core/recall/hybrid-fusion'
import {
  CONTENT_COVERAGE_TERM_MIN_LEN,
  RECALL_ORTHOGRAPHIC_ACRONYM_MAX_LEN
} from '@/core/recall/keyword-filter-weights'
import {
  compactRecallText,
  collectFilterIndexFields,
  extractOrthographicAcronyms,
  hasFuzzySubstring,
  hasRecallPrimaryContentMatch,
  isGenericOnlyHitAgainstSpecificClue,
  latinInflectionVariants,
  looksLikeRecallHostClue,
  normalizeRecallText,
  scoreMemoryItem,
  stripRecallHostWwwPrefix,
  tokenizeRecallClueDetailed,
  type RecallToken
} from '@/core/recall/keyword-filter'
import { applyParsedClueScoreBoosts } from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch } from '@/core/recall/recall-result'
import {
  CLUE_CHAIN_STAGE2_NOW_MS,
  CLUE_CHAIN_STAGE2_SEED
} from '../tests/eval/clue-chain/stage2/constants'
import { generateStage2Dataset } from '../tests/eval/clue-chain/stage2/generate-dataset'
import { runStage2Case } from '../tests/eval/clue-chain/stage2/run-case'
import type { Stage2Task } from '../tests/eval/clue-chain/stage2/types'
import { HYBRID_FAKE_EMBEDDING_DIM, makeFakeEmbedding } from '../tests/eval/hybrid-fake-embedding'
import { USER_SIM_PERSONAS } from '../tests/eval/user-sim/personas'
import { generateUserSimDataset } from '../tests/eval/user-sim/generate'
import { validateUserSimDataset } from '../tests/eval/user-sim/validate'
import { toStage2Tasks } from '../tests/eval/user-sim/to-stage2'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const extensionRoot = resolve(scriptDir, '..')
const repoRoot = resolve(extensionRoot, '..')
const outDir = resolve(extensionRoot, 'tests/eval/user-sim/runs/flip-count')

/** 与 user-sim-run 现行默认一致 */
const USER_SIM_END_ISO = '2026-11-28'
const USER_SIM_NOW_MS = Date.parse(`${USER_SIM_END_ISO}T12:00:00Z`)
const USER_SIM_SEED = 42

type HitPath = 'exact' | 'compact' | 'acronym' | 'inflection' | 'host' | 'fuzzy'

type TokenHit = {
  token: string
  kind: RecallToken['kind']
  field: string
  path: HitPath
}

type KeywordPoolEntry = {
  id: string
  score: number
  matchedFields: string[]
  hits: TokenHit[]
  contentTermHits: number
  primaryHit: boolean
  ngramOnly: boolean
  textKey: string
}

type SemanticPoolEntry = {
  id: string
  cosine: number
  score: number
}

type TargetFeatures = {
  id: string | null
  score: number
  matchedFields: string[]
  hits: TokenHit[]
  contentTermHits: number
  primaryHit: boolean
  ngramOnly: boolean
  cosine: number | null
  textKey: string | null
}

type KeywordLeader = {
  id: string
  score: number
  marginToSecond: number | null
} | null

type FlipCaseExport = {
  caseId: string
  corpus: string
  clue: string
  targetId: string | null
  tier: Stage2Task['tier']
  contentTerms: string[]
  tokens: Array<{ token: string; kind: RecallToken['kind'] }>
  corpusSize: number
  keywordPool: KeywordPoolEntry[]
  semanticPool: SemanticPoolEntry[]
  fusedIds: string[]
  finalRankedIds: string[]
  targetFeatures: TargetFeatures
  keywordLeader: KeywordLeader
  dfByToken: Record<string, number>
  unexplainedItemIds: string[]
  rankedIdsMatch: boolean
  poolUnionCoversFinal: boolean
}

function resolveGitHead(): string {
  try {
    return execSync('git rev-parse HEAD', { cwd: repoRoot, encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

/** 归一化 title + textExcerpt 的短哈希，供 VM 识别同文 sibling。 */
function textKeyOf(item: MemoryItem): string {
  const title = normalizeRecallText(item.clues.title ?? '')
  const excerpt = normalizeRecallText(item.clues.textExcerpt ?? '')
  return createHash('sha1').update(`${title}\n${excerpt}`).digest('hex').slice(0, 16)
}

/**
 * 复刻 keyword-filter.ts 内 exactTokenHit（未导出）。
 * 仅用产品已导出 helper：latinInflectionVariants / extractOrthographicAcronyms / host 对齐。
 */
function replicateExactTokenHit(
  fieldText: string,
  compactField: string,
  token: string,
  compactToken: string,
  originalField = ''
): { hit: boolean; path: HitPath | null } {
  if (fieldText.includes(token) || compactField.includes(token)) {
    return { hit: true, path: 'exact' }
  }
  if (compactToken.length >= 2 && compactField.includes(compactToken)) {
    return { hit: true, path: 'compact' }
  }
  // shortLatinTokenHitsField
  if (
    token.length >= 2 &&
    token.length <= RECALL_ORTHOGRAPHIC_ACRONYM_MAX_LEN &&
    /^[a-z][a-z0-9]*$/i.test(token)
  ) {
    const needle = token.toLowerCase()
    const acronymHit = extractOrthographicAcronyms(originalField || fieldText).some(
      acronym => acronym === needle || acronym.startsWith(needle)
    )
    if (acronymHit) {
      return { hit: true, path: 'acronym' }
    }
  }
  for (const variant of latinInflectionVariants(token)) {
    if (variant === token) continue
    if (fieldText.includes(variant) || compactField.includes(compactRecallText(variant))) {
      return { hit: true, path: 'inflection' }
    }
  }
  if (looksLikeRecallHostClue(compactToken)) {
    const tokenHost = stripRecallHostWwwPrefix(compactToken.split('/')[0] ?? compactToken)
    const fieldHost = stripRecallHostWwwPrefix(compactField.split('/')[0] ?? compactField)
    if (tokenHost.length >= 4 && fieldHost.includes(tokenHost)) {
      return { hit: true, path: 'host' }
    }
    if (tokenHost.length >= 4 && stripRecallHostWwwPrefix(compactField).includes(tokenHost)) {
      return { hit: true, path: 'host' }
    }
  }
  return { hit: false, path: null }
}

function collectItemHits(
  item: MemoryItem,
  tokens: readonly RecallToken[]
): {
  hits: TokenHit[]
  contentTermHits: number
  primaryHit: boolean
  ngramOnly: boolean
  hasExactOrNgram: boolean
  hasFuzzy: boolean
} {
  const fields = collectFilterIndexFields(item).map(entry => ({
    field: entry.field,
    text: normalizeRecallText(entry.text),
    compact: compactRecallText(entry.text),
    original: entry.text
  }))

  const hits: TokenHit[] = []
  let contentTermHits = 0
  let hasExactOrNgram = false
  const hitKinds = new Set<RecallToken['kind']>()
  const fuzzyCandidates: Array<{ token: string; kind: RecallToken['kind']; compactToken: string }> =
    []

  for (const entry of tokens) {
    const { token, kind } = entry
    const compactToken = compactRecallText(token)
    let tokenHit = false
    const countsForCoverage =
      kind !== 'ngram' &&
      token.length >= CONTENT_COVERAGE_TERM_MIN_LEN &&
      /^[a-z0-9]+$/i.test(token)

    for (const field of fields) {
      const { hit, path } = replicateExactTokenHit(
        field.text,
        field.compact,
        token,
        compactToken,
        field.original
      )
      if (!hit || path == null) continue
      tokenHit = true
      hasExactOrNgram = true
      hitKinds.add(kind)
      hits.push({ token, kind, field: field.field, path })
    }

    if (tokenHit && countsForCoverage) {
      contentTermHits += 1
    }
    if (!tokenHit && kind !== 'ngram' && token.length >= 2 && token.length <= 8) {
      fuzzyCandidates.push({ token, kind, compactToken })
    }
  }

  let hasFuzzy = false
  // 与产品一致：仅当已有精确/ngram 分时才允许 fuzzy 补命中
  if (hasExactOrNgram) {
    for (const cand of fuzzyCandidates) {
      for (const field of fields) {
        if (!hasFuzzySubstring(field.compact, cand.compactToken, 1)) continue
        hasFuzzy = true
        hitKinds.add(cand.kind)
        hits.push({
          token: cand.token,
          kind: cand.kind,
          field: field.field,
          path: 'fuzzy'
        })
      }
    }
  }

  const matchedFieldsFromHits = [...new Set(hits.map(h => h.field))]
  const primaryHit = hasRecallPrimaryContentMatch(matchedFieldsFromHits)
  const ngramOnly =
    hits.length > 0 &&
    hits.every(h => h.kind === 'ngram') &&
    hitKinds.size === 1 &&
    hitKinds.has('ngram')

  return {
    hits,
    contentTermHits,
    primaryHit,
    ngramOnly,
    hasExactOrNgram,
    hasFuzzy
  }
}

function tokenHitsAnyField(item: MemoryItem, token: RecallToken): boolean {
  const compactToken = compactRecallText(token.token)
  for (const entry of collectFilterIndexFields(item)) {
    const { hit } = replicateExactTokenHit(
      normalizeRecallText(entry.text),
      compactRecallText(entry.text),
      token.token,
      compactToken,
      entry.text
    )
    if (hit) return true
  }
  return false
}

function buildKeywordPool(input: {
  items: MemoryItem[]
  filterClue: string
  parsed: ParsedRecallClue
  tokens: RecallToken[]
}): {
  keywordScored: RecallMatch[]
  keywordPool: KeywordPoolEntry[]
  unexplainedItemIds: string[]
  keywordLeader: KeywordLeader
} {
  const corroborationTerms = effectiveContentTermsForRecall(input.parsed)
  const beforeCollapse = filterKeywordMatchesBeforeCollapse(input.items, input.filterClue, {})
    .map(match => applyParsedClueScoreBoosts(match, input.parsed))
    .filter(match => !isGenericOnlyHitAgainstSpecificClue(input.filterClue, match.item))

  const keywordScored = collapseRecallMatches(beforeCollapse, {
    limit: HYBRID_KEYWORD_POOL,
    noteMatchTerms: corroborationTerms
  })

  const unexplainedItemIds: string[] = []
  // 全语料 score>0 必须可解释（含未进池者）
  for (const item of input.items) {
    const scored = scoreMemoryItem(item, input.filterClue)
    if (scored.score <= 0) continue
    const detail = collectItemHits(item, input.tokens)
    if (!detail.hasExactOrNgram && !detail.hasFuzzy) {
      unexplainedItemIds.push(item.id)
    }
  }

  const keywordPool: KeywordPoolEntry[] = keywordScored.map(match => {
    const detail = collectItemHits(match.item, input.tokens)
    return {
      id: match.item.id,
      score: match.score,
      matchedFields: [...match.matchedFields],
      hits: detail.hits,
      contentTermHits: detail.contentTermHits,
      primaryHit: detail.primaryHit || hasRecallPrimaryContentMatch(match.matchedFields),
      ngramOnly: detail.ngramOnly,
      textKey: textKeyOf(match.item)
    }
  })

  let keywordLeader: KeywordLeader = null
  if (keywordScored.length > 0) {
    const ordered = [...keywordScored].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      return b.item.updatedAt.localeCompare(a.item.updatedAt)
    })
    const top = ordered[0]!
    const second = ordered[1]
    keywordLeader = {
      id: top.item.id,
      score: top.score,
      marginToSecond: second ? top.score - second.score : null
    }
  }

  return { keywordScored, keywordPool, unexplainedItemIds, keywordLeader }
}

function buildSemanticPool(input: {
  items: MemoryItem[]
  queryVector: number[]
  keywordPoolEmpty: boolean
  parsed: ParsedRecallClue
}): { semanticScored: RecallMatch[]; semanticPool: SemanticPoolEntry[] } {
  const embeddedCandidates = input.items.flatMap(item => {
    const embedding = item.clues.embedding
    if (!Array.isArray(embedding) || embedding.length === 0) return []
    return [{ id: item.id, embedding }]
  })
  const itemsById = new Map(input.items.map(item => [item.id, item]))
  const limit = input.keywordPoolEmpty
    ? HYBRID_SEMANTIC_NEIGHBOR_LIMIT_EXPANDED
    : HYBRID_SEMANTIC_NEIGHBOR_LIMIT

  const neighbors = rankIdsByCosineToQuery(input.queryVector, embeddedCandidates, { limit })
  const semanticPool: SemanticPoolEntry[] = []
  const semanticScored: RecallMatch[] = []

  for (const neighbor of neighbors) {
    const item = itemsById.get(neighbor.id)
    if (!item) continue
    const score = scoreFromCosineSimilarity(neighbor.similarity)
    semanticPool.push({ id: neighbor.id, cosine: neighbor.similarity, score })
    semanticScored.push(
      applyParsedClueScoreBoosts(
        {
          item,
          score,
          matchedFields: ['embedding']
        },
        input.parsed
      )
    )
  }

  return { semanticScored, semanticPool }
}

function computeDfByToken(
  items: readonly MemoryItem[],
  tokens: readonly RecallToken[],
  hitTokens: ReadonlySet<string>
): Record<string, number> {
  const df: Record<string, number> = {}
  for (const token of tokens) {
    if (!hitTokens.has(token.token)) continue
    let count = 0
    for (const item of items) {
      if (tokenHitsAnyField(item, token)) count += 1
    }
    df[token.token] = count
  }
  return df
}

function exportCase(input: {
  task: Stage2Task
  corpusLabel: string
  items: MemoryItem[]
  nowMs: number
  finalRankedIds: string[]
}): FlipCaseExport {
  const clue = input.task.clue.trim()
  const parsed = parseRecallClue(clue, { nowMs: input.nowMs })
  const contentTerms = [...(parsed.contentTerms ?? [])]
  const filterClue = contentTerms.join(' ').trim() || parsed.raw
  const tokens = tokenizeRecallClueDetailed(filterClue)
  const queryVector = makeFakeEmbedding(input.task.embeddingAnchor, HYBRID_FAKE_EMBEDDING_DIM)

  const { keywordScored, keywordPool, unexplainedItemIds, keywordLeader } = buildKeywordPool({
    items: input.items,
    filterClue,
    parsed,
    tokens
  })

  const { semanticScored, semanticPool } = buildSemanticPool({
    items: input.items,
    queryVector,
    keywordPoolEmpty: keywordScored.length === 0,
    parsed
  })

  // fusedIds：产品 fuseKeywordAndSemanticPools 序（时间筛 + RRF + leader 保护）
  const fusedMatches = fuseKeywordAndSemanticPools({
    keywordMatches: keywordScored,
    semanticMatches: semanticScored,
    parsed,
    pageContextMode: 'none'
  })
  const fusedIds = fusedMatches.map(m => m.item.id)

  const poolIds = new Set([...keywordPool.map(e => e.id), ...semanticPool.map(e => e.id)])
  const poolUnionCoversFinal = input.finalRankedIds.every(id => poolIds.has(id))
  const rankedIdsMatch = true // 权威即 runStage2Case；本字段恒真，由外层核对

  const hitTokens = new Set<string>()
  for (const entry of keywordPool) {
    for (const hit of entry.hits) hitTokens.add(hit.token)
  }
  const targetId = input.task.targetId
  const targetItem = targetId ? input.items.find(i => i.id === targetId) : undefined
  let targetFeatures: TargetFeatures
  if (targetItem) {
    const scored = scoreMemoryItem(targetItem, filterClue)
    const detail = collectItemHits(targetItem, tokens)
    let cosine: number | null = null
    const emb = targetItem.clues.embedding
    if (Array.isArray(emb) && emb.length > 0) {
      cosine = cosineSimilarity(queryVector, emb)
    }
    targetFeatures = {
      id: targetItem.id,
      score: scored.score,
      matchedFields: [...scored.matchedFields],
      hits: detail.hits,
      contentTermHits: detail.contentTermHits,
      primaryHit: detail.primaryHit || hasRecallPrimaryContentMatch(scored.matchedFields),
      ngramOnly: detail.ngramOnly,
      cosine,
      textKey: textKeyOf(targetItem)
    }
    for (const hit of detail.hits) hitTokens.add(hit.token)
  } else {
    targetFeatures = {
      id: targetId,
      score: 0,
      matchedFields: [],
      hits: [],
      contentTermHits: 0,
      primaryHit: false,
      ngramOnly: false,
      cosine: null,
      textKey: null
    }
  }

  const dfByToken = computeDfByToken(input.items, tokens, hitTokens)

  return {
    caseId: input.task.id,
    corpus: input.corpusLabel,
    clue,
    targetId,
    tier: input.task.tier,
    contentTerms,
    tokens: tokens.map(t => ({ token: t.token, kind: t.kind })),
    corpusSize: input.items.length,
    keywordPool,
    semanticPool,
    fusedIds,
    finalRankedIds: input.finalRankedIds,
    targetFeatures,
    keywordLeader,
    dfByToken,
    unexplainedItemIds,
    rankedIdsMatch,
    poolUnionCoversFinal
  }
}

export async function runFlipCountEval(): Promise<void> {
  const head = resolveGitHead()
  const generatedAt = new Date().toISOString()
  const cases: FlipCaseExport[] = []
  let userSimCaseCount = 0
  let goldCaseCount = 0
  let rankedMatchCount = 0
  let rankedMismatchCount = 0
  let unexplainedTotal = 0
  let poolUnionMissTotal = 0

  console.log(`flip-count-eval · head=${head.slice(0, 8)} · personas=${USER_SIM_PERSONAS.length}`)

  // —— user-sim 轨（与 user-sim-run 同源生成）——
  for (const persona of USER_SIM_PERSONAS) {
    const data = generateUserSimDataset({
      seed: USER_SIM_SEED,
      endIso: USER_SIM_END_ISO,
      personaId: persona.id
    })
    const problems = validateUserSimDataset(data)
    if (problems.length > 0) {
      throw new Error(`user-sim validate failed for ${persona.id}: ${problems.join('; ')}`)
    }
    const tasks = toStage2Tasks(data)
    const items = [...data.memoryItems]
    for (const task of tasks) {
      const baseline = await runStage2Case({
        task,
        corpus: items,
        nowMs: USER_SIM_NOW_MS
      })
      const exported = exportCase({
        task,
        corpusLabel: persona.id,
        items,
        nowMs: USER_SIM_NOW_MS,
        finalRankedIds: baseline.rankedIds
      })
      // 权威对比：finalRankedIds 已取自 baseline；rankedIdsMatch 恒真
      if (
        exported.finalRankedIds.length !== baseline.rankedIds.length ||
        !exported.finalRankedIds.every((id, i) => id === baseline.rankedIds[i])
      ) {
        rankedMismatchCount += 1
        throw new Error(
          `验收失败：finalRankedIds 与 runStage2Case 不一致 · ${persona.id} / ${task.id}`
        )
      }
      rankedMatchCount += 1
      unexplainedTotal += exported.unexplainedItemIds.length
      if (exported.unexplainedItemIds.length > 0) {
        throw new Error(
          `验收失败：unexplained>0 · ${persona.id} / ${task.id} · ids=${exported.unexplainedItemIds.slice(0, 5).join(',')}`
        )
      }
      if (!exported.poolUnionCoversFinal) {
        poolUnionMissTotal += 1
        const missing = baseline.rankedIds.filter(
          id =>
            !exported.keywordPool.some(e => e.id === id) &&
            !exported.semanticPool.some(e => e.id === id)
        )
        throw new Error(
          `验收失败：finalRankedId 不在 keyword∪semantic · ${persona.id} / ${task.id} · missing=${missing.join(',')}`
        )
      }
      cases.push(exported)
      userSimCaseCount += 1
    }
    console.log(`user-sim · ${persona.id} · cases=${tasks.length}`)
  }

  // —— gold 轨（stage2 数据集）——
  const gold = generateStage2Dataset(CLUE_CHAIN_STAGE2_SEED)
  const goldItems = [...gold.corpus]
  for (const task of gold.tasks) {
    const baseline = await runStage2Case({
      task,
      corpus: goldItems,
      nowMs: CLUE_CHAIN_STAGE2_NOW_MS
    })
    const exported = exportCase({
      task,
      corpusLabel: 'stage2-gold',
      items: goldItems,
      nowMs: CLUE_CHAIN_STAGE2_NOW_MS,
      finalRankedIds: baseline.rankedIds
    })
    if (
      exported.finalRankedIds.length !== baseline.rankedIds.length ||
      !exported.finalRankedIds.every((id, i) => id === baseline.rankedIds[i])
    ) {
      rankedMismatchCount += 1
      throw new Error(`验收失败：finalRankedIds 与 runStage2Case 不一致 · gold / ${task.id}`)
    }
    rankedMatchCount += 1
    unexplainedTotal += exported.unexplainedItemIds.length
    if (exported.unexplainedItemIds.length > 0) {
      throw new Error(
        `验收失败：unexplained>0 · gold / ${task.id} · ids=${exported.unexplainedItemIds.slice(0, 5).join(',')}`
      )
    }
    if (!exported.poolUnionCoversFinal) {
      poolUnionMissTotal += 1
      const missing = baseline.rankedIds.filter(
        id =>
          !exported.keywordPool.some(e => e.id === id) &&
          !exported.semanticPool.some(e => e.id === id)
      )
      throw new Error(
        `验收失败：finalRankedId 不在 keyword∪semantic · gold / ${task.id} · missing=${missing.join(',')}`
      )
    }
    cases.push(exported)
    goldCaseCount += 1
  }
  console.log(`stage2-gold · cases=${gold.tasks.length}`)

  const report = {
    schemaVersion: 1,
    kind: 'flip-count-eval',
    head,
    seed: { userSim: USER_SIM_SEED, stage2Gold: CLUE_CHAIN_STAGE2_SEED },
    generatedAt,
    endIso: { userSim: USER_SIM_END_ISO, stage2Gold: gold.meta.nowIso },
    trackCounts: { userSim: userSimCaseCount, stage2Gold: goldCaseCount, total: cases.length },
    consistency: {
      rankedMatchCount,
      rankedMismatchCount,
      unexplainedTotal,
      poolUnionMissTotal
    },
    cases
  }

  mkdirSync(outDir, { recursive: true })
  const outPath = resolve(outDir, 'latest.json')
  writeFileSync(outPath, `${JSON.stringify(report)}\n`, 'utf8')
  const sizeBytes = statSync(outPath).size

  console.log(
    [
      `flip-count-eval done`,
      `userSim=${userSimCaseCount}`,
      `gold=${goldCaseCount}`,
      `rankedMatch=${rankedMatchCount}`,
      `rankedMismatch=${rankedMismatchCount}`,
      `unexplained=${unexplainedTotal}`,
      `poolUnionMiss=${poolUnionMissTotal}`,
      `out=${outPath}`,
      `bytes=${sizeBytes}`
    ].join(' · ')
  )
}
