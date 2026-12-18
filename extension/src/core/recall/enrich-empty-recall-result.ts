/**
 * no_match 后判定「约束下库空」并可选挂载最近同类猜测（真实 MemoryItem）。
 * 不改 Filter 内核；只补充 emptyKind / relatedGuess。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import {
  memoryItemInTimeRange,
  memoryItemMatchesObjectType,
  shouldRecallByConstraintNeighborhood
} from '@/core/recall/orchestrate-keyword-recall'
import { hasRecallTopicAnchor } from '@/core/recall/recall-topic'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

/**
 * 强约束：时间+类型，或仅类型锚硬门（产品文档 §7.0 约束下库空）。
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
 * 最近一条同类痕迹（忽略时间窗）；优先窗外，否则取库内最新同类。
 * 无真实条目时返回 null（禁止编造）。
 */
export function findRelatedGuessMatch(
  items: MemoryItem[],
  parsed: ParsedRecallClue
): RecallMatch | null {
  const types = parsed.typeAnchor
    ? [parsed.typeAnchor]
    : parsed.objectTypes && parsed.objectTypes.length > 0
      ? parsed.objectTypes
      : undefined
  if (!types || types.length === 0) {
    return null
  }

  const sameType = items.filter(item => types.some(type => memoryItemMatchesObjectType(item, type)))
  if (sameType.length === 0) {
    return null
  }

  const timeRange = parsed.timeRange
  const outsideWindow =
    timeRange === undefined
      ? sameType
      : sameType.filter(item => !memoryItemInTimeRange(item, timeRange))

  const pool = outsideWindow.length > 0 ? outsideWindow : sameType
  const best = [...pool].sort((left, right) => itemRecencyMs(right) - itemRecencyMs(left))[0]
  if (!best) {
    return null
  }

  return {
    item: best,
    score: 0,
    matchedFields: ['related_guess']
  }
}

/**
 * 为 no_match 结果挂上 emptyKind；强约束且窗内无同类时挂 relatedGuess。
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

  if (hasConstrainedMemoryHit(items, parsed)) {
    // 强约束下其实有条目，但本轮 Filter 未命中 → 仍当模糊空，避免误报「库空」
    return {
      ...result,
      emptyKind: 'unconstrained',
      relatedGuess: null
    }
  }

  return {
    ...result,
    emptyKind: 'constrained_none',
    relatedGuess: findRelatedGuessMatch(items, parsed)
  }
}
