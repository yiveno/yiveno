/**
 * Content Script 消息契约。
 * 解析器用手写守卫（无 Zod），避免划词 IIFE 首帧拖入整个 Zod 运行时。
 */

/** Content Script 消息 scope（与 Background 的 `background` 区分）。 */
export const CONTENT_MESSAGE_SCOPE = 'content' as const

export type ContentMessageScope = typeof CONTENT_MESSAGE_SCOPE

/**
 * 划词脚本挂在 isolated world `globalThis` 上的快捷键 API 键名。
 * SW 经 `scripting.executeScript` 调用（比 tabs.sendMessage 在程序注入后更可靠）。
 */
export const SELECTION_TOOLBAR_PAGE_API_KEY = '__yivenoSelectionToolbarApi' as const

/** Content Script ↔ SW keepalive port 名（扩展重载时靠 disconnect 拆旧实例）。 */
export const SELECTION_TOOLBAR_KEEPALIVE_PORT = 'yiveno-selection-toolbar' as const

/**
 * 划词浮层命令 type。
 * - SELECTION_SAVE：保存选区
 * - SELECTION_OPEN_NOTE：打开附注面板
 */
export type SelectionToolbarCommandType =
  | 'SELECTION_SAVE' // 保存选区
  | 'SELECTION_OPEN_NOTE' // 打开附注

/** SW → 划词浮层：快捷键触发保存 / 打开附注面板。 */
export type ContentSelectionCommandMessage = {
  scope: ContentMessageScope
  type: SelectionToolbarCommandType
}

/** SW → 划词浮层：右键等路径失败时在页内展示原因（errorCode 跨边界不校验枚举）。 */
export type ContentSelectionErrorMessage = {
  scope: ContentMessageScope
  type: 'SHOW_SELECTION_ERROR'
  errorCode: string
}

export type ContentSelectionErrorResponse = {
  shown: boolean
}

/** SW → content：启动框选浮层（右键菜单 / region_capture 命令）。 */
export type ContentStartRegionCaptureMessage = {
  scope: ContentMessageScope
  type: 'START_REGION_CAPTURE'
}

export type ContentStartRegionCaptureResponse = {
  ok: true
}

/** SW → 页内：语音快捷键反馈横幅（无候选 / 没听清 / 导航失败交接）。 */
export type ContentVoiceFeedbackMessage = {
  scope: ContentMessageScope
  type: 'SHOW_VOICE_FEEDBACK'
  /** 页内横幅主文案（复用通知 i18n，不新开 key） */
  message: string
  /** 可选标题；缺省仅展示 message */
  title?: string
}

export type ContentVoiceFeedbackResponse = {
  shown: boolean
}

/** SW → content：回到原文位置并在页内定位高亮划词片段。 */
export type ContentLocateExcerptMessage = {
  scope: ContentMessageScope
  type: 'LOCATE_EXCERPT_IN_PAGE'
  selectedText: string
  contextBefore?: string
  contextAfter?: string
}

export type ContentLocateExcerptResponse = {
  ok: true
  found: boolean
}

export type ContentSelectionCommandSuccessResponse = {
  ok: true
  /** 无选区等：已忽略，调用方勿当失败提示 */
  skipped?: true
}

export type ContentSelectionCommandErrorResponse = {
  ok: false
  errorCode:
    | 'CAPTURE_EMPTY_SELECTION' // 无有效选区
    | 'CAPTURE_UNSAVABLE_PAGE' // 当前页不可存
    | 'SELECTION_COMMAND_FAILED' // 划词命令执行失败
}

export type ContentSelectionCommandResponse =
  ContentSelectionCommandSuccessResponse | ContentSelectionCommandErrorResponse

import type { HighlightAnchor } from '@/core/capture/highlight-anchor'

/** 页内选区快照（含图 Markdown + 原位锚点）；供右键等路径经 page API 读取。 */
export type SelectionToolbarSelectionContext = {
  selectedText: string
  contextBefore?: string
  contextAfter?: string
  anchor?: HighlightAnchor
}

