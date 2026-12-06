/**
 * AG-OPT-03 Batch 3B：对开发集 76 条 posting 未命中书签做机制分类（不写线索原文）。
 * 互斥桶；计数之和须 = candidateMissTotal。
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

import type { MemoryItem } from '@/core/memory/memory-item'
import {
  addDocumentIndexTokensFromText,
  extractDocumentIndexTokens,
  pickPostingLookupTokens
} from '@/core/recall/extract-document-index-tokens'
import {
  collectFilterIndexFields,
  compactRecallText,
  isUsableRecallToken,
  normalizeRecallText,
  tokenizeRecallClueDetailed
} from '@/core/recall/keyword-filter'
import { retrievalContentTerms } from '@/core/recall/content-term-corroboration'
import { buildFilterClueFromParsed } from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { RAG_MS_FROZEN_DIR, RAG_MS_NOW_MS, RAG_MS_RUNS_DIR } from './constants'
import { stableStringify } from './hash-util'
import type { FrozenClue } from './types'
import { USER_SIM_PERSONAS } from '../user-sim/personas'
import type { CandidateStageRow } from './candidate-stage-diag'

/** 互斥机制桶（汇报用 id）。 */
export type PostingMissClass =
  | 'not_in_any_field' // 线索内容词不在文档任何可检索字段
  | 'in_field_not_indexed' // 词在字段原文，但未进入 posting（分词/配额/空壳标题剥离）
  | 'query_token_discarded' // 查询侧 token 选择丢弃（parse→filterClue→lookup 丢有效面）
  | 'cjk_split_mismatch' // CJK 查询/索引切分不一致
  | 'sparse_bookmark_url_domain_only' // 书签仅 url/domain 可索引且无交集

export type PostingMissClassRow = {
  clueId: string
  goldId: string
  klass: PostingMissClass
  /** 机制短码，不含线索原文 */
  detail: string
  fieldNames: string[]
  lookupCount: number
  docTokenCount: number
  uncappedTokenCount: number
  uncappedIntersectLookup: number
  cappedIntersectLookup: number
  contentTermInHaystack: boolean
  hasCjkLookup: boolean
  sparseUrlDomainOnly: boolean
}

function isCjkToken(token: string): boolean {
  return /[^\x00-\x7f]/.test(token)
}

function haystackFromFields(fields: ReturnType<typeof collectFilterIndexFields>): string {
  return compactRecallText(fields.map(f => f.text).join('\n'))
}

function contentTermsAppearInHaystack(terms: string[], haystack: string): boolean {
  const h = haystack.toLowerCase()
  for (const term of terms) {
    const n = compactRecallText(term).toLowerCase()
    if (n.length >= 2 && h.includes(n)) return true
    // 单字 CJK
    if (n.length === 1 && isCjkToken(n) && h.includes(n)) return true
  }
  return false
}

function isSparseUrlDomainOnly(fields: ReturnType<typeof collectFilterIndexFields>): boolean {
  if (fields.length === 0) return true
  return fields.every(f => f.field === 'url' || f.field === 'domain')
}

function uncappedDocTokens(fields: ReturnType<typeof collectFilterIndexFields>): Set<string> {
  const sink = new Set<string>()
  for (const f of fields) {
    addDocumentIndexTokensFromText(f.text, sink)
  }
  return sink
}

/**
 * 查询侧「有效内容面」相对 raw：parse 后 filterClue 丢掉了仍可在原文线索里、且落在文档 haystack 的面。
 * 不读线索原文进汇报；只返回布尔与短码。
 */
function queryDiscardedUsefulSurface(input: {
  rawClue: string
  filterClue: string
  haystack: string
  lookup: string[]
  uncapped: Set<string>
}): boolean {
  const { rawClue, filterClue, haystack, lookup, uncapped } = input
  // filterClue 相对 raw 变空/极短，且 raw 分词能与 uncapped 相交 → 查询侧丢弃
  const rawLookup = pickPostingLookupTokens(rawClue)
  const rawHit = rawLookup.some(t => uncapped.has(t))
  const filterHit = lookup.some(t => uncapped.has(t))
  if (rawHit && !filterHit) return true

  // filterClue 本身子串在 haystack，但 tokenize→lookup 后无 posting 交
  const fc = compactRecallText(filterClue).toLowerCase()
  if (fc.length >= 3 && haystack.toLowerCase().includes(fc) && !filterHit) {
    // 整段在文档但 lookup 未产出可命中 token
    return true
  }

  // raw 拉丁词（≥3）在 haystack，但 filterClue/lookup 均未保留
  const rawNorm = normalizeRecallText(rawClue)
  const latinInRaw = [...(rawNorm.match(/[a-z0-9]{3,}/gi) ?? [])].map(s => s.toLowerCase())
  const filterNorm = normalizeRecallText(filterClue)
  const kept = new Set([
    ...(filterNorm.match(/[a-z0-9]{3,}/gi) ?? []).map(s => s.toLowerCase()),
    ...lookup
  ])
  for (const w of latinInRaw) {
    if (haystack.toLowerCase().includes(w) && !kept.has(w) && uncapped.has(w)) {
      return true
    }
  }
  return false
}

