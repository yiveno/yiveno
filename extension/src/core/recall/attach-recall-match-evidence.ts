/**
 * 为已排序的 RecallResult 统一挂接单卡结构化证据（时间比对 + 标题/正文词面缺失 + host 来源差异）。
 * 纯函数；绝不修改 outcome / score / 排序顺序 / matchedFields。
 */

import { isShellBookmarkTitle } from '@/core/memory/corpus-quality-gate'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  resolveMemoryItemSavedAtIso,
  resolveMemoryItemSavedAtMs
} from '@/core/memory/memory-item-saved-at'
import { extractDomainFromUrl } from '@/core/memory/payload'
import { resolveTextExcerptSource } from '@/core/memory/text-excerpt-source'
import {
  effectiveContentTermsForRecall,
  fieldCorroboratesTerm
} from '@/core/recall/content-term-corroboration'
import {
  looksLikeRecallHostClue,
  normalizeRecallText,
  stripRecallHostWwwPrefix
} from '@/core/recall/keyword-filter'
import { effectiveParsedTimeRange } from '@/core/recall/orchestrate-keyword-recall'
import type { ParsedRecallClue, RecallTimeRange } from '@/core/recall/parse-recall-clue-types'
import {
  mergeFieldHitsMaps,
  type RecallDimensionGaps,
  type RecallFieldTermHit,
  type RecallMatchEvidence,
  type RecallTimeEvidence,
  type RecallTimeMatchSource
} from '@/core/recall/recall-match-evidence'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

export interface AttachRecallEvidenceContext {
  /** 本轮（或合并后）有效 parsed */
  parsed?: ParsedRecallClue
  /** timeSoftReopen 前的原始 parsed（用于保留用户原时间目标） */
  rawParsedBeforeReopen?: ParsedRecallClue
  /** 当前基准时钟 ms */
  nowMs?: number
  /** 本轮是否触发过强时间窗空 → 软回退 */
  timeSoftReopen?: boolean
}

function parseIsoMs(value: string | undefined | null): number | null {
  if (!value) {
    return null
  }
  const ms = Date.parse(value)
  return Number.isNaN(ms) ? null : ms
}

function isWithinRange(ms: number | null, fromMs: number, toMs: number): boolean {
  return ms !== null && ms >= fromMs && ms <= toMs
}

/**
 * 计算单卡时间维结构化比对（与 memoryItemInTimeRange 同口径，精确区分 savedAt vs lastOpenedAt）。
 * 行为合成卡无真实保存时间 → 返回 undefined。
 */
function buildTimeEvidence(
  match: RecallMatch,
  range: RecallTimeRange,
  options: { nowMs: number; relaxed: boolean }
): RecallTimeEvidence | undefined {
  if (match.matchedFields.includes('behavior_preference')) {
    return undefined
  }
  const fromMs = Date.parse(range.from)
  const toMs = Date.parse(range.to)
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) {
    return undefined
  }

  const savedAtIso = resolveMemoryItemSavedAtIso(match.item)
  const savedMs = resolveMemoryItemSavedAtMs(match.item)
  const createdMs = parseIsoMs(match.item.createdAt)
  const lastOpenedAtIso = match.item.clues.lastOpenedAt?.trim() || undefined
  const lastOpenedMs = parseIsoMs(lastOpenedAtIso)

  let inRange = false
  let matchedSource: RecallTimeMatchSource | undefined
  if (isWithinRange(savedMs, fromMs, toMs) || isWithinRange(createdMs, fromMs, toMs)) {
    inRange = true
    matchedSource = 'savedAt'
  } else if (isWithinRange(lastOpenedMs, fromMs, toMs)) {
    inRange = true
    matchedSource = 'lastOpenedAt'
  }

  return {
    targetLabel: range.label,
    targetFrom: range.from,
    targetTo: range.to,
    inRange,
    ...(matchedSource ? { matchedSource } : {}),
    ...(savedAtIso ? { savedAtIso } : {}),
    ...(lastOpenedAtIso ? { lastOpenedAtIso } : {}),
    nowMs: options.nowMs,
    ...(options.relaxed ? { relaxed: true } : {})
  }
}

/** 获取条目可见标题文本（空壳书签 / 无正式标题摘录返回空串）。 */
function visibleTitleTextForGapCheck(item: MemoryItem): string {
  if (item.type === 'bookmark') {
    const rawTitle = (item.clues.title ?? item.payload.title).trim()
    if (!rawTitle || isShellBookmarkTitle(rawTitle, item.payload.url, item.payload.domain)) {
      return ''
    }
    return rawTitle
  }
  const titleSource = item.clues.titleSource
  if ((titleSource === 'llm' || titleSource === 'user') && item.clues.title?.trim()) {
    return item.clues.title.trim()
  }
  return ''
}

