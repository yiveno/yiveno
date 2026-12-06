/**
 * AG-OPT-03 Batch 3A：yiveno_current 候选阶段诊断（开发集 · 规则 parse · 零 hosted LLM）。
 * 复刻 listForKeywordRecall 倒排/合并决策 + 评分/佐证门；finalRank 走关键词折叠池序。
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

import {
  RECALL_FALLBACK_SCAN_LIMIT,
  RECALL_SCAN_LIMIT
} from '@/application/recall/backends/recall-scan-limit'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  filterMatchesByContentTermCorroboration,
  retrievalContentTerms
} from '@/core/recall/content-term-corroboration'
import {
  extractDocumentIndexTokens,
  filterItemsByPostingLookupTokens,
  pickPostingLookupTokens
} from '@/core/recall/extract-document-index-tokens'
import { filterMemoryItemsByKeyword, scoreMemoryItem } from '@/core/recall/keyword-filter'
import { KEYWORD_INDEX_CANDIDATE_ID_CAP } from '@/infrastructure/indexeddb/constants'
import { RECALL_MIN_MATCH_SCORE } from '@/core/recall/keyword-filter-weights'
import {
  buildFilterClueFromParsed,
  pickPostingLookupTokensFromParsed,
  shouldRecallByConstraintNeighborhood
} from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { RAG_MS_FROZEN_DIR, RAG_MS_NOW_MS, RAG_MS_RUNS_DIR, type RagMsStratum } from './constants'
import { sha256Text, stableStringify } from './hash-util'
import type { FrozenClue } from './types'
import { USER_SIM_PERSONAS } from '../user-sim/personas'

export type CandidateStageRow = {
  clueId: string
  personaId: string
  stratum: RagMsStratum
  sourceQueryType: FrozenClue['sourceQueryType']
  goldId: string | null
  goldType: 'bookmark' | 'text_excerpt' | 'unknown' | null
  /** 金标文档倒排 token 与查询 lookup token 有交 */
  postingHit: boolean | null
  /** 金标落在倒排关键词命中基池（merge 前） */
  invertedPool: boolean | null
  /** 金标落在 listForKeywordRecall 最终 merged 候选 */
  mergedCandidate: boolean | null
  probeSource: 'inverted' | 'scan' | 'constraint_scan' | null
  keywordScore: number | null
  keywordScoreReach10: boolean | null
  corroborationPass: boolean | null
  /** 关键词折叠池内 1-based 名次；未入池 → null */
  finalRank: number | null
  /** 候选未入池细因（正例且金标未进 merged） */
  missReason:
    | null
    | 'no_gold'
    | 'constraint_scan'
    | 'not_in_inverted_base'
    | 'score_gate'
    | 'corroboration_gate'
    | 'other'
}

export type Batch3CoverableCounts = {
  /** 正例失败口径下的「候选未入池」 */
  candidateMissTotal: number
  byGoldType: { bookmark: number; text_excerpt: number; unknown: number }
  /** 书签 + inverted 锁定 + 未入 merged + 非评分/佐证先行 */
  batch3Coverable: number
  batch3CoverableShareOfCandidateMiss: number | null
  /** 评分/佐证先行（即使入池也会被交付层滤） */
  filteredByScoreOrCorroborationFirst: number
  falseMemoryUnrescued: number
}

export type CandidateStageSummary = {
  kind: 'ag-opt-03-batch-3a-candidate-stage'
  understandMode: 'rules_parse_only'
  hostedLlmCalls: 0
  positiveDiagnosed: number
  falseMemoryDiagnosed: number
  candidateMiss: Batch3CoverableCounts
  missReasonBreakdown: Record<string, number>
  recommendation3b: string
  rowsPath: string
  summaryPath: string
}

function mergeExcerptsAfterBase(
  baseItems: MemoryItem[],
  corpus: MemoryItem[],
  limit: number
): MemoryItem[] {
  const excerpts = corpus
    .filter(i => i.type === 'text_excerpt' && !i.deletedAt)
    .slice(0, RECALL_FALLBACK_SCAN_LIMIT)
  if (excerpts.length === 0) return baseItems
  const seen = new Set(baseItems.map(i => i.id))
  const merged = [...baseItems]
  for (const excerpt of excerpts) {
    if (merged.length >= limit) break
    if (seen.has(excerpt.id)) continue
    merged.push(excerpt)
    seen.add(excerpt.id)
  }
  return merged
}

