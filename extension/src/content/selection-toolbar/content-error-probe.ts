/**
 * content DEV 错误指纹 / selection-gesture 探针。
 */
import type { SelectionGestureSource } from '@/content/selection-toolbar/selection-toolbar-logic'

/*
 * DEV-only：content 全局 error / selection-gesture → 极薄 sendMessage
 *（禁止 import metric-probe / error-fingerprint，以免拖大 content 包；脱敏内联极薄副本）。
 */
type SelectionGestureProbeFields = {
  selectionSource: SelectionGestureSource
  selectionLengthBucket: '1-4' | '5-12' | '13-40' | '41+'
  selectionMenuOutcome: 'shown' | 'action' | 'none'
}

/** content 错误指纹闭集 errorCode（只报枚举，绝不报 message 原文）。 */
export type ContentErrorProbeErrorCode =
  | 'ext_script_error' // 扩展脚本真实 Error
  | 'receiving_end' // Receiving end does not exist
  | 'message_port_closed' // message/port closed
  | 'context_invalidated' // Extension context invalidated
  | 'non_error_throw' // 非 Error 抛值

/** content 错误指纹闭集 reasonKind（与 SW 白名单 REASON_KINDS 对齐）。 */
export type ContentErrorProbeReasonKind =
  | 'error' // Error（非 DOMException）
  | 'dom_exception' // DOMException
  | 'string' // 字符串
  | 'object' // 普通对象
  | 'other' // null/undefined/number 等

/** content → SW 的 error-fingerprint 极薄 payload（闭集 cause 维）。 */
export type ContentErrorProbePayload = {
  errorName: string
  templateId: 'content.global_error' | 'global.unhandledrejection'
  reasonKind: ContentErrorProbeReasonKind
  errorCode: ContentErrorProbeErrorCode
  stackTopFrame?: string
}

/** 扩展页已有 install-global-handlers；chrome-extension: 下不重复注册。 */
export function shouldRegisterContentErrorListeners(protocol: string): boolean {
  return protocol !== 'chrome-extension:'
}

/**
 * 宿主主世界未捕获错误：error==null 且 filename 非扩展资源 → 跳过。
 * 空 filename 视同宿主；仅真实 Error 才必报。
 */
export function shouldSkipHostWorldContentError(input: {
  error: unknown
  filename: string | undefined
}): boolean {
  if (input.error != null) {
    return false
  }
  const filename = input.filename ?? ''
  return !filename.startsWith('chrome-extension://')
}

/** unhandledrejection Error.message → 闭集 errorCode（message 只本地映射）。 */
export function mapContentScriptRejectionErrorCode(message: string): ContentErrorProbeErrorCode {
  if (message.includes('Receiving end')) {
    return 'receiving_end'
  }
  if (message.includes('message port closed') || message.includes('port closed')) {
    return 'message_port_closed'
  }
  if (message.includes('Extension context invalidated')) {
    return 'context_invalidated'
  }
  return 'ext_script_error'
}

/** 剥扩展 id / 本机路径（content 禁 import sanitize-stack，内联极薄副本）。 */
function sanitizeContentStackFrame(frame: string): string {
  return frame
    .replace(/chrome-extension:\/\/[a-p]{32}/gi, 'chrome-extension://<ext>')
    .replace(/file:\/\/\/[^\s)]+/gi, 'file://<path>')
    .replace(/(?:[A-Za-z]:\\|\/(?:Users|home|var|tmp|private)\/)[^\s:)]+/g, '<path>')
    .replace(/[a-p]{32}/g, '<ext>')
    .slice(0, 240)
}

/** 只取 stack 中首个 chrome-extension:// 帧并脱敏；无则不传。 */
export function extractContentChromeExtensionStackTopFrame(error: Error): string | undefined {
  if (typeof error.stack !== 'string' || !error.stack.trim()) {
    return undefined
  }
  for (const line of error.stack.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || !trimmed.includes('chrome-extension://')) {
      continue
    }
    return sanitizeContentStackFrame(trimmed)
  }
  return undefined
}

function classifyContentErrorReasonKind(value: unknown): ContentErrorProbeReasonKind {
  if (typeof DOMException !== 'undefined' && value instanceof DOMException) {
    return 'dom_exception'
  }
  if (value instanceof Error) {
    return 'error'
  }
  if (typeof value === 'string') {
    return 'string'
  }
  if (value !== null && typeof value === 'object') {
    return 'object'
  }
  return 'other'
}