/**
 * CJK：uncapped 与「若查询补全内部 2-gram / 或文档侧有而 lookup 缺」形成可交但当前 postingHit=false。
 */
function isCjkSplitMismatch(input: {
  filterClue: string
  lookup: string[]
  uncapped: Set<string>
  capped: Set<string>
  haystack: string
}): boolean {
  const { filterClue, lookup, uncapped, capped, haystack } = input
  const cjkLookup = lookup.filter(isCjkToken)
  const compact = compactRecallText(filterClue)
  const cjkSegments = compact.match(/[^\s\x00-\x7f]+/g) ?? []
  if (cjkSegments.length === 0 && cjkLookup.length === 0) return false

  // 文档 haystack 含 CJK 段，且 uncapped 有 CJK token，但 lookup∩capped 为空
  const hasCjkInDoc = /[^\x00-\x7f]/.test(haystack)
  if (!hasCjkInDoc) return false

  const intersectUncapped = lookup.filter(t => uncapped.has(t))
  if (intersectUncapped.length > 0) return false // 已能交 → 不是切分问题

  // 查询 CJK 段若按文档侧同算法（全程 2-gram）可交
  const queryAsDoc = new Set<string>()
  addDocumentIndexTokensFromText(filterClue, queryAsDoc)
  const bridge = [...queryAsDoc].filter(t => isCjkToken(t) && uncapped.has(t))
  if (bridge.length === 0) return false

  // 当前 lookup 未拿到这些桥接 token → 切分不一致
  const lookupSet = new Set(lookup)
  const missingBridge = bridge.filter(t => !lookupSet.has(t))
  if (missingBridge.length === 0) {
    // lookup 有桥但 capped 丢了 → 归配额类，不是 CJK
    return capped.size > 0 && bridge.every(t => !capped.has(t)) ? false : false
  }
  return true
}

export function classifyPostingMiss(input: {
  clue: FrozenClue
  gold: MemoryItem
}): PostingMissClassRow {
  const parsed = parseRecallClue(input.clue.clue, { nowMs: RAG_MS_NOW_MS })
  const filterClue = buildFilterClueFromParsed(parsed) || input.clue.clue
  const contentTerms = retrievalContentTerms(parsed)
  const fields = collectFilterIndexFields(input.gold)
  const fieldNames = [...new Set(fields.map(f => f.field))].sort()
  const sparse = isSparseUrlDomainOnly(fields)
  const haystack = haystackFromFields(fields)
  const lookup = pickPostingLookupTokens(filterClue)
  const cappedArr = extractDocumentIndexTokens(input.gold)
  const capped = new Set(cappedArr)
  const uncapped = uncappedDocTokens(fields)

  const uncappedIntersect = lookup.filter(t => uncapped.has(t)).length
  const cappedIntersect = lookup.filter(t => capped.has(t)).length
  const termInHay =
    contentTermsAppearInHaystack(contentTerms, haystack) ||
    contentTermsAppearInHaystack(
      tokenizeRecallClueDetailed(filterClue)
        .filter(e => e.kind === 'term' || e.kind === 'phrase')
        .map(e => e.token)
        .filter(t => isUsableRecallToken(t) && Array.from(t).length >= 2),
      haystack
    )

  const hasCjkLookup = lookup.some(isCjkToken) || /[^\x00-\x7f]/.test(filterClue)

  // —— 互斥分类（优先级：查询丢弃 → CJK 切分 → 在字段未入索引 → 稀疏 → 不在字段）——
  let klass: PostingMissClass
  let detail: string

  if (
    queryDiscardedUsefulSurface({
      rawClue: input.clue.clue,
      filterClue,
      haystack,
      lookup,
      uncapped
    })
  ) {
    klass = 'query_token_discarded'
    detail = 'parse_or_lookup_dropped_surface_present_in_doc'
  } else if (isCjkSplitMismatch({ filterClue, lookup, uncapped, capped, haystack })) {
    klass = 'cjk_split_mismatch'
    detail = 'cjk_bridge_tokens_missing_from_lookup'
  } else if (uncappedIntersect > 0 && cappedIntersect === 0) {
    klass = 'in_field_not_indexed'
    detail = 'uncapped_hit_but_capped_or_field_policy_miss'
  } else if (termInHay && cappedIntersect === 0 && uncappedIntersect === 0) {
    // 子串在字段，但两侧分词都没交出可交 posting token → 仍算「在文档未入索引」的分词面
    klass = 'in_field_not_indexed'
    detail = 'substring_in_field_but_no_shared_index_token'
  } else if (sparse && !termInHay && uncappedIntersect === 0) {
    klass = 'sparse_bookmark_url_domain_only'
    detail = 'fields_only_url_domain_no_content_overlap'
  } else if (!termInHay && uncappedIntersect === 0) {
    klass = 'not_in_any_field'
    detail = sparse ? 'no_content_overlap_also_sparse' : 'no_content_term_substring_in_fields'
  } else if (sparse) {
    // 有字段但仅 url/domain，且无 posting 交
    klass = 'sparse_bookmark_url_domain_only'
    detail = 'url_domain_only_no_posting_intersect'
  } else {
    // 兜底：有内容字段但仍无交 → 词不在可对齐面
    klass = 'not_in_any_field'
    detail = 'fallback_no_posting_intersect'
  }

  return {
    clueId: input.clue.id,
    goldId: input.gold.id,
    klass,
    detail,
    fieldNames,
    lookupCount: lookup.length,
    docTokenCount: capped.size,
    uncappedTokenCount: uncapped.size,
    uncappedIntersectLookup: uncappedIntersect,
    cappedIntersectLookup: cappedIntersect,
    contentTermInHaystack: termInHay,
    hasCjkLookup,
    sparseUrlDomainOnly: sparse
  }
}