function listConstraintNeighborhood(corpus: MemoryItem[], limit: number): MemoryItem[] {
  const alive = corpus.filter(i => !i.deletedAt)
  const bookmarks = alive.filter(i => i.type === 'bookmark').slice(0, Math.floor(limit / 2))
  const excerptLimit = Math.max(0, limit - bookmarks.length)
  const excerpts = alive.filter(i => i.type === 'text_excerpt').slice(0, excerptLimit)
  if (bookmarks.length + excerpts.length < limit) {
    const seen = new Set(bookmarks.map(i => i.id))
    const extras = alive
      .filter(i => i.type === 'bookmark' && !seen.has(i.id))
      .slice(0, limit - bookmarks.length - excerpts.length)
    return [...bookmarks, ...extras, ...excerpts].slice(0, limit)
  }
  return [...bookmarks, ...excerpts].slice(0, limit)
}

/** 与 eval-memory-item-service 同决策树，并暴露基池。 */
function listForKeywordRecallDiag(
  corpus: MemoryItem[],
  rawClue: string,
  parsed: ReturnType<typeof parseRecallClue>
): {
  items: MemoryItem[]
  source: 'inverted' | 'scan' | 'constraint_scan'
  invertedBaseIds: Set<string>
} {
  const limit = RECALL_SCAN_LIMIT
  const alive = corpus.filter(i => !i.deletedAt)
  if (shouldRecallByConstraintNeighborhood(parsed)) {
    return {
      items: listConstraintNeighborhood(alive, limit),
      source: 'constraint_scan',
      invertedBaseIds: new Set()
    }
  }
  // Batch 3B：content posting 有命中才并入 objectType 扩池；否则 scan（防类型词单独锁倒排）
  const filterClue = buildFilterClueFromParsed(parsed) || rawClue
  const postingCap = Math.min(limit, KEYWORD_INDEX_CANDIDATE_ID_CAP)
  const contentBase = filterItemsByPostingLookupTokens(
    alive,
    pickPostingLookupTokens(filterClue),
    postingCap
  )
  if (contentBase.length > 0) {
    const expanded = filterItemsByPostingLookupTokens(
      alive,
      pickPostingLookupTokensFromParsed(parsed),
      postingCap
    )
    const base = expanded.length > 0 ? expanded : contentBase
    const items = mergeExcerptsAfterBase(base, alive, limit)
    return {
      items,
      source: 'inverted',
      invertedBaseIds: new Set(base.map(i => i.id))
    }
  }
  const items = mergeExcerptsAfterBase(alive, alive, RECALL_FALLBACK_SCAN_LIMIT)
  return {
    items: items.slice(0, RECALL_FALLBACK_SCAN_LIMIT),
    source: 'scan',
    invertedBaseIds: new Set()
  }
}

