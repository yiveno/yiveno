/**
 * SANE 触发门：弱 / 空 / protected 全触发（每 query 至多 1 次由调用方保证）。
 * 强 top_pick 且 !protected → 不触发，以便 fitContext 条件裁决仍可跑。
 * 危机 canned、身份、非检索永不触发。
 */

import type { RecallEmptyKind, RecallResult } from '@/core/recall/recall-result'
import { isSaneFusionCircuitOpen } from '@/core/recall/sane/sane-fusion-circuit-breaker'

/** 永不触发 SANE 的 emptyKind（危机 / 身份 / 非检索短路）。 */
export const SANE_NEVER_TRIGGER_EMPTY_KINDS = new Set<RecallEmptyKind>([
  'crisis_support',
  'chitchat',
  'rejected_noise',
  'vault_empty',
  'missing_topic',
  'portrait_inspect',
  'behavior_not_imported',
  'behavior_empty',
  'behavior_topic_unsupported',
  'behavior_exhausted'
])

/** 检索空结果可挂 pending 的 emptyKind。 */
export const SANE_RETRIEVAL_EMPTY_KINDS = new Set<RecallEmptyKind>([
  'constrained_none', // 约束后空
  'unconstrained', // 无约束空
  'low_relevance_abstain' // 低相关弃答
])

export type ShouldTriggerSaneInput = {
  result: RecallResult
  /** 浏览器在线；离线不触发（静默 A0）。 */
  online: boolean
  /** 有 hosted/BYOK completer。 */
  hasCompleter: boolean
  /** 调用方豁免：omnibox / 行为偏好早退等。 */
  skip: boolean
  /** 词面领先者保护；protected 时强 top_pick 仍触发。 */
  keywordLeaderProtected?: boolean
  /** 测试可注入时钟。 */
  nowMs?: number
}

export type ShouldTriggerSaneDecision = {
  trigger: boolean
  reason: string | null
}

/**
 * 是否应触发 SANE synopsis 先选。
 * - 危机/身份/非检索 emptyKind → 永不
 * - 离线 / 无 completer / skip / 熔断冷却 → 不触发（回落 A0）
 * - 弱（need_a_clue）/ 检索空 / protected → 触发
 * - 强 top_pick 且 !protected → 不触发（恢复 fitContext 裁决席位）
 */
export function shouldTriggerSane(input: ShouldTriggerSaneInput): ShouldTriggerSaneDecision {
  if (input.skip) {
    return { trigger: false, reason: 'caller_skip' }
  }
  if (!input.online) {
    return { trigger: false, reason: 'offline' }
  }
  if (!input.hasCompleter) {
    return { trigger: false, reason: 'no_completer' }
  }
  if (isSaneFusionCircuitOpen(input.nowMs ?? Date.now())) {
    return { trigger: false, reason: 'circuit_open' }
  }

  const emptyKind = input.result.emptyKind
  if (emptyKind && SANE_NEVER_TRIGGER_EMPTY_KINDS.has(emptyKind)) {
    return { trigger: false, reason: `empty_kind:${emptyKind}` }
  }

  // 身份 canned 等可能走 assistantReply 而无 emptyKind 覆盖；有 L0 风格 assistant 且零候选时不触发
  if (
    input.result.outcome === 'no_match' &&
    typeof input.result.assistantReply === 'string' &&
    input.result.assistantReply.trim().length > 0 &&
    !input.result.topPick &&
    input.result.alsoPossible.length === 0 &&
    !(emptyKind && SANE_RETRIEVAL_EMPTY_KINDS.has(emptyKind))
  ) {
    return { trigger: false, reason: 'non_retrieval_assistant' }
  }

  const protectedFlag = Boolean(input.keywordLeaderProtected)
  if (protectedFlag) {
    return { trigger: true, reason: 'keyword_leader_protected' }
  }
  if (input.result.outcome === 'need_a_clue') {
    return { trigger: true, reason: 'weak_outcome' }
  }
  if (
    input.result.outcome === 'no_match' &&
    (emptyKind === undefined || SANE_RETRIEVAL_EMPTY_KINDS.has(emptyKind))
  ) {
    return { trigger: true, reason: 'retrieval_empty' }
  }

  // 强 top_pick 且 !protected：不抢 fitContext / 弱档外的条件裁决
  return { trigger: false, reason: 'strong_top_pick' }
}