export function runPostingMissClassify3b(input?: {
  outDir?: string
  /** 未入池母集 rows.jsonl；默认 3A 冻结基线（76） */
  baselineRowsPath?: string
}): {
  rows: PostingMissClassRow[]
  counts: Record<PostingMissClass, number>
  total: number
} {
  const outDir = input?.outDir ?? resolve(RAG_MS_RUNS_DIR, 'posting-miss-classify-3b')
  mkdirSync(outDir, { recursive: true })

  // 默认读 Batch 3A 冻结未入池基线（76），避免修后复跑诊断把分类母集冲成残差。
  const baselineRowsPath =
    input?.baselineRowsPath ??
    resolve(RAG_MS_RUNS_DIR, 'candidate-stage-diag-2026-12-07-pre3b/rows.jsonl')
  const diagRows = readFileSync(baselineRowsPath, 'utf8')
    .trim()
    .split('\n')
    .map(line => JSON.parse(line) as CandidateStageRow)

  const missRows = diagRows.filter(
    r => r.stratum !== 'false-memory' && r.mergedCandidate === false && r.goldType === 'bookmark'
  )

  const clues = JSON.parse(
    readFileSync(resolve(RAG_MS_FROZEN_DIR, 'clues-dev.json'), 'utf8')
  ) as FrozenClue[]
  const clueById = new Map(clues.map(c => [c.id, c]))

  const corpusByPersona = new Map<string, MemoryItem[]>()
  for (const p of USER_SIM_PERSONAS) {
    corpusByPersona.set(
      p.id,
      JSON.parse(
        readFileSync(resolve(RAG_MS_FROZEN_DIR, `corpus-${p.id}.json`), 'utf8')
      ) as MemoryItem[]
    )
  }

  const rows: PostingMissClassRow[] = []
  for (const miss of missRows) {
    const clue = clueById.get(miss.clueId)
    if (!clue || !miss.goldId) continue
    const corpus = corpusByPersona.get(miss.personaId) ?? []
    const gold = corpus.find(i => i.id === miss.goldId)
    if (!gold) continue
    rows.push(classifyPostingMiss({ clue, gold }))
  }

  const counts: Record<PostingMissClass, number> = {
    not_in_any_field: 0,
    in_field_not_indexed: 0,
    query_token_discarded: 0,
    cjk_split_mismatch: 0,
    sparse_bookmark_url_domain_only: 0
  }
  for (const r of rows) counts[r.klass] += 1

  const summary = {
    kind: 'ag-opt-03-batch-3b-posting-miss-classify',
    total: rows.length,
    counts,
    sumEquals76: rows.length === 76,
    detailBreakdown: rows.reduce(
      (acc, r) => {
        const key = `${r.klass}::${r.detail}`
        acc[key] = (acc[key] ?? 0) + 1
        return acc
      },
      {} as Record<string, number>
    ),
    // 代表性机制：每类取最多 detail，不含线索
    representatives: (Object.keys(counts) as PostingMissClass[]).map(klass => {
      const subset = rows.filter(r => r.klass === klass)
      const detailCounts: Record<string, number> = {}
      for (const r of subset) detailCounts[r.detail] = (detailCounts[r.detail] ?? 0) + 1
      const topDetail = Object.entries(detailCounts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
      const sample = subset[0]
      return {
        klass,
        count: counts[klass],
        topDetail,
        sampleFieldNames: sample?.fieldNames ?? [],
        sampleSparse: sample?.sparseUrlDomainOnly ?? null,
        sampleHasCjk: sample?.hasCjkLookup ?? null
      }
    })
  }

  writeFileSync(resolve(outDir, 'rows.jsonl'), `${rows.map(r => stableStringify(r)).join('\n')}\n`)
  writeFileSync(resolve(outDir, 'summary.json'), `${stableStringify(summary)}\n`)
  console.log(JSON.stringify(summary, null, 2))
  return { rows, counts, total: rows.length }
}