/** 从 error / unhandledrejection 值构造闭集 payload（永不带 message/URL）。 */
export function buildContentErrorProbePayload(input: {
  source: 'error' | 'unhandledrejection'
  value: unknown
}): ContentErrorProbePayload {
  const templateId = input.source === 'error' ? 'content.global_error' : 'global.unhandledrejection'
  const reasonKind = classifyContentErrorReasonKind(input.value)

  if (input.value instanceof Error) {
    const errorName = (input.value.name.trim() || 'Error').slice(0, 80)
    const errorCode =
      input.source === 'unhandledrejection'
        ? mapContentScriptRejectionErrorCode(input.value.message)
        : 'ext_script_error'
    const stackTopFrame = extractContentChromeExtensionStackTopFrame(input.value)
    return {
      errorName,
      templateId,
      reasonKind,
      errorCode,
      ...(stackTopFrame ? { stackTopFrame } : {})
    }
  }

  return {
    errorName: 'NonError',
    templateId,
    reasonKind,
    errorCode: 'non_error_throw'
  }
}

/** DEV：送 content error-fingerprint 样本；Promise 必须 .catch，禁自激 unhandledrejection。 */
export function sendContentErrorProbeSample(payload: ContentErrorProbePayload): void {
  if (!import.meta.env.DEV) {
    return
  }
  try {
    const sent = chrome.runtime.sendMessage({
      scope: 'background',
      type: 'DEV_PROBE_SAMPLE',
      payload: {
        probeId: 'error-fingerprint',
        value: 1,
        level: 'error',
        scope: 'Capture',
        errorName: payload.errorName.slice(0, 80),
        templateId: payload.templateId,
        reasonKind: payload.reasonKind,
        errorCode: payload.errorCode,
        ...(payload.stackTopFrame ? { stackTopFrame: payload.stackTopFrame } : {}),
        page: 'content-script'
      }
    }) as void | Promise<unknown>
    if (sent && typeof (sent as Promise<unknown>).then === 'function') {
      void (sent as Promise<unknown>).catch(() => {})
    }
  } catch {
    // 扩展重载等：吞掉
  }
}

/** DEV：送 selection-gesture 样本；Promise 必须 .catch。 */
export function sendSelectionGestureProbeSample(fields: SelectionGestureProbeFields): void {
  if (!import.meta.env.DEV) {
    return
  }
  try {
    const sent = chrome.runtime.sendMessage({
      scope: 'background',
      type: 'DEV_PROBE_SAMPLE',
      payload: {
        probeId: 'selection-gesture',
        value: 1,
        selectionSource: fields.selectionSource,
        selectionLengthBucket: fields.selectionLengthBucket,
        selectionMenuOutcome: fields.selectionMenuOutcome
      }
    }) as void | Promise<unknown>
    if (sent && typeof (sent as Promise<unknown>).then === 'function') {
      void (sent as Promise<unknown>).catch(() => {})
    }
  } catch {
    // 扩展重载等：吞掉
  }
}

/** DEV 下赋值；生产为 null（字面量随 DEV 守卫消除）。 */
export let sendSelectionGestureSample: ((fields: SelectionGestureProbeFields) => void) | null = null

if (import.meta.env.DEV) {
  // getting-started 等扩展页静态导入本模块；扩展页已有 install-global-handlers，勿重复注册
  const protocol =
    typeof location !== 'undefined' && typeof location.protocol === 'string'
      ? location.protocol
      : ''
  if (shouldRegisterContentErrorListeners(protocol)) {
    globalThis.addEventListener('error', ev => {
      const errorEvent = ev as ErrorEvent
      if (
        shouldSkipHostWorldContentError({
          error: errorEvent.error,
          filename: errorEvent.filename
        })
      ) {
        return
      }
      sendContentErrorProbeSample(
        buildContentErrorProbePayload({ source: 'error', value: errorEvent.error })
      )
    })
    globalThis.addEventListener('unhandledrejection', ev => {
      const rejection = ev as PromiseRejectionEvent
      sendContentErrorProbeSample(
        buildContentErrorProbePayload({
          source: 'unhandledrejection',
          value: rejection.reason
        })
      )
    })
  }

  sendSelectionGestureSample = sendSelectionGestureProbeSample
}
