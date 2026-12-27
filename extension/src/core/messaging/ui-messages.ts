/**
 * SW → 扩展页（金库等）推送消息。
 * 解析用手写守卫（无 Zod），避免 Side Panel 首帧拖入 Zod 运行时。
 */

import {
  RECALL_VISIBLE_PROGRESS_STAGES,
  type RecallVisibleProgressStage
} from '@/core/recall/visible-progress'

/** SW → 扩展页（金库等）推送消息 scope。 */
export const UI_MESSAGE_SCOPE = 'ui' as const

export type UiMessageScope = typeof UI_MESSAGE_SCOPE

/**
 * SW 通知：Chrome 书签树已变（增删改移/改名）。
 * 金库应重拉 GET_BOOKMARK_VAULT_TREE；与 Memory 灌库成败无关。
 */
export type ChromeBookmarkTreeChangedMessage = {
  scope: UiMessageScope
  type: 'CHROME_BOOKMARK_TREE_CHANGED' // Chrome 书签树变更
}

/**
 * SW 通知：本轮 Recall 真实 pipeline 阶段（可见进展 §7.0）。
 * Side Panel 按 progressRequestId 过滤；&lt;500ms 门控在 UI。
 */
export type RecallVisibleProgressMessage = {
  scope: UiMessageScope
  type: 'RECALL_VISIBLE_PROGRESS' // Recall 可见进展阶段
  payload: {
    /** 与 RECALL_WITH_CLUE.payload.progressRequestId 对齐 */
    progressRequestId: string
    stage: RecallVisibleProgressStage
  }
}

/**
 * SW 通知：SANE A1 异步补位完成（A0 已先经 RECALL_WITH_CLUE 返回）。
 * Side Panel 按 progressRequestId 过滤；超时回落可不改卡。
 */
export type RecallSaneFusionUpdateMessage = {
  scope: UiMessageScope
  type: 'RECALL_SANE_FUSION_UPDATE' // SANE 融合补位
  payload: {
    progressRequestId: string
    /** 融合后的完整结果（含 saneFusion 元数据） */
    result: import('@/core/recall/recall-result').RecallResult
  }
}

/**
 * SW 通知：划选/右键摘录非 duplicate 入库成功。
 * Side Panel 本展开会话金库角标 +1；失败与 duplicate 不发。
 */
export type ExcerptCaptureSucceededMessage = {
  scope: UiMessageScope
  type: 'EXCERPT_CAPTURE_SUCCEEDED' // 摘录入库成功（会话角标）
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const STAGE_SET = new Set<string>(RECALL_VISIBLE_PROGRESS_STAGES)

/** 解析 SW → UI 书签树变更通知；非法则返回 null。 */
export function parseChromeBookmarkTreeChangedMessage(
  value: unknown
): ChromeBookmarkTreeChangedMessage | null {
  if (!isRecord(value) || value.scope !== UI_MESSAGE_SCOPE) {
    return null
  }
  if (value.type !== 'CHROME_BOOKMARK_TREE_CHANGED') {
    return null
  }
  return { scope: UI_MESSAGE_SCOPE, type: 'CHROME_BOOKMARK_TREE_CHANGED' }
}

/** 解析 Recall 可见进展推送；非法则返回 null。 */
export function parseRecallVisibleProgressMessage(
  value: unknown
): RecallVisibleProgressMessage | null {
  if (!isRecord(value) || value.scope !== UI_MESSAGE_SCOPE) {
    return null
  }
  if (value.type !== 'RECALL_VISIBLE_PROGRESS' || !isRecord(value.payload)) {
    return null
  }
  const progressRequestId = value.payload.progressRequestId
  const stage = value.payload.stage
  if (
    typeof progressRequestId !== 'string' ||
    progressRequestId.length < 1 ||
    progressRequestId.length > 128
  ) {
    return null
  }
  if (typeof stage !== 'string' || !STAGE_SET.has(stage)) {
    return null
  }
  return {
    scope: UI_MESSAGE_SCOPE,
    type: 'RECALL_VISIBLE_PROGRESS',
    payload: {
      progressRequestId,
      stage: stage as RecallVisibleProgressStage
    }
  }
}

/**
 * 解析 SANE 融合补位推送；非法则返回 null。
 * result 形状由 SW 保证；此处只校验外壳与 outcome 闭集。
 */
export function parseRecallSaneFusionUpdateMessage(
  value: unknown
): RecallSaneFusionUpdateMessage | null {
  if (!isRecord(value) || value.scope !== UI_MESSAGE_SCOPE) {
    return null
  }
  if (value.type !== 'RECALL_SANE_FUSION_UPDATE' || !isRecord(value.payload)) {
    return null
  }
  const progressRequestId = value.payload.progressRequestId
  const result = value.payload.result
  if (
    typeof progressRequestId !== 'string' ||
    progressRequestId.length < 1 ||
    progressRequestId.length > 128
  ) {
    return null
  }
  if (!isRecord(result) || typeof result.outcome !== 'string') {
    return null
  }
  if (
    result.outcome !== 'top_pick' &&
    result.outcome !== 'need_a_clue' &&
    result.outcome !== 'no_match'
  ) {
    return null
  }
  if (!Array.isArray(result.alsoPossible)) {
    return null
  }
  return {
    scope: UI_MESSAGE_SCOPE,
    type: 'RECALL_SANE_FUSION_UPDATE',
    payload: {
      progressRequestId,
      result: result as unknown as RecallSaneFusionUpdateMessage['payload']['result']
    }
  }
}

/** 解析摘录入库成功推送；非法则返回 null。 */
export function parseExcerptCaptureSucceededMessage(
  value: unknown
): ExcerptCaptureSucceededMessage | null {
  if (!isRecord(value) || value.scope !== UI_MESSAGE_SCOPE) {
    return null
  }
  if (value.type !== 'EXCERPT_CAPTURE_SUCCEEDED') {
    return null
  }
  return { scope: UI_MESSAGE_SCOPE, type: 'EXCERPT_CAPTURE_SUCCEEDED' }
}

export function isUiScopedMessage(
  value: unknown
): value is { scope: UiMessageScope; type: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'scope' in value &&
    (value as { scope: unknown }).scope === UI_MESSAGE_SCOPE
  )
}