/** 获取摘录正文文本；书签恒返回空串（红线：书签无正文维）。 */
function excerptBodyTextForGapCheck(item: MemoryItem): string {
  if (item.type !== 'text_excerpt') {
    return ''
  }
  const parts = [
    item.payload.selectedText,
    item.clues.textExcerpt,
    item.payload.contextBefore,
    item.payload.contextAfter
  ]
    .map(part => part?.trim())
    .filter((part): part is string => Boolean(part && part.length > 0))
  return parts.join('\n')
}

/** 获取条目实际规范化域名（去 www.）；无来源则返回空串。 */
function actualBareDomainOfItem(item: MemoryItem): string {
  if (item.type === 'bookmark') {
    const raw = item.payload.domain.trim() || safeExtractDomain(item.payload.url)
    return raw ? stripRecallHostWwwPrefix(raw) : ''
  }
  const source = resolveTextExcerptSource(item)
  const raw = source.domain?.trim() || (source.sourceUrl ? safeExtractDomain(source.sourceUrl) : '')
  return raw ? stripRecallHostWwwPrefix(raw) : ''
}

function safeExtractDomain(url: string): string {
  try {
    return extractDomainFromUrl(url)
  } catch {
    return ''
  }
}

/** 某字段在 fieldHits 中是否已有非模糊的真实词面/桥接命中（排除短词 fuzzy 擦边）。 */
function fieldHitsContainsTerm(
  fieldHits: Record<string, RecallFieldTermHit[]> | undefined,
  fields: readonly string[],
  term: string
): boolean {
  if (!fieldHits) {
    return false
  }
  const normalized = normalizeRecallText(term)
  for (const field of fields) {
    const hits = fieldHits[field]
    if (!hits) {
      continue
    }
    if (hits.some(hit => hit.kind !== 'fuzzy' && normalizeRecallText(hit.term) === normalized)) {
      return true
    }
  }
  return false
}

/**
 * 计算标题/正文客观词面缺失与显式 host 形态词来源差异。
 * 红线：
 * - 无有效内容词不产出缺失
 * - 书签永不产出 bodyMissingTerms
 * - 无可见标题不产出 titleMissingTerms
 * - 仅 looksLikeRecallHostClue(term) 才可产出 sourceHostMismatch；中文/普通平台词永不产出
 */
function buildDimensionGaps(
  match: RecallMatch,
  parsed: ParsedRecallClue | undefined,
  fieldHits: Record<string, RecallFieldTermHit[]> | undefined
): RecallDimensionGaps | undefined {
  if (!parsed || match.matchedFields.includes('behavior_preference')) {
    return undefined
  }
  const effectiveTerms = effectiveContentTermsForRecall(parsed)
  if (effectiveTerms.length === 0) {
    return undefined
  }

  const hostTerms: string[] = []
  const contentTerms: string[] = []
  for (const term of effectiveTerms) {
    if (looksLikeRecallHostClue(term)) {
      hostTerms.push(term)
    } else {
      contentTerms.push(term)
    }
  }

  const titleText = visibleTitleTextForGapCheck(match.item)
  const titleMissingTerms =
    titleText && contentTerms.length > 0
      ? contentTerms.filter(
          term =>
            !fieldHitsContainsTerm(fieldHits, ['title', 'excerptTitle'], term) &&
            !fieldCorroboratesTerm(titleText, term)
        )
      : []

  // 红线：书签无正文维
  const bodyText = excerptBodyTextForGapCheck(match.item)
  const bodyMissingTerms =
    match.item.type === 'text_excerpt' && bodyText && contentTerms.length > 0
      ? contentTerms.filter(
          term =>
            !fieldHitsContainsTerm(fieldHits, ['textExcerpt', 'excerptContext'], term) &&
            !fieldCorroboratesTerm(bodyText, term)
        )
      : []

  let sourceHostMismatch: RecallDimensionGaps['sourceHostMismatch']
  if (hostTerms.length > 0) {
    const actualDomain = actualBareDomainOfItem(match.item)
    if (actualDomain) {
      for (const hostToken of hostTerms) {
        const expectedHost = stripRecallHostWwwPrefix(
          normalizeRecallText(hostToken).split('/')[0] ?? hostToken
        )
        if (!expectedHost) {
          continue
        }
        const hostMatched =
          actualDomain === expectedHost ||
          actualDomain.endsWith(`.${expectedHost}`) ||
          expectedHost.endsWith(`.${actualDomain}`) ||
          fieldHitsContainsTerm(fieldHits, ['domain', 'url'], hostToken)
        if (!hostMatched) {
          sourceHostMismatch = { expectedHost, actualDomain }
          break
        }
      }
    }
  }

  if (titleMissingTerms.length === 0 && bodyMissingTerms.length === 0 && !sourceHostMismatch) {
    return undefined
  }
  return {
    ...(titleMissingTerms.length > 0 ? { titleMissingTerms } : {}),
    ...(bodyMissingTerms.length > 0 ? { bodyMissingTerms } : {}),
    ...(sourceHostMismatch ? { sourceHostMismatch } : {})
  }
}