function diagnosePositive(input: {
  clue: FrozenClue
  gold: MemoryItem | null
  corpus: MemoryItem[]
}): CandidateStageRow {
  const { clue, gold, corpus } = input
  const parsed = parseRecallClue(clue.clue, { nowMs: RAG_MS_NOW_MS })
  const filterClue = buildFilterClueFromParsed(parsed) || clue.clue
  const postingTokens = pickPostingLookupTokensFromParsed(parsed)
  const listed = listForKeywordRecallDiag(corpus, clue.clue, parsed)
  const contentTerms = retrievalContentTerms(parsed)

  if (!gold || !clue.targetId) {
    return {
      clueId: clue.id,
      personaId: clue.personaId,
      stratum: clue.stratum,
      sourceQueryType: clue.sourceQueryType,
      goldId: clue.targetId,
      goldType: null,
      postingHit: null,
      invertedPool: null,
      mergedCandidate: null,
      probeSource: listed.source,
      keywordScore: null,
      keywordScoreReach10: null,
      corroborationPass: null,
      finalRank: null,
      missReason: 'no_gold'
    }
  }

  const goldType = gold.type === 'bookmark' || gold.type === 'text_excerpt' ? gold.type : 'unknown'
  const postingHit = (() => {
    const docTokens = new Set(extractDocumentIndexTokens(gold))
    return postingTokens.some(t => docTokens.has(t))
  })()
  const invertedPool = listed.source === 'inverted' ? listed.invertedBaseIds.has(gold.id) : null
  const mergedCandidate = listed.items.some(i => i.id === gold.id)
  // 精排分仍按 content-only filterClue（与生产 orchestrate 一致）
  const scored = scoreMemoryItem(gold, filterClue, { nowMs: RAG_MS_NOW_MS })
  const keywordScore = scored.score
  const keywordScoreReach10 = keywordScore >= RECALL_MIN_MATCH_SCORE
  const corroborationPass =
    filterMatchesByContentTermCorroboration(
      [{ item: gold, score: Math.max(keywordScore, 1), matchedFields: scored.matchedFields }],
      contentTerms
    ).length > 0

  // finalRank：在 merged 上按精排词面折叠序
  let finalRank: number | null = null
  if (mergedCandidate) {
    const ranked = filterMemoryItemsByKeyword(listed.items, filterClue, {
      limit: listed.items.length,
      nowMs: RAG_MS_NOW_MS,
      minScore: 0
    })
    const idx = ranked.findIndex(m => m.item.id === gold.id)
    finalRank = idx >= 0 ? idx + 1 : null
  }

  let missReason: CandidateStageRow['missReason'] = null
  if (!mergedCandidate) {
    if (listed.source === 'constraint_scan') {
      missReason = 'constraint_scan'
    } else if (listed.source === 'inverted' && invertedPool === false) {
      // 结构主因：倒排锁定后金标不在基池；评分/佐证是否先行由 coverable 谓词另判
      missReason = 'not_in_inverted_base'
    } else if (!keywordScoreReach10) {
      missReason = 'score_gate'
    } else if (!corroborationPass) {
      missReason = 'corroboration_gate'
    } else {
      missReason = 'other'
    }
  }

  return {
    clueId: clue.id,
    personaId: clue.personaId,
    stratum: clue.stratum,
    sourceQueryType: clue.sourceQueryType,
    goldId: gold.id,
    goldType,
    postingHit,
    invertedPool,
    mergedCandidate,
    probeSource: listed.source,
    keywordScore,
    keywordScoreReach10,
    corroborationPass,
    finalRank,
    missReason
  }
}

