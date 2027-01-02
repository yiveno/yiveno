/**
 * no_match 后判定「约束下库空」并可选挂载最近同类猜测（真实 MemoryItem）。
 * 不改 Filter 内核；只补充 emptyKind / relatedGuess。
 * soft/hedged 时间：先尝试类型证据回收（优先于窗内同类 unconstrained 短路）；
 * 窗外同类不得整池变硬空——回落 need_a_clue 近邻明示（与首轮窗外出卡同口径）。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import { itemHitsExcludeObjectTypes } from '@/core/recall/exclude-object-types'
import { isTimeRangeHedged } from '@/core/recall/hedged-soft-gate'
import {
  applyParsedClueScoreBoosts,
  firmMediaHardGateTypes,
  memoryItemInTimeRange,
  memoryItemMatchesObjectType,
  memoryItemMatchesObjectTypeForHardGate,
  recallMatchesByConstraintNeighborhood,
  shouldApplyTypeHardGate,
  shouldHardFilterByTime,
  shouldRecallByConstraintNeighborhood
} from '@/core/recall/orchestrate-keyword-recall'
import { buildRecallResult, RECALL_RESULT_PAGE_SIZE } from '@/core/recall/build-recall-result'
import { hasRecallTopicAnchor } from '@/core/recall/recall-topic'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

/**
 * 强约束：时间+类型，或仅 typeAnchor 硬门（产品文档 §7.0 约束下库空）。
 * typeAnchor 单独即可触发类型诚实弃答（无歌曲存量 → 按类型归因）。
 */
export function hasStrongRecallConstraints(parsed: ParsedRecallClue): boolean {
  if (parsed.typeAnchor) {
    return true
  }
  return Boolean(parsed.timeRange && parsed.objectTypes && parsed.objectTypes.length > 0)
}

function itemRecencyMs(item: MemoryItem): number {
  if (item.type === 'bookmark' && item.payload.chromeCreatedAt) {
    const chromeMs = Date.parse(item.payload.chromeCreatedAt)
    if (!Number.isNaN(chromeMs)) {
      return chromeMs
    }
  }
  const updated = Date.parse(item.updatedAt)
  if (!Number.isNaN(updated)) {
    return updated
  }
  const created = Date.parse(item.createdAt)
  return Number.isNaN(created) ? 0 : created
}

/** low / hedged 时间：不得把类型证据池整池变成硬空交付。 */
export function isSoftOrHedgedRecallTime(parsed: ParsedRecallClue): boolean {
  if (isTimeRangeHedged(parsed)) {
    return true
  }
  if (!parsed.timeRange && !parsed.behaviorHints?.includes('recently_saved')) {
    return false
  }
  return !shouldHardFilterByTime(parsed)
}

/** 库内是否存在同时满足时间窗与对象类型的痕迹（仅类型锚时只查类型证据）。 */
export function hasConstrainedMemoryHit(items: MemoryItem[], parsed: ParsedRecallClue): boolean {
  const typeAnchor = parsed.typeAnchor
  const types = typeAnchor
    ? [typeAnchor]
    : parsed.objectTypes && parsed.objectTypes.length > 0
      ? parsed.objectTypes
      : undefined
  if (!types || types.length === 0) {
    return false
  }
  // 仅类型硬门：库内有该类证据即不算「类型空」
  if (!parsed.timeRange && typeAnchor) {
    return items.some(item => types.some(type => memoryItemMatchesObjectType(item, type)))
  }
  if (!parsed.timeRange) {
    return false
  }
  return items.some(
    item =>
      memoryItemInTimeRange(item, parsed.timeRange!) &&
      types.some(type => memoryItemMatchesObjectType(item, type))
  )
}

/**
 * 同类痕迹按近因有界（≤ limit）；优先窗外，否则库内最新同类。
 * 无真实条目时返回空（禁止编造）。
 */