/** 为单张 RecallMatch（含其 duplicateGroup.siblings）挂接结构化证据。 */
export function attachEvidenceToRecallMatch(
  match: RecallMatch,
  context: AttachRecallEvidenceContext & { isRelatedGuess?: boolean }
): RecallMatch {
  const nowMs = context.nowMs ?? Date.now()
  const baseParsed = context.rawParsedBeforeReopen ?? context.parsed
  const timeRange = baseParsed ? effectiveParsedTimeRange(baseParsed, nowMs) : undefined

  // 合并 noteProvenance.matchedTerms（若有）到 fieldHits['memory_note']
  const noteFieldHits: Record<string, RecallFieldTermHit[]> | undefined =
    match.noteProvenance && match.noteProvenance.matchedTerms.length > 0
      ? {
          memory_note: match.noteProvenance.matchedTerms.map(term => ({
            term,
            kind: 'exact'
          }))
        }
      : undefined
  const mergedFieldHits = mergeFieldHitsMaps(match.evidence?.fieldHits, noteFieldHits)

  const relaxed = Boolean(
    context.timeSoftReopen ||
    context.isRelatedGuess ||
    context.parsed?.timeConfidence === 'low' ||
    baseParsed?.timeConfidence === 'low'
  )
  const timeEvidence = timeRange
    ? buildTimeEvidence(match, timeRange, { nowMs, relaxed })
    : match.evidence?.time

  const gaps = buildDimensionGaps(match, context.parsed ?? baseParsed, mergedFieldHits)
  const currentTabDomain = match.evidence?.currentTabDomain

  const evidence: RecallMatchEvidence | undefined =
    mergedFieldHits || currentTabDomain || timeEvidence || gaps
      ? {
          ...(mergedFieldHits ? { fieldHits: mergedFieldHits } : {}),
          ...(currentTabDomain ? { currentTabDomain } : {}),
          ...(timeEvidence ? { time: timeEvidence } : {}),
          ...(gaps ? { gaps } : {})
        }
      : undefined

  const siblings = match.duplicateGroup?.siblings.map(sibling =>
    attachEvidenceToRecallMatch(sibling, context)
  )
  const duplicateGroup =
    match.duplicateGroup && siblings ? { ...match.duplicateGroup, siblings } : match.duplicateGroup

  return {
    ...match,
    ...(duplicateGroup ? { duplicateGroup } : {}),
    ...(evidence ? { evidence } : {})
  }
}

/** 为整个 RecallResult（topPick / alsoPossible / relatedGuess）统一挂接单卡证据。 */
export function attachEvidenceToRecallResult(
  result: RecallResult,
  context: AttachRecallEvidenceContext = {}
): RecallResult {
  const effectiveContext: AttachRecallEvidenceContext = {
    ...(context.parsed !== undefined
      ? { parsed: context.parsed }
      : result.parsed !== undefined
        ? { parsed: result.parsed }
        : {}),
    ...(context.rawParsedBeforeReopen !== undefined
      ? { rawParsedBeforeReopen: context.rawParsedBeforeReopen }
      : {}),
    ...(context.nowMs !== undefined ? { nowMs: context.nowMs } : {}),
    ...(context.timeSoftReopen !== undefined ? { timeSoftReopen: context.timeSoftReopen } : {})
  }

  const topPick = result.topPick
    ? attachEvidenceToRecallMatch(result.topPick, effectiveContext)
    : null
  const alsoPossible = result.alsoPossible.map(match =>
    attachEvidenceToRecallMatch(match, effectiveContext)
  )
  const relatedGuess =
    result.relatedGuess !== undefined
      ? result.relatedGuess
        ? attachEvidenceToRecallMatch(result.relatedGuess, {
            ...effectiveContext,
            isRelatedGuess: true
          })
        : null
      : undefined

  return {
    ...result,
    topPick,
    alsoPossible,
    ...(relatedGuess !== undefined ? { relatedGuess } : {})
  }
}