/** 页内 API：供 SW executeScript 调用。 */
export type SelectionToolbarPageApi = {
  runCommand: (type: SelectionToolbarCommandType) => Promise<ContentSelectionCommandResponse>
  /** 同步读取当前选区（富文本含图）；无选区返回 null */
  getSelectionContext?: () => SelectionToolbarSelectionContext | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseContentSelectionCommandMessage(
  value: unknown
): ContentSelectionCommandMessage | null {
  if (!isRecord(value) || value.scope !== CONTENT_MESSAGE_SCOPE) {
    return null
  }
  if (value.type !== 'SELECTION_SAVE' && value.type !== 'SELECTION_OPEN_NOTE') {
    return null
  }
  return { scope: CONTENT_MESSAGE_SCOPE, type: value.type }
}

export function parseContentSelectionErrorMessage(
  value: unknown
): ContentSelectionErrorMessage | null {
  if (!isRecord(value) || value.scope !== CONTENT_MESSAGE_SCOPE) {
    return null
  }
  if (value.type !== 'SHOW_SELECTION_ERROR' || typeof value.errorCode !== 'string') {
    return null
  }
  return {
    scope: CONTENT_MESSAGE_SCOPE,
    type: 'SHOW_SELECTION_ERROR',
    errorCode: value.errorCode
  }
}

export function parseContentVoiceFeedbackMessage(
  value: unknown
): ContentVoiceFeedbackMessage | null {
  if (!isRecord(value) || value.scope !== CONTENT_MESSAGE_SCOPE) {
    return null
  }
  if (value.type !== 'SHOW_VOICE_FEEDBACK' || typeof value.message !== 'string') {
    return null
  }
  if (value.message.length < 1) {
    return null
  }
  const message: ContentVoiceFeedbackMessage = {
    scope: CONTENT_MESSAGE_SCOPE,
    type: 'SHOW_VOICE_FEEDBACK',
    message: value.message
  }
  if ('title' in value) {
    // 非法 title（非字符串）→ 整条消息拒绝，避免页内横幅吃脏数据
    if (typeof value.title !== 'string' || value.title.length < 1) {
      return null
    }
    message.title = value.title
  }
  return message
}

export function parseContentStartRegionCaptureMessage(
  value: unknown
): ContentStartRegionCaptureMessage | null {
  if (!isRecord(value) || value.scope !== CONTENT_MESSAGE_SCOPE) {
    return null
  }
  if (value.type !== 'START_REGION_CAPTURE') {
    return null
  }
  return { scope: CONTENT_MESSAGE_SCOPE, type: 'START_REGION_CAPTURE' }
}

export function parseContentLocateExcerptMessage(
  value: unknown
): ContentLocateExcerptMessage | null {
  if (!isRecord(value) || value.scope !== CONTENT_MESSAGE_SCOPE) {
    return null
  }
  if (value.type !== 'LOCATE_EXCERPT_IN_PAGE' || typeof value.selectedText !== 'string') {
    return null
  }
  if (value.selectedText.trim().length < 1) {
    return null
  }
  const message: ContentLocateExcerptMessage = {
    scope: CONTENT_MESSAGE_SCOPE,
    type: 'LOCATE_EXCERPT_IN_PAGE',
    selectedText: value.selectedText
  }
  if ('contextBefore' in value && value.contextBefore !== undefined) {
    if (typeof value.contextBefore !== 'string') {
      return null
    }
    if (value.contextBefore.length > 0) {
      message.contextBefore = value.contextBefore
    }
  }
  if ('contextAfter' in value && value.contextAfter !== undefined) {
    if (typeof value.contextAfter !== 'string') {
      return null
    }
    if (value.contextAfter.length > 0) {
      message.contextAfter = value.contextAfter
    }
  }
  return message
}

export function isContentScopedMessage(
  value: unknown
): value is { scope: ContentMessageScope; type: string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'scope' in value &&
    (value as { scope: unknown }).scope === CONTENT_MESSAGE_SCOPE &&
    'type' in value &&
    typeof (value as { type: unknown }).type === 'string'
  )
}