export function findRelatedGuessMatches(
  items: MemoryItem[],
  parsed: ParsedRecallClue,
  limit: number = RECALL_RESULT_PAGE_SIZE
): RecallMatch[] {
  const types = parsed.typeAnchor
    ? [parsed.typeAnchor]
    : parsed.objectTypes && parsed.objectTypes.length > 0
      ? parsed.objectTypes
      : undefined
  if (!types || types.length === 0) {
    return []
  }

  // I2 同规：guess/软回收池也硬滤 excludeObjectTypes（禁复制第二套判定）
  const sameType = items.filter(
    item =>
      types.some(type => memoryItemMatchesObjectType(item, type)) &&
      !itemHitsExcludeObjectTypes(item, parsed.excludeObjectTypes, memoryItemMatchesObjectType)
  )
  if (sameType.length === 0) {
    return []
  }

  const timeRange = parsed.timeRange
  const outsideWindow =
    timeRange === undefined
      ? sameType
      : sameType.filter(item => !memoryItemInTimeRange(item, timeRange))

  const pool = outsideWindow.length > 0 ? outsideWindow : sameType
  const ranked = [...pool].sort((left, right) => itemRecencyMs(right) - itemRecencyMs(left))
  const cap = Math.max(0, Math.floor(limit))
  return ranked.slice(0, cap).map(item => ({
    item,
    score: 0,
    matchedFields: ['related_guess']
  }))
}

/**
 * 最近一条同类痕迹（忽略时间窗）；优先窗外，否则取库内最新同类。
 * 无真实条目时返回 null（禁止编造）。
 */
export function findRelatedGuessMatch(
  items: MemoryItem[],
  parsed: ParsedRecallClue
): RecallMatch | null {
  return findRelatedGuessMatches(items, parsed, 1)[0] ?? null
}

/**
 * soft/hedged 时间下：用约束邻域或同类有界池回落 need_a_clue（明示窗外差异），禁 no_match 单卡 guess。
 */
function recoverSoftTimeTypeEvidenceDelivery(
  result: RecallResult,
  items: MemoryItem[],
  parsed: ParsedRecallClue
): RecallResult | null {
  if (!isSoftOrHedgedRecallTime(parsed)) {
    return null
  }
  if (!shouldRecallByConstraintNeighborhood(parsed) && !parsed.typeAnchor) {
    return null
  }

  const nowMs = parsed.timeRange?.to ? Date.parse(parsed.timeRange.to) : Date.now()
  const effectiveNow = Number.isFinite(nowMs) ? nowMs : Date.now()

  let matches = recallMatchesByConstraintNeighborhood(items, parsed, effectiveNow).map(match =>
    applyParsedClueScoreBoosts(match, parsed, effectiveNow)
  )

  if (matches.length === 0) {
    // 邻域空但软类型仍有证据：按近因有界回落（不得只挂 1 张 guess 藏掉同类）
    const guesses = findRelatedGuessMatches(items, parsed, RECALL_RESULT_PAGE_SIZE)
    const types = parsed.typeAnchor ? [parsed.typeAnchor] : (parsed.objectTypes ?? [])
    const evidence = guesses.filter(guess =>
      types.some(type => memoryItemMatchesObjectTypeForHardGate(guess.item, type))
    )
    const pool = evidence.length > 0 ? evidence : guesses
    if (pool.length === 0) {
      return null
    }
    matches = pool.map((guess, index) => {
      const hard = types.some(type => memoryItemMatchesObjectTypeForHardGate(guess.item, type))
      return {
        item: guess.item,
        // 地板保住 need_a_clue；窗外永不 top_pick
        score: Math.max(1, 10 - index),
        matchedFields: hard
          ? ['constraint_neighborhood', 'time_soft_out_of_range']
          : ['related_guess', 'time_soft_out_of_range']
      }
    })
  }

  const typeAnchor = parsed.typeAnchor
  const hardGateClue = parsed.raw || result.clue
  const applyHardGate = Boolean(
    typeAnchor && shouldApplyTypeHardGate(typeAnchor, hardGateClue, parsed)
  )
  const firmMediaTypes = firmMediaHardGateTypes(parsed, hardGateClue)
  const delivered = buildRecallResult(result.clue, matches, {
    ...(parsed.objectTypes && parsed.objectTypes.length > 0
      ? {
          objectTypes: parsed.objectTypes,
          matchesObjectType: memoryItemMatchesObjectType
        }
      : {}),
    ...(typeAnchor ? { typeAnchor } : {}),
    ...(firmMediaTypes.length > 0 ? { firmMediaTypes } : {}),
    ...(applyHardGate || firmMediaTypes.length > 0
      ? { matchesObjectTypeForHardGate: memoryItemMatchesObjectTypeForHardGate }
      : {}),
    typeHardGateApplied: applyHardGate
  })

  if (delivered.outcome === 'no_match' || delivered.totalRankedCount === 0) {
    return null
  }

  // 空结果软回收：明示差异，永不 top_pick（窗内无关同类亦不得冒充钉死）
  if (delivered.outcome === 'top_pick' && delivered.topPick) {
    return {
      ...delivered,
      outcome: 'need_a_clue',
      topPick: null,
      alsoPossible: [delivered.topPick, ...delivered.alsoPossible],
      parsed,
      relatedGuess: null
    }
  }

  return {
    ...delivered,
    parsed,
    relatedGuess: null
  }
}

