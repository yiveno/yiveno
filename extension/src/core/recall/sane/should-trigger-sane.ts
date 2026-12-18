/**
 * SANE 触发门：弱/空/protected 全触发（每 query 至多 1 次由调用方保证）。
 * 危机 canned、身份、非检索永不触发。
 */

import type { RecallEmptyKind, RecallResult } from '@/core/recall/recall-result'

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

export type ShouldTriggerSaneInput = {
  result: RecallResult
  /** 浏览器在线；离线不触发（静默 A0）。 */
  online: boolean
  /** 有 hosted/BYOK completer。 */
  hasCompleter: boolean
  /** 调用方豁免：omnibox / 行为偏好早退等。 */
  skip: boolean
}

export type ShouldTriggerSaneDecision = {
  trigger: boolean
  reason: string | null
}

/**
 * 是否应触发 SANE synopsis 先选。
 * - 危机/身份/非检索 emptyKind → 永不
 * - 离线 / 无 completer / skip → 不触发（回落 A0）
 * - 其余检索路径（含弱/空/protected）→ 触发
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
    emptyKind !== 'constrained_none' &&
    emptyKind !== 'unconstrained' &&
    emptyKind !== 'low_relevance_abstain'
  ) {
    return { trigger: false, reason: 'non_retrieval_assistant' }
  }

  // 弱 / 空 / protected / 强邻域：全触发（protected 不跳过）
  return { trigger: true, reason: 'retrieval_path' }
}