/** Batch 3 可覆盖：书签 + inverted 锁定 + 未入 merged + 非评分/佐证先行。 */
export function isBatch3Coverable(row: CandidateStageRow): boolean {
  return (
    row.goldType === 'bookmark' &&
    row.probeSource === 'inverted' &&
    row.mergedCandidate === false &&
    row.missReason === 'not_in_inverted_base' &&
    row.keywordScoreReach10 === true &&
    row.corroborationPass === true
  )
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

function build3bRecommendation(coverable: number, missTotal: number): string {
  const share = missTotal > 0 ? coverable / missTotal : 0
  const pct = (share * 100).toFixed(1)
  // 门槛：可覆盖占「候选未入池」<15% → 不建议做向量保底；≥15% 才值得在 eval flag 下验证
  if (missTotal === 0) {
    return '开发集无「候选未入池」正例；不建议做向量保底（无残差可打）。'
  }
  if (share < 0.15) {
    return `Batch 3 可覆盖子集仅 ${coverable}/${missTotal}=${pct}%（<15% 门槛）。不建议做向量保底；主残差不在「倒排锁定后书签未入 merged」。`
  }
  return `Batch 3 可覆盖子集 ${coverable}/${missTotal}=${pct}%（≥15%）。3B 仅可在 eval flag 下验证：倒排锁定时对书签补语义近邻入池（不改生产默认；须同时量交付层硬佐证是否再滤掉回收候选）。`
}

export function runCandidateStageDiagOnDev(input?: { outDir?: string }): {
  rows: CandidateStageRow[]
  summary: CandidateStageSummary
} {
  const outDir = input?.outDir ?? resolve(RAG_MS_RUNS_DIR, 'candidate-stage-diag-2026-12-07')
  mkdirSync(outDir, { recursive: true })

  const clues = loadDevClues()
  const corpusByPersona = new Map<string, MemoryItem[]>()
  for (const p of USER_SIM_PERSONAS) {
    corpusByPersona.set(p.id, loadCorpus(p.id))
  }

  const rows: CandidateStageRow[] = []
  let falseMemoryUnrescued = 0

  for (const clue of clues) {
    const corpus = corpusByPersona.get(clue.personaId) ?? []
    if (clue.stratum === 'negative') continue

    if (clue.stratum === 'false-memory') {
      // 错误记忆：只计「未救援」粗口径（规则 parse 下金标未进 merged 或 finalRank>5）
      const goldId = clue.falseMemory?.sourceTargetId ?? clue.targetId
      const gold = goldId ? (corpus.find(i => i.id === goldId) ?? null) : null
      const row = diagnosePositive({
        clue: { ...clue, targetId: goldId },
        gold,
        corpus
      })
      rows.push(row)
      const rescued = row.mergedCandidate === true && row.finalRank != null && row.finalRank <= 5
      if (!rescued) falseMemoryUnrescued += 1
      continue
    }

    // 正例
    const gold = clue.targetId ? (corpus.find(i => i.id === clue.targetId) ?? null) : null
    rows.push(diagnosePositive({ clue, gold, corpus }))
  }

  const positives = rows.filter(r => r.stratum !== 'false-memory')
  const candidateMissRows = positives.filter(r => r.mergedCandidate === false)
  const byGoldType = { bookmark: 0, text_excerpt: 0, unknown: 0 }
  for (const r of candidateMissRows) {
    if (r.goldType === 'bookmark') byGoldType.bookmark += 1
    else if (r.goldType === 'text_excerpt') byGoldType.text_excerpt += 1
    else byGoldType.unknown += 1
  }
  const batch3CoverableRows = candidateMissRows.filter(isBatch3Coverable)
  // 「评分/佐证先行」：结构上未入池，但假设入池后也会被评分或佐证挡下（故不算 Batch3 可覆盖）
  const filteredByScoreOrCorroborationFirst = candidateMissRows.filter(
    r =>
      r.missReason === 'not_in_inverted_base' &&
      (r.keywordScoreReach10 === false || r.corroborationPass === false)
  ).length

  const missReasonBreakdown: Record<string, number> = {}
  for (const r of candidateMissRows) {
    const key = r.missReason ?? 'unknown'
    missReasonBreakdown[key] = (missReasonBreakdown[key] ?? 0) + 1
  }

  const missTotal = candidateMissRows.length
  const coverable = batch3CoverableRows.length
  const candidateMiss: Batch3CoverableCounts = {
    candidateMissTotal: missTotal,
    byGoldType,
    batch3Coverable: coverable,
    batch3CoverableShareOfCandidateMiss: missTotal > 0 ? coverable / missTotal : null,
    filteredByScoreOrCorroborationFirst,
    falseMemoryUnrescued
  }

  const rowsPath = resolve(outDir, 'rows.jsonl')
  writeFileSync(
    rowsPath,
    `${rows.map(r => stableStringify(r)).join('\n')}${rows.length ? '\n' : ''}`,
    'utf8'
  )

  const summary: CandidateStageSummary = {
    kind: 'ag-opt-03-batch-3a-candidate-stage',
    understandMode: 'rules_parse_only',
    hostedLlmCalls: 0,
    positiveDiagnosed: positives.length,
    falseMemoryDiagnosed: rows.length - positives.length,
    candidateMiss,
    missReasonBreakdown,
    recommendation3b: build3bRecommendation(coverable, missTotal),
    rowsPath: 'runs/candidate-stage-diag-2026-12-07/rows.jsonl',
    summaryPath: 'runs/candidate-stage-diag-2026-12-07/summary.json'
  }
  const summaryPath = resolve(outDir, 'summary.json')
  writeFileSync(summaryPath, `${stableStringify(summary)}\n`, 'utf8')

  // 内容指纹便于汇报
  void sha256Text(stableStringify(summary))

  return { rows, summary }
}