/**
 * 为 no_match 结果挂上 emptyKind；强约束且窗内无同类时挂 relatedGuess。
 * soft/hedged：回收优先于窗内同类判定；成功则 need_a_clue（有界 ≤pageSize），不整池硬空。
 * firm：窗内有同类仍 unconstrained；窗外仍 constrained_none + 单卡 guess。
 */
export function enrichEmptyRecallResult(
  result: RecallResult,
  items: MemoryItem[],
  parsed: ParsedRecallClue
): RecallResult {
  if (result.outcome !== 'no_match') {
    return result
  }

  // 条件 LLM 裁决弃答：保留独立 emptyKind，不挂 relatedGuess，不落入 constrained_none。
  if (result.emptyKind === 'low_relevance_abstain') {
    return {
      ...result,
      emptyKind: 'low_relevance_abstain',
      relatedGuess: null
    }
  }

  // H-topic 主题必填：无主题锚且非约束邻域直接标缺主题，不进约束判定，不挂猜测。
  if (!hasRecallTopicAnchor(parsed) && !shouldRecallByConstraintNeighborhood(parsed)) {
    return {
      ...result,
      emptyKind: 'missing_topic',
      relatedGuess: null
    }
  }

  if (!hasStrongRecallConstraints(parsed)) {
    return {
      ...result,
      emptyKind: 'unconstrained',
      relatedGuess: null
    }
  }

  // 仅类型锚：库内确无该类型证据 → constrained_none（「没有相关的歌曲/视频」）；
  // 库内有类型证据、本轮主题/佐证未命中 → unconstrained（勿把主题漏检误报成类型空）
  if (parsed.typeAnchor && !parsed.timeRange) {
    if (hasConstrainedMemoryHit(items, parsed)) {
      return {
        ...result,
        emptyKind: 'unconstrained',
        relatedGuess: null
      }
    }
    return {
      ...result,
      emptyKind: 'constrained_none',
      relatedGuess: null
    }
  }

  // soft/hedged：先尝试类型证据回收。窗内有无关同类时不得被 hasConstrainedMemoryHit
  // 提前 unconstrained 短路（真机「不是歌是电影」假空：窗内无关 video 挡掉窗外电影回收）。
  const softRecovered = recoverSoftTimeTypeEvidenceDelivery(result, items, parsed)
  if (softRecovered) {
    return softRecovered
  }

  if (hasConstrainedMemoryHit(items, parsed)) {
    // firm / 回收失败：强约束下其实有条目，但本轮 Filter 未命中 → 仍当模糊空，避免误报「库空」
    return {
      ...result,
      emptyKind: 'unconstrained',
      relatedGuess: null
    }
  }

  // firm 硬空：挂最近一条同类猜测（UI 单卡）。
  // soft/hedged 多同类已在上方回落 need_a_clue 全池；多候选枚举见 findRelatedGuessMatches。
  return {
    ...result,
    emptyKind: 'constrained_none',
    relatedGuess: findRelatedGuessMatch(items, parsed)
  }
}
