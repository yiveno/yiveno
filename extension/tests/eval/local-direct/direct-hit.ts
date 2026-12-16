/**
 * Recall 本地直达离线探针 · 双输入臂与直达标准（非生产代码）。
 *
 * 直达标准（预注册 · 跑数后不许改）：
 * 1. 资格门合格
 * 2. vault 档 conformance 入选集恰好 1 条
 * 3. phraseHit 为真
 * 4. 短语命中字段含 title / pageTitle / note 之一
 *
 * 探索变体 V2（仅观察）：入选恰好 1 条且全部词项命中标题类或 note，不要求 phraseHit。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { retrievalContentTerms } from '@/core/recall/content-term-corroboration'
import {
  collectKeywordSearchableFields,
  normalizeKeywordText,
  rankMemoryItemsByKeywordConformance,
  tokenizeKeywordQuery,
  type KeywordConformanceField,
  type KeywordConformanceMatch
} from '@/core/search/keyword-conformance'

import {
  DEFAULT_PROBE_CONTEXT,
  evaluateLocalDirectEligibility,
  type ProbeEligibilityContext,
  type ProbeIneligibilityReason
} from './eligibility'

/** 探针固定 now（规则 parse 相对时间）。 */
export const LOCAL_DIRECT_NOW_MS = Date.parse('2026-12-07T12:00:00.000Z')

/** 标题类 + 附注：主标准短语命中允许字段。 */
const DIRECT_PHRASE_FIELDS: ReadonlySet<KeywordConformanceField> = new Set([
  'title',
  'pageTitle',
  'note'
])

export type DirectArmId = 'A' | 'B'

export interface DirectHitVerdict {
  arm: DirectArmId
  /** 本臂实际送入 conformance 的查询串 */
  queryUsed: string
  eligible: boolean
  ineligibilityReasons: ProbeIneligibilityReason[]
  /** B 臂抽词为空 → 未命中 */
  termExtractEmpty: boolean
  selectedCount: number
  topId: string | null
  phraseHit: boolean
  phraseHitOnTitleOrNote: boolean
  /** 主标准是否直达 */
  isDirect: boolean
  /** 探索变体 V2（不救主标准） */
  isDirectV2: boolean
  match: KeywordConformanceMatch | null
}

/** 短语是否出现在 title / pageTitle / note。 */
export function phraseAppearsInTitleOrNote(item: MemoryItem, rawQuery: string): boolean {
  const phrase = normalizeKeywordText(rawQuery)
  if (!phrase) {
    return false
  }
  const fields = collectKeywordSearchableFields(item)
  return fields.some(
    entry => DIRECT_PHRASE_FIELDS.has(entry.field) && entry.normalized.includes(phrase)
  )
}

/** 全部词项是否均在 title / pageTitle / note 子串命中（V2）。 */
export function allTermsHitTitleOrNote(item: MemoryItem, rawQuery: string): boolean {
  const terms = tokenizeKeywordQuery(rawQuery)
  if (terms.length === 0) {
    return false
  }
  const fields = collectKeywordSearchableFields(item).filter(entry =>
    DIRECT_PHRASE_FIELDS.has(entry.field)
  )
  if (fields.length === 0) {
    return false
  }
  return terms.every(term => fields.some(entry => entry.normalized.includes(term)))
}

/**
 * B 臂：parseRecallClue → retrievalContentTerms 空格连接。
 * 抽词为空返回 null（判未命中）。
 */
export function extractCoreQueryFromClue(
  clue: string,
  nowMs: number = LOCAL_DIRECT_NOW_MS
): string | null {
  const parsed = parseRecallClue(clue, { nowMs })
  const terms = retrievalContentTerms(parsed)
  if (terms.length === 0) {
    return null
  }
  return terms.join(' ')
}

function buildVerdict(args: {
  arm: DirectArmId
  queryUsed: string
  eligible: boolean
  ineligibilityReasons: ProbeIneligibilityReason[]
  termExtractEmpty: boolean
  ranked: KeywordConformanceMatch[]
}): DirectHitVerdict {
  const top = args.ranked[0] ?? null
  const selectedCount = args.ranked.length
  const phraseHit = top?.phraseHit === true
  const phraseHitOnTitleOrNote =
    top !== null && phraseAppearsInTitleOrNote(top.item, args.queryUsed)
  const isDirect =
    args.eligible &&
    !args.termExtractEmpty &&
    selectedCount === 1 &&
    phraseHit &&
    phraseHitOnTitleOrNote
  const isDirectV2 =
    args.eligible &&
    !args.termExtractEmpty &&
    selectedCount === 1 &&
    top !== null &&
    allTermsHitTitleOrNote(top.item, args.queryUsed)

  return {
    arm: args.arm,
    queryUsed: args.queryUsed,
    eligible: args.eligible,
    ineligibilityReasons: args.ineligibilityReasons,
    termExtractEmpty: args.termExtractEmpty,
    selectedCount,
    topId: top?.item.id ?? null,
    phraseHit,
    phraseHitOnTitleOrNote,
    isDirect,
    isDirectV2,
    match: top
  }
}

/**
 * 单臂直达判定：资格门 + vault conformance（行为/近因不参与入选；vault 档亦不叠行为分）。
 */
export function evaluateDirectArm(args: {
  arm: DirectArmId
  clue: string
  corpus: readonly MemoryItem[]
  context?: ProbeEligibilityContext
  nowMs?: number
}): DirectHitVerdict {
  const context = args.context ?? DEFAULT_PROBE_CONTEXT
  const nowMs = args.nowMs ?? LOCAL_DIRECT_NOW_MS
  const gate = evaluateLocalDirectEligibility(args.clue, context)

  if (args.arm === 'A') {
    const ranked = gate.eligible
      ? rankMemoryItemsByKeywordConformance(args.corpus, args.clue, {
          profile: 'vault',
          nowMs
        })
      : []
    return buildVerdict({
      arm: 'A',
      queryUsed: args.clue,
      eligible: gate.eligible,
      ineligibilityReasons: gate.reasons,
      termExtractEmpty: false,
      ranked
    })
  }

  // B 臂：先抽词；空 → 未命中（仍报资格门结果）
  const core = extractCoreQueryFromClue(args.clue, nowMs)
  if (core === null) {
    return buildVerdict({
      arm: 'B',
      queryUsed: '',
      eligible: gate.eligible,
      ineligibilityReasons: gate.reasons,
      termExtractEmpty: true,
      ranked: []
    })
  }
  const ranked = gate.eligible
    ? rankMemoryItemsByKeywordConformance(args.corpus, core, {
        profile: 'vault',
        nowMs
      })
    : []
  return buildVerdict({
    arm: 'B',
    queryUsed: core,
    eligible: gate.eligible,
    ineligibilityReasons: gate.reasons,
    termExtractEmpty: false,
    ranked
  })
}

/** 双臂同时评估（同一资格门、同一语料）。 */
export function evaluateDirectBothArms(args: {
  clue: string
  corpus: readonly MemoryItem[]
  context?: ProbeEligibilityContext
  nowMs?: number
}): { A: DirectHitVerdict; B: DirectHitVerdict } {
  return {
    A: evaluateDirectArm({ ...args, arm: 'A' }),
    B: evaluateDirectArm({ ...args, arm: 'B' })
  }
}
