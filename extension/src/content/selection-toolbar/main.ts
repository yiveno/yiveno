import type { CaptureEntry } from '@/core/memory/capture-entry-model'
import { buildRegionConfirmSelection } from '@/core/capture/region-confirm'
import type { NormalizedTextExcerptSelection } from '@/core/capture/text-excerpt-selection'
import { buildRecallPrefillClue } from '@/core/recall/build-prefill-clue'
import {
  ECHO_AUTO_COLLAPSE_MS,
  planCaptureEchoUi,
  remainingEchoCollapseMs,
  toolbarHideDelayAfterEchoMs,
  type CaptureEchoUiPresentation
} from '@/core/recall/capture-echo-ui'
import { extractRichSelectionFromSelection } from '@/core/capture/extract-rich-selection'
import { extractSelectionContextOnPage } from '@/infrastructure/browser/selection-context-page'
import {
  isGettingStartedPageUrl,
  isSavablePageUrl
} from '@/infrastructure/browser/active-tab-reader'
import {
  captureRegionPreview,
  captureTextExcerpt,
  deleteMemoryItem,
  navigateActiveTab,
  openRecallShell,
  recordCaptureEchoOpenClickedViaBackground,
  recordCaptureEchoShownViaBackground,
  recordMemoryOpen,
  recordSelectionFindClickedViaBackground,
  resolveCaptureEchoViaBackground
} from '@/infrastructure/messaging/background-client'
import { CAPTURE_ECHO_SELECTED_TEXT_MAX } from '@/core/messaging/capture-echo-limits'
import type { TranslateFn } from '@/core/i18n/translate'
import {
  startRegionCaptureOverlay,
  type RegionCaptureExtracted
} from '@/content/selection-toolbar/region-capture'
import {
  buildSelectionToolbarRenderSlots,
  classifySelectionGesture,
  computeSelectionToolbarAnchor,
  joinToolbarAriaLabels,
  matchNoteDraft,
  resolveScrolledSelectionAnchor,
  resolveSelectionAnchorRect,
  SELECTION_TOOLBAR_SHOW_DELAY_MS,
  selectionLengthBucket,
  shouldEvaluateSelectionOnChange,
  shouldHideToolbarOnEmptySelection,
  shouldShowSelectionToolbar,
  shouldStashNoteDraft,
  type SelectionGestureSource
} from '@/content/selection-toolbar/selection-toolbar-logic'
import {
  isSelectionToolbarStatusLocked,
  shouldEvaluateSelectionWhileFeedback,
  type SelectionToolbarButtonState
} from '@/content/selection-toolbar/selection-toolbar-guards'
import { createSelectionToolbarScrollDismissHandler } from '@/content/selection-toolbar/selection-toolbar-scroll'
import {
  parseContentSelectionCommandMessage,
  parseContentSelectionErrorMessage,
  parseContentStartRegionCaptureMessage,
  parseContentVoiceFeedbackMessage,
  SELECTION_TOOLBAR_KEEPALIVE_PORT,
  SELECTION_TOOLBAR_PAGE_API_KEY,
  type ContentSelectionCommandResponse,
  type ContentSelectionErrorResponse,
  type ContentStartRegionCaptureResponse,
  type ContentVoiceFeedbackResponse,
  type SelectionToolbarCommandType,
  type SelectionToolbarPageApi
} from '@/core/messaging/content-messages'
import {
  dismissVoiceFeedbackBanner,
  showVoiceFeedbackBanner
} from '@/content/selection-toolbar/voice-feedback-banner'
import {
  DEFAULT_CAPTURE_ECHO_ENABLED,
  DEFAULT_SELECTION_TOOLBAR_ACTIONS_LITE,
  DEFAULT_SELECTION_TOOLBAR_ENABLED,
  readAccentPreference,
  readCaptureEchoEnabled,
  readColorModePreference,
  readSelectionToolbarActions,
  readSelectionToolbarEnabled,
  resolveSelectionToolbarColorScheme,
  resolveSelectionToolbarLocale,
  USER_SETTINGS_STORAGE_KEY
} from '@/content/selection-toolbar/selection-toolbar-settings-lite'
import type { SelectionToolbarActionConfig } from '@/core/settings/selection-toolbar-actions'
import { SELECTION_TOOLBAR_ACTION_ICONS } from '@/ui/selection-toolbar-chrome'
import { applyAccentPreferenceToElement } from '@/ui/color-mode/apply-accent-preference'
import { applyColorSchemeToElement } from '@/ui/color-mode/apply-color-scheme'
import { DEFAULT_ACCENT_PREFERENCE, type AccentPreference } from '@/core/settings/accent-preference'
import type { ColorModePreference } from '@/core/settings/color-mode'
import {
  contentScriptMemoryError,
  contentScriptT,
  getContentScriptUILanguage,
  isContentScriptMemoryErrorCode,
  setContentScriptUiLocale,
  warnIfSelectionToolbarMessagesMissing
} from '@/infrastructure/i18n/content-script-i18n'
import { SELECTION_TOOLBAR_CRITICAL_MESSAGE_KEYS } from '@/infrastructure/i18n/selection-toolbar-critical-keys'
import type { MessageKey } from '@/infrastructure/i18n/message-keys'
import { writeRecallPrefill } from '@/infrastructure/storage/first-recall-onboarding-storage'
import { getAppIconNodes, getAppIconViewBox, type AppIconName } from '@/ui/icons/icon-paths'
import {
  adoptShadowCss,
  closeContentPopoverHost,
  openContentPopoverHost
} from '@/content/selection-toolbar/adopt-shadow-styles'
import { getSelectionToolbarShadowStyles } from '@/content/selection-toolbar/selection-toolbar-shadow-styles'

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
let sendSelectionGestureSample: ((fields: SelectionGestureProbeFields) => void) | null = null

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

const TOOLBAR_HOST_ID = 'yiveno-selection-toolbar-host'
const NOTE_MAX_LENGTH = 500
/**
 * 存后状态条停留窗口（毫秒）；同时是回响异步解析的到达窗口。
 * 窗口内命中才出卡；窗口已过（工具条已收）则丢弃。
 */
const SAVED_FEEDBACK_HIDE_MS = 5000

/** 划词浮层 UI 模式。 */
type ToolbarUiMode =
  | 'actions' // 操作按钮
  | 'note' // 附注输入
  | 'region_confirm' // 框选保存前确认

/** 划词浮层主按钮状态。 */
type ToolbarButtonState = SelectionToolbarButtonState

/** 打开浮层/附注时快照的选区；textarea 聚焦后页内选区会丢，保存必须用这份。 */
interface PendingSelectionCapture {
  selectedText: string
  contextBefore?: string
  contextAfter?: string
  anchorRect: { top: number; left: number; width: number; height: number }
  /** 快照时的滚动量（附注滚动跟随用） */
  scrollX: number
  scrollY: number
}

let toolbarEnabled = DEFAULT_SELECTION_TOOLBAR_ENABLED
/** 划选可配置动作表缓存（save/note 顺序与可见性；find 不在此表）。 */
let toolbarActions: SelectionToolbarActionConfig[] = DEFAULT_SELECTION_TOOLBAR_ACTIONS_LITE.map(
  action => ({ ...action })
)
/** 保存时回响开关缓存（与划词浮层开关独立；关则不调 SW 解析）。 */
let captureEchoEnabled = DEFAULT_CAPTURE_ECHO_ENABLED
/** 注入面颜色模式缓存（storage 变更时更新；唤起时写到 host）。 */
let colorModePreference: ColorModePreference = 'system'
/** 注入面 Accent 缓存（storage 变更时更新；唤起时写到 host）。 */
let accentPreference: AccentPreference = DEFAULT_ACCENT_PREFERENCE
let showTimer: ReturnType<typeof setTimeout> | null = null
let hideTimer: ReturnType<typeof setTimeout> | null = null
/** 工具条自动收起截止（未暂停时）；暂停后清掉，改存 remainingMs */
let hideDeadlineMs: number | null = null
/** 悬停/聚焦暂停时的剩余收起毫秒（划选已保存面板停表） */
let hideRemainingMs = 0
/** 暂停引用计数（pointerenter + focusin 可叠） */
let hidePauseDepth = 0
let hostElement: HTMLElement | null = null
let shadowRoot: ShadowRoot | null = null
/** 浮层外壳（量 offsetWidth 做防溢出钳制） */
let shellElement: HTMLElement | null = null
let actionsRow: HTMLElement | null = null
let notePanel: HTMLElement | null = null
/**
 * 存后卡片容器：仅框选（缩略图/撤销）或回响命中时打开；普通划词只出状态条。
 * 类名仍为 `.saved-feedback`（本文件内语义 = 存后卡，非「必开预览」）。
 */
let savedFeedbackPanel: HTMLElement | null = null
let savedRegionThumbEl: HTMLImageElement | null = null
let savedUndoButton: HTMLButtonElement | null = null
/**
 * 存后停留窗口是否仍开（状态条可读）。与卡片面板 is-open 解耦——
 * 普通划词无面板时仍为 true，供回响到达门使用。
 */
let savedFeedbackWindowOpen = false
/** 保存时回响行（默认隐藏；命中旧存后展示）。 */
let savedEchoEl: HTMLElement | null = null
let savedEchoTextEl: HTMLElement | null = null
let savedEchoOpenButton: HTMLButtonElement | null = null
/** 回响自动收起定时器（仅收起回响行，不改 5s 面板收起）。 */
let echoCollapseTimer: ReturnType<typeof setTimeout> | null = null
/** 回响收起截止时间（悬停/聚焦暂停时用来算剩余）。 */
let echoCollapseDeadlineMs: number | null = null
/** 暂停后剩余收起毫秒。 */
let echoCollapseRemainingMs = ECHO_AUTO_COLLAPSE_MS
/** 当前展示的回响条目（展开参考用）。 */
let activeEchoPresentation: CaptureEchoUiPresentation | null = null
/** 回响埋点会话（shown → open_clicked 配对；由 SW RESOLVE 返回）。 */
let activeEchoTelemetrySession: {
  taskId: string
  traceId: string
  memoryItemId: string
} | null = null
/** 框选确认编辑区（工具条下方：缩略图 + 可编辑正文；与划词同线）。 */
let regionConfirmPanel: HTMLElement | null = null
let regionConfirmThumbEl: HTMLImageElement | null = null
let regionConfirmInput: HTMLTextAreaElement | null = null
let regionConfirmEmptyEl: HTMLElement | null = null
let regionConfirmCancelButton: HTMLButtonElement | null = null
/** 打开附注前快照的选区 Range（Escape 收起时还原焦点）。 */
let pendingSelectionRange: Range | null = null
let saveButton: HTMLButtonElement | null = null
/** 划选「用这段来找」：选区当 clue 预填 composer，不要求先存。 */
let findButton: HTMLButtonElement | null = null
let noteButton: HTMLButtonElement | null = null
let noteInput: HTMLTextAreaElement | null = null
let noteSaveButton: HTMLButtonElement | null = null
let noteCancelButton: HTMLButtonElement | null = null
let statusButton: HTMLButtonElement | null = null
let uiMode: ToolbarUiMode = 'actions'
let buttonState: ToolbarButtonState = 'idle'
let pendingCapture: PendingSelectionCapture | null = null
/** 附注草稿：Esc/失焦/滚动出视口时 stash，同选区重开附注时恢复 */
let pendingNoteDraft: { selectedText: string; note: string } | null = null
/** 框选保存成功后的条目 id（撤销用；duplicate 不设） */
let lastSavedItemId: string | null = null
/** 框选进行中：禁止并发第二次 START_REGION_CAPTURE */
let regionCaptureInFlight = false
/** 框选确认层：等待用户保存/取消的 Promise resolve */
let regionConfirmResolve: ((value: NormalizedTextExcerptSelection | null) => void) | null = null
/** 框选确认层打开时持有的提取上下文（保存时原样带入） */
let regionConfirmExtracted: RegionCaptureExtracted | null = null
/** 框选确认后附注（附注面板保存时写入，供随后 persistExcerptCapture 读取） */
let regionConfirmNote: string | undefined = undefined
/** 框选确认层锚点（附注取消后回到确认态时重定位） */
let regionConfirmAnchor: { top: number; left: number; width: number; height: number } | null = null
/** 鼠标按下中（拖拽选词过程中 selectionchange 不评估展示） */
let mouseDown = false
/**
 * 最近一次主键 mousedown 的 detail/坐标（工具条外）；mouseup 一次消费后置 null。
 * 用于双击抑制分流；非 0 键 / 工具条内按下不覆盖。
 */
let lastMouseDownGesture: { detail: number; x: number; y: number } | null = null
/**
 * 最近一次划选 mouseup 的视口坐标；键盘选区路径会清掉。
 * 仅初次展示 actions 浮层时传入定位；附注滚动跟随 / 框选确认仍用选区矩形。
 */
let lastPointerAnchor: { x: number; y: number } | null = null
/** 最近一次选区类按键时间（键盘唤出守卫） */
let lastSelectionKeyDownAt: number | null = null
/**
 * 本次已展示菜单的手势探针会话（仅内存；无选区原文进载荷）。
 * hide 后清空；同选区重复 show 不重复发 shown。
 */
let lastShownGestureSession: {
  source: Exclude<SelectionGestureSource, 'dblclick-suppressed'>
  lengthBucket: '1-4' | '5-12' | '13-40' | '41+'
  selectedText: string
  actionEmitted: boolean
} | null = null
/**
 * 双击抑制后的误伤回收窗口（30s）：选区原文仅存内存，绝不进探针。
 */
let suppressedGestureRecovery: {
  selectedText: string
  lengthBucket: '1-4' | '5-12' | '13-40' | '41+'
  expiresAt: number
  actionEmitted: boolean
} | null = null
const SUPPRESSED_GESTURE_RECOVERY_MS = 30_000
/** 扩展热重载后旧 content script 仍存活时置 true，停止一切 Chrome API / DOM 交互 */
let tornDown = false
let listenersRegistered = false
/** 用于在扩展重载时立刻收到 onDisconnect，早于用户交互拆卸 */
let keepalivePort: chrome.runtime.Port | null = null
/** 页面是否正因历史导航停在 bfcache（port 已被 Chrome 主动断开）。 */
let pageFrozenInBfCache = false

const SELECTION_KEY_NAMES = [
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown'
] as const

/**
 * 扩展重载后 `chrome.runtime.id` 会变为 undefined；
 * 继续调用 i18n / storage / sendMessage 会抛 Extension context invalidated。
 */
function isExtensionContextValid(): boolean {
  try {
    return Boolean(chrome.runtime?.id)
  } catch {
    return false
  }
}

function isContextInvalidatedError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false
  }
  return error.message.includes('Extension context invalidated')
}

/** 上下文已失效时静默拆卸，避免控制台刷屏。 */
function ensureLiveContext(): boolean {
  if (tornDown) {
    return false
  }
  if (isExtensionContextValid()) {
    return true
  }
  teardown()
  return false
}

/** 可注入的文案函数（Getting Started 用完整 t；网页 IIFE 默认 contentScriptT）。 */
let translateFn: TranslateFn = (key, substitutions) =>
  contentScriptT(key as MessageKey, substitutions)

function t(key: MessageKey, substitutions?: string | string[]): string {
  return translateFn(key, substitutions)
}

/**
 * 安全读文案：缺 key 返回 null（不卡 saving）；上下文失效向上抛由 runGuarded 处理。
 */
function safeT(key: MessageKey, substitutions?: string | string[]): string | null {
  if (!ensureLiveContext()) {
    return null
  }
  const text = t(key, substitutions)
  return text === key ? null : text
}

/** 事件 / 定时器入口：吞掉上下文失效，其余错误仍抛出。 */
function runGuarded(action: () => void): void {
  if (tornDown) {
    return
  }
  try {
    if (!ensureLiveContext()) {
      return
    }
    action()
  } catch (error) {
    if (isContextInvalidatedError(error) || !isExtensionContextValid()) {
      teardown()
      return
    }
    throw error
  }
}

function clearShowTimer(): void {
  if (showTimer !== null) {
    clearTimeout(showTimer)
    showTimer = null
  }
}

function clearHideTimer(): void {
  if (hideTimer !== null) {
    clearTimeout(hideTimer)
    hideTimer = null
  }
  hideDeadlineMs = null
}

/** 悬停 / 聚焦已保存面板：暂停自动收起倒计时（remainingMs 口径）。 */
function pauseHideTimer(): void {
  if (!hideTimer && hidePauseDepth === 0) {
    return
  }
  hidePauseDepth += 1
  if (hidePauseDepth > 1) {
    return
  }
  hideRemainingMs = remainingEchoCollapseMs({
    nowMs: Date.now(),
    deadlineMs: hideDeadlineMs,
    fullMs: hideRemainingMs
  })
  if (hideTimer !== null) {
    clearTimeout(hideTimer)
    hideTimer = null
  }
  hideDeadlineMs = null
}

/** 移出 / 失焦：按剩余毫秒续计收起。 */
function resumeHideTimer(): void {
  if (hidePauseDepth <= 0) {
    return
  }
  hidePauseDepth -= 1
  if (hidePauseDepth > 0) {
    return
  }
  if (hideRemainingMs <= 0) {
    return
  }
  scheduleHideToolbar(hideRemainingMs)
}

function getSelectionRect(): DOMRect | null {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
    return null
  }
  const range = selection.getRangeAt(0)
  const resolved = resolveSelectionAnchorRect(range)
  if (!resolved) {
    return null
  }
  return new DOMRect(resolved.left, resolved.top, resolved.width, resolved.height)
}

function getSelectedText(): string {
  return window.getSelection()?.toString().trim() ?? ''
}

/**
 * 划词保存用选区：优先富文本（含图 Markdown）；失败再回退纯文本上下文。
 * 禁止只用 toString——相交 img 时会静默丢图。
 */
function extractCaptureSelection(): {
  selectedText: string
  contextBefore?: string
  contextAfter?: string
} | null {
  const rich = extractRichSelectionFromSelection(window.getSelection(), window.location.href)
  if (rich) {
    return rich
  }
  return extractSelectionContextOnPage()
}

/** 在选区仍有效时写入快照；已有快照且当前选区为空则保留旧快照。 */
function capturePendingSelection(): void {
  const context = extractCaptureSelection()
  const selectedText = context?.selectedText ?? getSelectedText()
  if (!selectedText) {
    return
  }

  const rect = getSelectionRect()
  const anchorRect = rect
    ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
    : (pendingCapture?.anchorRect ?? { top: 80, left: 80, width: 40, height: 20 })

  pendingCapture = {
    selectedText,
    anchorRect,
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    ...(context?.contextBefore ? { contextBefore: context.contextBefore } : {}),
    ...(context?.contextAfter ? { contextAfter: context.contextAfter } : {})
  }
}

function clearPendingCapture(): void {
  pendingCapture = null
}

/** 优先用快照；页内选区仍在时再刷新一次。 */
function resolveCaptureForSave(): PendingSelectionCapture | null {
  capturePendingSelection()
  return pendingCapture
}

/** 把缓存的颜色模式与 Accent 写到划词 host（已挂载时）。 */
function applyCachedAppearanceToToolbarHost(): void {
  if (!hostElement) {
    return
  }
  applyColorSchemeToElement(
    hostElement,
    resolveSelectionToolbarColorScheme({ colorModePreference })
  )
  applyAccentPreferenceToElement(hostElement, accentPreference)
}

async function refreshToolbarEnabledFromStorage(): Promise<void> {
  if (!ensureLiveContext()) {
    return
  }
  try {
    const result = await chrome.storage.local.get(USER_SETTINGS_STORAGE_KEY)
    if (!ensureLiveContext()) {
      return
    }
    const raw = result[USER_SETTINGS_STORAGE_KEY]
    toolbarEnabled = readSelectionToolbarEnabled(raw)
    toolbarActions = readSelectionToolbarActions(raw)
    captureEchoEnabled = readCaptureEchoEnabled(raw)
    colorModePreference = readColorModePreference(raw)
    accentPreference = readAccentPreference(raw)
    applyCachedAppearanceToToolbarHost()
    try {
      setContentScriptUiLocale(resolveSelectionToolbarLocale(raw, chrome.i18n.getUILanguage()))
    } catch {
      // locale 解析失败不挡浮层开关
    }
    // 动作表可能变了：已挂载则按配置重排（状态条态不打穿）
    syncConfigurableToolbarLayout()
  } catch (error) {
    if (isContextInvalidatedError(error) || !isExtensionContextValid()) {
      teardown()
      return
    }
    throw error
  }
}

function preserveSelectionOnMouseDown(event: MouseEvent): void {
  event.preventDefault()
  event.stopPropagation()
}

/** 纯 icon 钮：可见 SVG + title/aria-label；几何靠 class，禁写可见文案。 */
function createToolbarIconButton(
  icon: AppIconName,
  label: string,
  className: string
): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = className
  setToolbarIconButtonLabel(button, label)

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', getAppIconViewBox(icon))
  svg.setAttribute('width', '18')
  svg.setAttribute('height', '18')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')
  svg.classList.add('action-icon')

  for (const [tag, attrs] of getAppIconNodes(icon)) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [key, value] of Object.entries(attrs)) {
      el.setAttribute(key, value)
    }
    svg.appendChild(el)
  }
  button.appendChild(svg)
  return button
}

/** 更新纯 icon 钮无障碍名；禁止 textContent 冲掉 SVG。 */
function setToolbarIconButtonLabel(button: HTMLButtonElement, label: string): void {
  button.title = label
  button.setAttribute('aria-label', label)
}

/** 划词主条动作：可见图标 + title/aria-label；aria 随动作 id 不变。 */
function createIconActionButton(
  icon: AppIconName,
  label: string,
  actionId: 'save' | 'note' | 'find'
): HTMLButtonElement {
  const button = createToolbarIconButton(icon, label, 'action-button action-button--icon')
  button.dataset.action = actionId
  return button
}

function ensureToolbarHost(): void {
  if (!ensureLiveContext()) {
    return
  }
  if (hostElement?.isConnected) {
    return
  }

  // 扩展热重载后旧 host 可能残留；先清再挂，避免只剩旧版单按钮
  const staleHost = document.getElementById(TOOLBAR_HOST_ID)
  closeContentPopoverHost(staleHost)
  staleHost?.remove()

  const saveLabel = safeT('context_menu_save_selection')
  const findLabel = safeT('selection_toolbar_try_recall')
  const noteLabel = safeT('selection_toolbar_add_note')
  const notePlaceholder = safeT('selection_toolbar_note_placeholder')
  if (saveLabel === null || findLabel === null || noteLabel === null || notePlaceholder === null) {
    return
  }

  hostElement = document.createElement('div')
  hostElement.id = TOOLBAR_HOST_ID
  hostElement.style.position = 'fixed'
  hostElement.style.top = '0'
  hostElement.style.left = '0'
  hostElement.style.pointerEvents = 'none'
  applyColorSchemeToElement(
    hostElement,
    resolveSelectionToolbarColorScheme({ colorModePreference })
  )
  applyAccentPreferenceToElement(hostElement, accentPreference)

  shadowRoot = hostElement.attachShadow({ mode: 'closed' })
  adoptShadowCss(shadowRoot, getSelectionToolbarShadowStyles())

  actionsRow = document.createElement('div')
  actionsRow.className = 'toolbar'
  actionsRow.setAttribute('role', 'toolbar')

  saveButton = createIconActionButton(SELECTION_TOOLBAR_ACTION_ICONS.save, saveLabel, 'save')
  saveButton.addEventListener('mousedown', preserveSelectionOnMouseDown)
  saveButton.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    void handleSaveClick()
  })

  // 选区当 clue 开 Recall（不必先存）；GS 页隐藏，避免与 Step 2 抢路径
  findButton = createIconActionButton(SELECTION_TOOLBAR_ACTION_ICONS.find, findLabel, 'find')
  findButton.addEventListener('mousedown', preserveSelectionOnMouseDown)
  findButton.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    void handleFindWithSelectionClick()
  })

  noteButton = createIconActionButton(SELECTION_TOOLBAR_ACTION_ICONS.note, noteLabel, 'note')
  noteButton.addEventListener('mousedown', preserveSelectionOnMouseDown)
  noteButton.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    openNotePanel()
  })

  statusButton = document.createElement('button')
  statusButton.type = 'button'
  statusButton.className = 'status-button is-hidden'
  statusButton.disabled = true

  // 初始按配置顺序挂载（默认 save→find→note）；分隔线随可见集生成
  syncConfigurableToolbarLayout()

  notePanel = document.createElement('div')
  notePanel.className = 'note-panel'

  noteInput = document.createElement('textarea')
  noteInput.className = 'note-input'
  noteInput.rows = 2
  noteInput.maxLength = NOTE_MAX_LENGTH
  noteInput.placeholder = notePlaceholder
  noteInput.setAttribute('aria-label', notePlaceholder)
  noteInput.addEventListener('mousedown', event => {
    // 聚焦输入时保留页内选区，避免浮层一开选区就丢
    event.stopPropagation()
  })
  noteInput.addEventListener('keydown', event => {
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      dismissNotePanelOnEscape()
      return
    }
    // Enter 保存；Shift+Enter 换行；IME 合成中不触发
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      void handleSaveClick({ withNote: true })
    }
  })
  noteInput.addEventListener('blur', () => {
    // 延迟一拍：让 Enter 保存先进入 saving，避免失焦误取消
    window.setTimeout(() => {
      if (tornDown || !ensureLiveContext()) {
        return
      }
      if (uiMode !== 'note') {
        return
      }
      if (buttonState === 'saving' || buttonState === 'saved' || buttonState === 'error') {
        return
      }
      closeNotePanel()
    }, 0)
  })

  const noteActions = document.createElement('div')
  noteActions.className = 'note-actions'

  const noteSaveLabel = safeT('selection_toolbar_note_save') ?? 'Save'
  noteSaveButton = createToolbarIconButton(
    'check',
    noteSaveLabel,
    'note-action-button note-action-button--primary note-action-button--icon'
  )
  noteSaveButton.addEventListener('mousedown', preserveSelectionOnMouseDown)
  noteSaveButton.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    void handleSaveClick({ withNote: true })
  })

  const noteCancelLabel = safeT('common_cancel') ?? 'Cancel'
  noteCancelButton = createToolbarIconButton(
    'close',
    noteCancelLabel,
    'note-action-button note-action-button--icon'
  )
  noteCancelButton.addEventListener('mousedown', preserveSelectionOnMouseDown)
  noteCancelButton.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    closeNotePanel()
  })

  // 右对齐双按钮：左取消 · 右主操作（保存）
  noteActions.append(noteCancelButton, noteSaveButton)
  notePanel.append(noteInput, noteActions)

  savedFeedbackPanel = document.createElement('div')
  savedFeedbackPanel.className = 'saved-feedback'
  // AUD-13：已保存面板悬停/聚焦停表，离开按 remainingMs 续计
  savedFeedbackPanel.addEventListener('pointerenter', pauseHideTimer)
  savedFeedbackPanel.addEventListener('pointerleave', resumeHideTimer)
  savedFeedbackPanel.addEventListener('focusin', pauseHideTimer)
  savedFeedbackPanel.addEventListener('focusout', event => {
    const next = event.relatedTarget
    if (next instanceof Node && savedFeedbackPanel?.contains(next)) {
      return
    }
    resumeHideTimer()
  })
  const savedRegionThumbSlot = document.createElement('div')
  savedRegionThumbSlot.className = 'saved-region-thumb-slot'
  savedRegionThumbEl = document.createElement('img')
  savedRegionThumbEl.className = 'saved-region-thumb is-hidden'
  savedRegionThumbEl.alt = ''
  savedRegionThumbEl.width = 320
  savedRegionThumbEl.height = 180
  savedRegionThumbEl.decoding = 'async'
  savedRegionThumbSlot.append(savedRegionThumbEl)
  const undoLabelInit = safeT('region_capture_undo') ?? 'Undo'
  savedUndoButton = createToolbarIconButton(
    'undo',
    undoLabelInit,
    'saved-undo-button saved-undo-button--icon is-hidden'
  )
  savedUndoButton.addEventListener('mousedown', preserveSelectionOnMouseDown)
  savedUndoButton.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    void handleRegionCaptureUndo()
  })
  savedEchoEl = document.createElement('div')
  // DEF-26：无回响挂 is-slot-empty → display:none 零占高；有回响再去掉
  savedEchoEl.className = 'saved-echo is-slot-empty'
  savedEchoTextEl = document.createElement('p')
  savedEchoTextEl.className = 'saved-echo-text'
  const echoOpenAria =
    safeT('selection_toolbar_capture_echo_open_aria') ?? 'Open the related saved item'
  savedEchoOpenButton = createToolbarIconButton(
    'open_in_new',
    echoOpenAria,
    'saved-echo-open saved-echo-open--icon'
  )
  savedEchoOpenButton.addEventListener('mousedown', preserveSelectionOnMouseDown)
  savedEchoOpenButton.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    void handleCaptureEchoOpenClick()
  })
  savedEchoEl.append(savedEchoTextEl, savedEchoOpenButton)
  savedEchoEl.addEventListener('pointerenter', pauseEchoCollapseTimer)
  savedEchoEl.addEventListener('pointerleave', resumeEchoCollapseTimer)
  savedEchoEl.addEventListener('focusin', pauseEchoCollapseTimer)
  savedEchoEl.addEventListener('focusout', event => {
    const next = event.relatedTarget
    if (next instanceof Node && savedEchoEl?.contains(next)) {
      return
    }
    resumeEchoCollapseTimer()
  })
  savedFeedbackPanel.append(savedRegionThumbSlot, savedUndoButton, savedEchoEl)

  // 框选确认编辑区：工具条下方（缩略图 + 正文 + 可见取消）
  regionConfirmPanel = document.createElement('div')
  regionConfirmPanel.className = 'region-confirm'
  regionConfirmPanel.setAttribute(
    'aria-label',
    safeT('region_capture_confirm_aria') ?? 'Confirm what to save'
  )
  const regionConfirmThumbSlot = document.createElement('div')
  regionConfirmThumbSlot.className = 'region-confirm-thumb-slot'
  regionConfirmThumbEl = document.createElement('img')
  regionConfirmThumbEl.className = 'region-confirm-thumb is-hidden'
  regionConfirmThumbEl.alt = ''
  regionConfirmThumbEl.width = 320
  regionConfirmThumbEl.height = 180
  regionConfirmThumbEl.decoding = 'async'
  regionConfirmThumbSlot.append(regionConfirmThumbEl)
  regionConfirmInput = document.createElement('textarea')
  regionConfirmInput.className = 'region-confirm-input'
  regionConfirmInput.rows = 4
  regionConfirmInput.setAttribute(
    'aria-label',
    safeT('region_capture_confirm_input_aria') ?? 'Text to save'
  )
  regionConfirmInput.addEventListener('mousedown', event => {
    event.stopPropagation()
  })
  regionConfirmInput.addEventListener('input', () => {
    syncRegionConfirmSaveEnabled()
  })
  regionConfirmInput.addEventListener('keydown', event => {
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      resolveRegionConfirm(null)
      hideToolbar()
      return
    }
    // Cmd/Ctrl+Enter 保存（等同点工具条 save）；普通 Enter 换行；IME 合成中不触发
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.isComposing) {
      event.preventDefault()
      void handleSaveClick()
    }
  })
  regionConfirmEmptyEl = document.createElement('p')
  regionConfirmEmptyEl.className = 'region-confirm-empty is-hidden'
  regionConfirmEmptyEl.textContent = safeT('region_capture_confirm_empty') ?? 'No text to save'
  const regionConfirmActions = document.createElement('div')
  regionConfirmActions.className = 'region-confirm-actions'
  regionConfirmCancelButton = createToolbarIconButton(
    'close',
    safeT('common_cancel') ?? 'Cancel',
    'note-action-button note-action-button--icon'
  )
  regionConfirmCancelButton.addEventListener('mousedown', preserveSelectionOnMouseDown)
  regionConfirmCancelButton.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    resolveRegionConfirm(null)
    hideToolbar()
  })
  regionConfirmActions.append(regionConfirmCancelButton)
  regionConfirmPanel.append(
    regionConfirmThumbSlot,
    regionConfirmInput,
    regionConfirmEmptyEl,
    regionConfirmActions
  )

  shellElement = document.createElement('div')
  shellElement.className = 'shell'
  shellElement.append(actionsRow, notePanel, regionConfirmPanel, savedFeedbackPanel)
  shadowRoot.append(shellElement)
  document.documentElement.appendChild(hostElement)
  openContentPopoverHost(hostElement)
  uiMode = 'actions'
  buttonState = 'idle'
}

/**
 * 按配置序重排可见动作（含 find）；隐藏项不占位，分隔线随可见集；GS 仍可藏 find。
 * GS 页不展示 find（规则不变）。保存中/已保存/错误态不重排，避免打穿状态条。
 */
function syncConfigurableToolbarLayout(): void {
  if (!actionsRow || !saveButton || !findButton || !noteButton || !statusButton) {
    return
  }
  // 状态条展示中：动作已由 showStatus 隐藏，勿重排
  if (buttonState !== 'idle') {
    return
  }

  const findVisible = !isGettingStartedPageUrl(window.location.href)
  const slots = buildSelectionToolbarRenderSlots({
    actions: toolbarActions,
    findVisible
  })

  const buttonById = {
    save: saveButton,
    find: findButton,
    note: noteButton
  } as const

  // 先全部藏起，再按槽位显式挂上可见项（隐藏不占位）
  saveButton.classList.add('is-hidden')
  findButton.classList.add('is-hidden')
  noteButton.classList.add('is-hidden')

  const nodes: Node[] = []
  const visibleLabels: string[] = []
  for (const slot of slots) {
    if (slot.kind === 'divider') {
      const divider = document.createElement('span')
      divider.className = 'divider'
      divider.setAttribute('aria-hidden', 'true')
      nodes.push(divider)
      continue
    }
    const button = buttonById[slot.id]
    button.classList.remove('is-hidden')
    nodes.push(button)
    const label = button.getAttribute('aria-label')?.trim()
    if (label) {
      visibleLabels.push(label)
    }
  }
  statusButton.classList.add('is-hidden')
  nodes.push(statusButton)
  actionsRow.replaceChildren(...nodes)
  actionsRow.setAttribute(
    'aria-label',
    joinToolbarAriaLabels(visibleLabels, getContentScriptUILanguage())
  )
}

function setBusy(busy: boolean): void {
  if (saveButton) {
    saveButton.disabled = busy
  }
  if (findButton) {
    findButton.disabled = busy
  }
  if (noteButton) {
    noteButton.disabled = busy
  }
  if (noteInput) {
    noteInput.disabled = busy
  }
  // 解除 busy 后若仍在确认同线态，按编辑框空态重新同步 save/find
  if (!busy && uiMode === 'region_confirm') {
    syncRegionConfirmSaveEnabled()
  }
}

function showStatus(state: 'saving' | 'saved' | 'error', label: string): void {
  buttonState = state
  if (!statusButton || !actionsRow || !saveButton || !noteButton) {
    return
  }

  setBusy(state === 'saving')
  saveButton.classList.add('is-hidden')
  if (findButton) {
    findButton.classList.add('is-hidden')
  }
  noteButton.classList.add('is-hidden')
  for (const divider of actionsRow.querySelectorAll('.divider')) {
    if (divider instanceof HTMLElement) {
      divider.classList.add('is-hidden')
    }
  }

  statusButton.classList.remove('is-hidden', 'status-button--saved', 'status-button--error')
  if (state === 'saved') {
    statusButton.classList.add('status-button--saved')
  }
  if (state === 'error') {
    statusButton.classList.add('status-button--error')
    hideSavedFeedback()
  }
  statusButton.textContent = label
  // saved/error 仅作状态展示，勿用 disabled 置灰（易误解为不可保存）
  statusButton.disabled = state === 'saving'
  statusButton.setAttribute(
    'aria-disabled',
    state === 'saved' || state === 'error' ? 'true' : 'false'
  )
}

/**
 * 打开存后卡片容器：仅框选缩略图/撤销时调用。
 * 普通划词 / duplicate / 附注保存不走此函数（只出状态条）。
 */
function openSavedCardPanel(input: {
  regionPreviewDataUrl?: string
  /** 非 duplicate 时传入；显示撤销按钮 */
  undoItemId?: string
}): void {
  if (!savedFeedbackPanel) {
    return
  }
  lastSavedItemId = input.undoItemId ?? null

  if (savedRegionThumbEl) {
    if (input.regionPreviewDataUrl) {
      savedRegionThumbEl.src = input.regionPreviewDataUrl
      savedRegionThumbEl.classList.remove('is-hidden')
    } else {
      savedRegionThumbEl.removeAttribute('src')
      savedRegionThumbEl.classList.add('is-hidden')
    }
  }
  if (savedUndoButton) {
    if (input.undoItemId) {
      savedUndoButton.classList.remove('is-hidden')
      savedUndoButton.disabled = false
      setToolbarIconButtonLabel(savedUndoButton, safeT('region_capture_undo') ?? 'Undo')
    } else {
      savedUndoButton.classList.add('is-hidden')
    }
  }

  savedFeedbackPanel.classList.add('is-open')
  hideCaptureEcho()
}

function clearEchoCollapseTimer(): void {
  if (echoCollapseTimer) {
    clearTimeout(echoCollapseTimer)
    echoCollapseTimer = null
  }
  echoCollapseDeadlineMs = null
}

/**
 * 武装回响自动收起；展示期内工具条收起与回响同拍（含暂停后续上剩余时间）。
 */
function armEchoCollapseTimer(ms: number = ECHO_AUTO_COLLAPSE_MS): void {
  clearEchoCollapseTimer()
  // 回响展示期：清掉存后 5s hide，改由本计时统管工具条收起
  clearHideTimer()
  const delayMs = toolbarHideDelayAfterEchoMs(ms)
  echoCollapseRemainingMs = delayMs
  if (delayMs <= 0) {
    hideCaptureEcho()
    hideToolbar()
    return
  }
  const startedAt = Date.now()
  echoCollapseDeadlineMs = startedAt + delayMs
  echoCollapseTimer = setTimeout(() => {
    echoCollapseTimer = null
    echoCollapseDeadlineMs = null
    hideCaptureEcho()
    // 回响收起后同步收工具条，避免卡悬空或条先消失
    hideToolbar()
  }, delayMs)
}

/** 悬停 / 聚焦回响行：暂停收起计时；工具条同期不得收起。 */
function pauseEchoCollapseTimer(): void {
  if (!echoCollapseTimer) {
    return
  }
  echoCollapseRemainingMs = remainingEchoCollapseMs({
    nowMs: Date.now(),
    deadlineMs: echoCollapseDeadlineMs
  })
  clearTimeout(echoCollapseTimer)
  echoCollapseTimer = null
  echoCollapseDeadlineMs = null
  clearHideTimer()
}

/** 移开回响行：按剩余时间继续收起（工具条同拍）。 */
function resumeEchoCollapseTimer(): void {
  if (echoCollapseTimer || !activeEchoPresentation) {
    return
  }
  armEchoCollapseTimer(echoCollapseRemainingMs)
}

/** 当前卡片是否仍有框选缩略图/撤销（无则回响收起后可关面板）。 */
function hasSavedRegionCardContent(): boolean {
  const thumbVisible = Boolean(
    savedRegionThumbEl &&
    !savedRegionThumbEl.classList.contains('is-hidden') &&
    savedRegionThumbEl.getAttribute('src')
  )
  const undoVisible = Boolean(savedUndoButton && !savedUndoButton.classList.contains('is-hidden'))
  return thumbVisible || undoVisible
}

/** 收起回响行（框选缩略图/撤销保留；仅回响开的面板一并关）。 */
function hideCaptureEcho(): void {
  clearEchoCollapseTimer()
  echoCollapseRemainingMs = ECHO_AUTO_COLLAPSE_MS
  activeEchoPresentation = null
  activeEchoTelemetrySession = null
  if (savedEchoTextEl) {
    savedEchoTextEl.textContent = ''
  }
  if (savedEchoEl) {
    savedEchoEl.classList.add('is-slot-empty')
  }
  if (savedEchoOpenButton) {
    savedEchoOpenButton.disabled = false
  }
  if (savedFeedbackPanel && !hasSavedRegionCardContent()) {
    savedFeedbackPanel.classList.remove('is-open')
  }
}

/** 连续保存回响世代号：过期响应丢弃，防串台。 */
let captureEchoGeneration = 0

/** 命中后打开卡片并展示回响；收起计时顺延工具条（悬停/聚焦暂停同拍）。 */
function showCaptureEcho(presentation: CaptureEchoUiPresentation): void {
  if (!savedEchoEl || !savedEchoTextEl || !savedEchoOpenButton || !savedFeedbackPanel) {
    return
  }
  let line: string
  try {
    line = presentation.hasNote
      ? t('selection_toolbar_capture_echo_with_note', [
          presentation.relativeTime,
          presentation.preview
        ])
      : t('selection_toolbar_capture_echo_excerpt', [
          presentation.relativeTime,
          presentation.preview
        ])
  } catch {
    return
  }
  savedEchoTextEl.textContent = line
  savedEchoTextEl.title = line
  setToolbarIconButtonLabel(
    savedEchoOpenButton,
    safeT('selection_toolbar_capture_echo_open_aria') ?? 'Open the related saved item'
  )
  savedEchoOpenButton.disabled = false
  savedFeedbackPanel.classList.add('is-open')
  savedEchoEl.classList.remove('is-slot-empty')
  activeEchoPresentation = presentation
  activeEchoTelemetrySession = null
  armEchoCollapseTimer(ECHO_AUTO_COLLAPSE_MS)

  // DOM 已写入后再记 shown（未展示不计）
  void recordCaptureEchoShownViaBackground({
    memoryItemId: presentation.memoryItemId,
    tier: presentation.tier
  })
    .then(response => {
      if (!response?.ok || !('telemetrySession' in response) || !response.telemetrySession) {
        return
      }
      if (activeEchoPresentation?.memoryItemId !== presentation.memoryItemId) {
        return
      }
      activeEchoTelemetrySession = response.telemetrySession
    })
    .catch(() => {
      // 埋点失败不挡回响
    })
}

/**
 * 保存成功后异步查旧存；不 await、不阻塞保存态。
 * 查到时若存后窗口已过（工具条已收）则丢弃；异常静默。
 * 解析与候选池检索在 SW（RESOLVE_CAPTURE_ECHO），本文件不拖 core/recall 重依赖。
 */
function scheduleCaptureEchoAfterSave(input: { selectedText: string; savedItemId?: string }): void {
  // content 早退：关开关不发 RESOLVE_CAPTURE_ECHO（SW 仍有第二道闸）
  if (!captureEchoEnabled) {
    return
  }
  const selectedText = input.selectedText.trim().slice(0, CAPTURE_ECHO_SELECTED_TEXT_MAX)
  if (!selectedText) {
    return
  }
  const generation = ++captureEchoGeneration
  void (async () => {
    try {
      if (!ensureLiveContext() || !captureEchoEnabled) {
        return
      }
      const response = await resolveCaptureEchoViaBackground({
        selectedText,
        ...(input.savedItemId ? { excludeItemId: input.savedItemId } : {}),
        locale: getContentScriptUILanguage()
      })
      if (generation !== captureEchoGeneration) {
        return
      }
      if (!ensureLiveContext()) {
        return
      }
      if (!savedFeedbackWindowOpen || !response?.ok || !('echo' in response)) {
        return
      }
      const presentation = response.echo
      const plan = planCaptureEchoUi({
        savedWindowOpen: savedFeedbackWindowOpen,
        presentation
      })
      if (!plan.show || generation !== captureEchoGeneration) {
        return
      }
      showCaptureEcho(plan.presentation)
    } catch {
      // 回响失败不得改保存结果、不出 error 态
    }
  })()
}

/** 展开参考：打开旧条目详情（摘录→detail.html；书签→原 URL）。 */
async function handleCaptureEchoOpenClick(): Promise<void> {
  if (!ensureLiveContext() || !activeEchoPresentation) {
    return
  }
  const presentation = activeEchoPresentation
  const session = activeEchoTelemetrySession
  if (session) {
    void recordCaptureEchoOpenClickedViaBackground(session).catch(() => {
      // 埋点失败不挡导航
    })
  }
  if (savedEchoOpenButton) {
    savedEchoOpenButton.disabled = true
  }
  try {
    const href = presentation.openHref
    void recordMemoryOpen({ id: presentation.memoryItemId }).catch(() => {
      // 打开计数失败不挡导航
    })
    const response = await navigateActiveTab({
      url: href,
      disposition: 'newForegroundTab'
    })
    if (!ensureLiveContext()) {
      return
    }
    if (response?.ok) {
      hideCaptureEcho()
      hideToolbar()
      return
    }
  } catch {
    // 静默：不改保存态
  }
  if (savedEchoOpenButton) {
    savedEchoOpenButton.disabled = false
  }
}

/** 预填开 Side Panel（不自动发）；成功收起浮层，失败报错。 */
async function openRecallWithPrefill(prefill: string): Promise<boolean> {
  const openFailedLabel =
    safeT('selection_toolbar_open_recall_failed') ?? 'Could not open the side panel.'
  try {
    // 预填交给 SW：先开火开壳再写 session（content 先 await storage 会丢手势且与 Panel mount 竞态）。
    const response = await openRecallShell({ clue: prefill, autoSubmit: false })
    if (!ensureLiveContext()) {
      return false
    }
    if (response?.ok) {
      hideToolbar()
      return true
    }
    showStatus('error', openFailedLabel)
    scheduleHideToolbar(3200)
    return false
  } catch (error) {
    if (isContextInvalidatedError(error) || !isExtensionContextValid()) {
      teardown()
      return false
    }
    showStatus('error', openFailedLabel)
    scheduleHideToolbar(3200)
    return false
  }
}

/**
 * 划选「用这段来找」：选区 → composer 预填（可改、不自动发）。
 * 不要求先 Capture；找的是库里已有痕迹，不是「刚划的这段本身」。
 */
async function handleFindWithSelectionClick(): Promise<void> {
  if (!ensureLiveContext() || !findButton || buttonState === 'saving') {
    return
  }
  if (isGettingStartedPageUrl(window.location.href)) {
    return
  }

  clearHideTimer()

  // 框选确认同线：clue 来自编辑框规范文本；空文本与 save 同步不触发
  if (regionConfirmExtracted && regionConfirmInput && regionConfirmResolve) {
    // 框选确认层动作不发 selection-gesture action
    const built = buildRegionConfirmSelection(regionConfirmInput.value, {
      ...(regionConfirmExtracted.contextBefore
        ? { contextBefore: regionConfirmExtracted.contextBefore }
        : {}),
      ...(regionConfirmExtracted.contextAfter
        ? { contextAfter: regionConfirmExtracted.contextAfter }
        : {})
    })
    if (!built) {
      syncRegionConfirmSaveEnabled()
      return
    }
    const prefill = buildRecallPrefillClue(built.selectedText)
    if (!prefill) {
      showStatus('error', safeT('selection_toolbar_selection_gone') ?? 'Selection is gone')
      scheduleHideToolbar(1600)
      return
    }
    // 埋点：仅 source，不带选区/clue；失败静默，不挡开壳
    void recordSelectionFindClickedViaBackground({ source: 'region_confirm' }).catch(() => {})
    const openingLabel = safeT('selection_toolbar_opening_recall') ?? 'Opening…'
    const previousTitle = findButton.title
    const previousAria = findButton.getAttribute('aria-label') ?? previousTitle
    findButton.disabled = true
    findButton.title = openingLabel
    findButton.setAttribute('aria-label', openingLabel)
    findButton.setAttribute('aria-busy', 'true')
    const ok = await openRecallWithPrefill(prefill)
    // 开壳成功会 hideToolbar → 取消确认（不落库）；失败则恢复禁用态
    if (!ok && findButton) {
      findButton.title = previousTitle
      findButton.setAttribute('aria-label', previousAria)
      findButton.removeAttribute('aria-busy')
      syncRegionConfirmSaveEnabled()
    }
    return
  }

  emitSelectionGestureActionIfNeeded()
  capturePendingSelection()
  const selectedText = pendingCapture?.selectedText || getSelectedText()
  const prefill = buildRecallPrefillClue(selectedText)
  if (!prefill) {
    showStatus('error', safeT('selection_toolbar_selection_gone') ?? 'Selection is gone')
    scheduleHideToolbar(1600)
    return
  }

  // 埋点：仅 source，不带选区/clue；失败静默，不挡开壳
  void recordSelectionFindClickedViaBackground({ source: 'selection' }).catch(() => {})
  const openingLabel = safeT('selection_toolbar_opening_recall') ?? 'Opening…'
  const previousTitle = findButton.title
  const previousAria = findButton.getAttribute('aria-label') ?? previousTitle
  findButton.disabled = true
  findButton.title = openingLabel
  findButton.setAttribute('aria-label', openingLabel)
  findButton.setAttribute('aria-busy', 'true')
  const ok = await openRecallWithPrefill(prefill)
  if (!ok && findButton) {
    findButton.disabled = false
    findButton.title = previousTitle
    findButton.setAttribute('aria-label', previousAria)
    findButton.removeAttribute('aria-busy')
  }
}

/** 关闭存后卡片并结束存后窗口（状态条停留窗口一并视为结束）。 */
function hideSavedFeedback(): void {
  savedFeedbackWindowOpen = false
  if (savedFeedbackPanel) {
    savedFeedbackPanel.classList.remove('is-open')
  }
  if (savedRegionThumbEl) {
    savedRegionThumbEl.removeAttribute('src')
    savedRegionThumbEl.classList.add('is-hidden')
  }
  if (savedUndoButton) {
    savedUndoButton.classList.add('is-hidden')
    savedUndoButton.disabled = false
  }
  hideCaptureEcho()
  lastSavedItemId = null
}

function resetActionsView(): void {
  // 确认同线打开时被收起 → 视为取消（不落库）；附注子态下 resolve 仍在则一并取消
  if (regionConfirmResolve) {
    resolveRegionConfirm(null)
  }
  buttonState = 'idle'
  uiMode = 'actions'
  setBusy(false)
  hideSavedFeedback()
  hideRegionConfirmUi()

  if (actionsRow) {
    actionsRow.classList.remove('is-hidden')
  }
  if (statusButton) {
    statusButton.classList.add('is-hidden')
    statusButton.classList.remove('status-button--saved', 'status-button--error')
    statusButton.textContent = ''
  }
  // 按配置重挂可见动作（含 find GS 规则）；隐藏项不占位
  syncConfigurableToolbarLayout()
  if (notePanel) {
    notePanel.classList.remove('is-open')
  }
  // 收起前 stash 非空附注草稿（所有收起路径经此；保存成功前会先清 noteInput）
  if (noteInput && shouldStashNoteDraft(noteInput.value)) {
    pendingNoteDraft = {
      selectedText: pendingCapture?.selectedText ?? '',
      note: noteInput.value
    }
  }
  if (noteInput) {
    noteInput.value = ''
  }
}

function openNotePanel(): void {
  if (!ensureLiveContext() || buttonState === 'saving') {
    return
  }
  ensureToolbarHost()
  if (!notePanel || !noteInput) {
    return
  }

  // 框选确认同线：正文来自编辑框；空文本不打开附注
  if (regionConfirmExtracted && regionConfirmInput && regionConfirmResolve) {
    // 框选确认层动作不发 selection-gesture action
    const text = regionConfirmInput.value.trim()
    if (!text) {
      syncRegionConfirmSaveEnabled()
      regionConfirmInput.focus()
      return
    }
    const anchor = regionConfirmAnchor ?? {
      top: 80,
      left: 80,
      width: 40,
      height: 20
    }
    pendingCapture = {
      selectedText: text,
      anchorRect: anchor,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      ...(regionConfirmExtracted.contextBefore
        ? { contextBefore: regionConfirmExtracted.contextBefore }
        : {}),
      ...(regionConfirmExtracted.contextAfter
        ? { contextAfter: regionConfirmExtracted.contextAfter }
        : {})
    }
  } else {
    // 必须在 textarea.focus() 之前快照：聚焦会清掉页内选区
    snapshotPendingSelectionRange()
    capturePendingSelection()
    emitSelectionGestureActionIfNeeded()
  }
  if (!pendingCapture?.selectedText) {
    const gone = safeT('selection_toolbar_selection_gone')
    if (gone !== null) {
      showStatus('error', gone)
      scheduleHideToolbar(1600)
    }
    return
  }

  // 同选区恢复草稿；不同选区丢弃旧草稿
  const restored = matchNoteDraft(pendingNoteDraft, pendingCapture.selectedText)
  if (restored !== null) {
    noteInput.value = restored
    pendingNoteDraft = null
    noteInput.setSelectionRange(0, 0)
    noteInput.scrollTop = 0
  } else {
    pendingNoteDraft = null
    noteInput.value = ''
  }

  uiMode = 'note'
  notePanel.classList.add('is-open')
  const liveRect = getSelectionRect()
  const anchor = liveRect ?? pendingCapture.anchorRect
  positionToolbar(anchor, 120)
  noteInput.focus()
}

/** Escape 离开附注：完整收起浮层并还原页内选区焦点（不留无选区悬空条）。 */
function dismissNotePanelOnEscape(): void {
  if (buttonState === 'saving') {
    return
  }
  // 框选确认旁路附注：Esc 回到确认同线（非整次取消）
  if (regionConfirmResolve && regionConfirmExtracted && regionConfirmPanel) {
    closeNotePanel()
    return
  }
  if (noteInput && shouldStashNoteDraft(noteInput.value) && pendingCapture?.selectedText) {
    pendingNoteDraft = {
      selectedText: pendingCapture.selectedText,
      note: noteInput.value
    }
  }
  hideToolbar()
  restorePendingSelectionRangeBestEffort()
}

function snapshotPendingSelectionRange(): void {
  try {
    const selection = window.getSelection()
    if (selection && selection.rangeCount > 0) {
      pendingSelectionRange = selection.getRangeAt(0).cloneRange()
      return
    }
  } catch {
    // ignore
  }
  pendingSelectionRange = null
}

function restorePendingSelectionRangeBestEffort(): void {
  const range = pendingSelectionRange
  pendingSelectionRange = null
  if (!range) {
    return
  }
  try {
    const selection = window.getSelection()
    if (!selection) {
      return
    }
    selection.removeAllRanges()
    selection.addRange(range)
  } catch {
    // 节点已卸或跨文档选区：忽略
  }
}

function closeNotePanel(): void {
  if (buttonState === 'saving') {
    return
  }
  // 从框选确认打开的附注：取消附注后回到确认同线（不取消整次框选）
  if (regionConfirmResolve && regionConfirmExtracted && regionConfirmPanel) {
    if (noteInput && shouldStashNoteDraft(noteInput.value)) {
      pendingNoteDraft = {
        selectedText: pendingCapture?.selectedText ?? '',
        note: noteInput.value
      }
    }
    if (noteInput) {
      noteInput.value = ''
    }
    notePanel?.classList.remove('is-open')
    uiMode = 'region_confirm'
    regionConfirmPanel.classList.add('is-open')
    const anchor = regionConfirmAnchor ??
      pendingCapture?.anchorRect ?? { top: 80, left: 80, width: 40, height: 20 }
    positionToolbar(anchor, 200)
    syncRegionConfirmSaveEnabled()
    regionConfirmInput?.focus()
    return
  }
  resetActionsView()
  const rect = getSelectionRect() ?? pendingCapture?.anchorRect
  if (rect && hostElement) {
    positionToolbar(rect, 36)
  }
}

function positionToolbar(
  rect: { top: number; left: number; width: number; height: number },
  estimatedHeight: number,
  pointer: { x: number; y: number } | null = null
): void {
  if (!hostElement) {
    return
  }
  // 先显示再量宽：display:none 时 offsetWidth 为 0
  hostElement.style.display = 'block'
  const toolbarWidth = shellElement?.offsetWidth || 320
  const anchor = computeSelectionToolbarAnchor(rect, {
    estimatedHeight,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    toolbarWidth,
    ...(pointer ? { pointer } : {})
  })
  hostElement.style.top = `${anchor.top}px`
  hostElement.style.left = `${anchor.left}px`
}

/** 附注模式滚动：按快照锚点跟随；滚出视口则收起（走草稿 stash）。 */
function repositionNoteToolbar(): void {
  if (uiMode !== 'note' || !pendingCapture) {
    return
  }
  const next = resolveScrolledSelectionAnchor({
    snapshotRect: pendingCapture.anchorRect,
    snapshotScroll: { x: pendingCapture.scrollX, y: pendingCapture.scrollY },
    currentScroll: { x: window.scrollX, y: window.scrollY },
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight
  })
  if (!next) {
    closeNotePanel()
    return
  }
  positionToolbar(next, 120)
}

function hideToolbar(): void {
  clearShowTimer()
  clearHideTimer()
  lastPointerAnchor = null
  lastShownGestureSession = null
  if (hostElement) {
    hostElement.style.display = 'none'
  }
  resetActionsView()
  clearPendingCapture()
}

/**
 * 菜单真正展示后发 selection-gesture shown（DEV）；同选区文本不重复发。
 */
function emitSelectionGestureShownIfNeeded(
  gestureSource: Exclude<SelectionGestureSource, 'dblclick-suppressed'>,
  selectedText: string
): void {
  if (!selectedText) {
    return
  }
  if (lastShownGestureSession?.selectedText === selectedText) {
    return
  }
  const lengthBucket = selectionLengthBucket(selectedText)
  sendSelectionGestureSample?.({
    selectionSource: gestureSource,
    selectionLengthBucket: lengthBucket,
    selectionMenuOutcome: 'shown'
  })
  lastShownGestureSession = {
    source: gestureSource,
    lengthBucket,
    selectedText,
    actionEmitted: false
  }
}

/** 用户对已展示菜单点 save/find/note：同一次展示只发一次 action。 */
function emitSelectionGestureActionIfNeeded(): void {
  const session = lastShownGestureSession
  if (!session || session.actionEmitted) {
    return
  }
  sendSelectionGestureSample?.({
    selectionSource: session.source,
    selectionLengthBucket: session.lengthBucket,
    selectionMenuOutcome: 'action'
  })
  session.actionEmitted = true
}

/**
 * 抑制后 30s 内快捷键保存/附注且选区文本完全一致 → 误伤回收 action；只发一次。
 * 旁路 fire-and-forget，不改调用方返回值与时序。
 */
function maybeEmitSuppressedRecoveryAction(currentSelectedText: string): void {
  const recovery = suppressedGestureRecovery
  if (!recovery || recovery.actionEmitted) {
    return
  }
  if (Date.now() >= recovery.expiresAt) {
    suppressedGestureRecovery = null
    return
  }
  if (currentSelectedText !== recovery.selectedText) {
    suppressedGestureRecovery = null
    return
  }
  sendSelectionGestureSample?.({
    selectionSource: 'dblclick-suppressed',
    selectionLengthBucket: recovery.lengthBucket,
    selectionMenuOutcome: 'action'
  })
  suppressedGestureRecovery = null
}

/** 选区变化或超时后清掉抑制回收记录（原文不进探针）。 */
function clearSuppressedRecoveryIfStaleOrChanged(currentSelectedText: string): void {
  const recovery = suppressedGestureRecovery
  if (!recovery) {
    return
  }
  if (Date.now() >= recovery.expiresAt || currentSelectedText !== recovery.selectedText) {
    suppressedGestureRecovery = null
  }
}

function showToolbarAt(
  rect: DOMRect,
  gestureSource: Exclude<SelectionGestureSource, 'dblclick-suppressed'>
): void {
  if (!ensureLiveContext()) {
    return
  }
  ensureToolbarHost()
  if (!hostElement) {
    return
  }

  resetActionsView()
  capturePendingSelection()
  // 有 mouseup 点则锚释放点；键盘选区 lastPointerAnchor 为 null → 选区矩形回落
  positionToolbar(rect, 36, lastPointerAnchor)
  const shownText = pendingCapture?.selectedText || getSelectedText()
  emitSelectionGestureShownIfNeeded(gestureSource, shownText)
}

function scheduleHideToolbar(delayMs = 0): void {
  clearHideTimer()
  hidePauseDepth = 0
  const remaining = Math.max(0, delayMs)
  hideRemainingMs = remaining
  if (remaining === 0) {
    runGuarded(() => {
      hideToolbar()
    })
    return
  }
  hideDeadlineMs = Date.now() + remaining
  hideTimer = setTimeout(() => {
    hideTimer = null
    hideDeadlineMs = null
    hideRemainingMs = 0
    hidePauseDepth = 0
    runGuarded(() => {
      hideToolbar()
    })
  }, remaining)
}

type PersistExcerptInput = {
  selectedText: string
  contextBefore?: string
  contextAfter?: string
  note?: string
  captureEntry: CaptureEntry
  regionCapture?: {
    rect: { x: number; y: number; width: number; height: number }
    viewport: { width: number; height: number }
    devicePixelRatio: number
  }
  /** 框选：显示缩略图 + 撤销；隐藏 try-recall */
  regionMode?: boolean
}

/**
 * 划词与框选共用的保存链（禁止复制一份保存代码）。
 * @returns true 表示保存响应 ok（含 duplicate）
 */
async function persistExcerptCapture(input: PersistExcerptInput): Promise<boolean> {
  if (!ensureLiveContext() || buttonState === 'saving') {
    return false
  }

  try {
    // 缺 key 用英文兜底，不卡 saving；仅扩展上下文失效才中止
    if (!ensureLiveContext()) {
      return false
    }
    const saving = safeT('selection_toolbar_saving') ?? 'Saving…'
    if (notePanel) {
      notePanel.classList.remove('is-open')
    }
    showStatus('saving', saving)

    const response = await captureTextExcerpt({
      selectedText: input.selectedText,
      sourceUrl: window.location.href,
      pageTitle: document.title,
      ...(input.contextBefore ? { contextBefore: input.contextBefore } : {}),
      ...(input.contextAfter ? { contextAfter: input.contextAfter } : {}),
      ...(input.note === undefined ? {} : { note: input.note }),
      captureEntry: input.captureEntry,
      ...(input.regionCapture ? { regionCapture: input.regionCapture } : {})
    })

    if (!ensureLiveContext()) {
      return false
    }

    if (!response?.ok) {
      let message = safeT('selection_toolbar_failed')
      if (message === null) {
        return false
      }
      if (
        response &&
        'errorCode' in response &&
        isContentScriptMemoryErrorCode(response.errorCode)
      ) {
        try {
          message = contentScriptMemoryError(response.errorCode)
        } catch (error) {
          if (isContextInvalidatedError(error) || !isExtensionContextValid()) {
            teardown()
            return false
          }
          throw error
        }
      }
      showStatus('error', message)
      scheduleHideToolbar(1800)
      return false
    }

    const isDuplicate = response && 'duplicate' in response && response.duplicate === true
    const saved = isDuplicate
      ? safeT('selection_toolbar_saved_duplicate')
      : safeT('selection_toolbar_saved')
    if (saved === null) {
      return false
    }
    if (noteInput) {
      noteInput.value = ''
    }
    showStatus('saved', saved)

    try {
      if (isGettingStartedPageUrl(window.location.href)) {
        await writeRecallPrefill('')
      }
    } catch {
      // storage 失败不影响存后状态条
    }

    const regionPreviewDataUrl =
      response &&
      'regionPreviewDataUrl' in response &&
      typeof response.regionPreviewDataUrl === 'string'
        ? response.regionPreviewDataUrl
        : undefined
    const undoItemId =
      !isDuplicate && input.regionMode && response && 'item' in response
        ? response.item.id
        : undefined

    // 存后窗口开：状态条停留 + 回响到达门；卡片仅框选缩略图/撤销才开
    savedFeedbackWindowOpen = true
    if (regionPreviewDataUrl || undoItemId) {
      openSavedCardPanel({
        ...(regionPreviewDataUrl ? { regionPreviewDataUrl } : {}),
        ...(undoItemId ? { undoItemId } : {})
      })
    }

    const savedItemId =
      response && 'item' in response && response.item?.id ? response.item.id : undefined
    // 回响在 saved 态之后异步触发：不 await，不阻塞状态条；命中才开卡。
    scheduleCaptureEchoAfterSave({
      selectedText: input.selectedText,
      ...(savedItemId ? { savedItemId } : {})
    })

    clearPageSelection()
    clearPendingCapture()
    scheduleHideToolbar(SAVED_FEEDBACK_HIDE_MS)
    return true
  } catch (error) {
    if (isContextInvalidatedError(error) || !isExtensionContextValid()) {
      teardown()
      return false
    }
    const failed = safeT('selection_toolbar_failed')
    if (failed === null) {
      return false
    }
    showStatus('error', failed)
    scheduleHideToolbar(1800)
    return false
  }
}

async function handleSaveClick(
  options: {
    withNote?: boolean
    captureEntry?: CaptureEntry
  } = {}
): Promise<boolean> {
  if (!ensureLiveContext() || buttonState === 'saving') {
    return false
  }

  // 框选确认同线（含从确认打开的附注）：正文走编辑框 → submitRegionConfirm → 随后 persist
  if (regionConfirmExtracted && regionConfirmResolve) {
    // 框选确认层动作不发 selection-gesture action
    if (options.withNote) {
      const raw = noteInput?.value.trim() ?? ''
      if (!raw) {
        noteInput?.focus()
        return false
      }
      regionConfirmNote = raw.slice(0, NOTE_MAX_LENGTH)
    } else {
      regionConfirmNote = undefined
    }
    return submitRegionConfirm()
  }

  emitSelectionGestureActionIfNeeded()

  const capture = resolveCaptureForSave()
  const selectedText = capture?.selectedText ?? ''
  if (!selectedText) {
    const gone = safeT('selection_toolbar_selection_gone')
    if (gone === null) {
      return false
    }
    if (notePanel) {
      notePanel.classList.remove('is-open')
    }
    showStatus('error', gone)
    scheduleHideToolbar(1600)
    return false
  }

  let note: string | undefined
  if (options.withNote) {
    const raw = noteInput?.value.trim() ?? ''
    if (!raw) {
      noteInput?.focus()
      return false
    }
    note = raw.slice(0, NOTE_MAX_LENGTH)
  }

  return persistExcerptCapture({
    selectedText,
    ...(capture?.contextBefore ? { contextBefore: capture.contextBefore } : {}),
    ...(capture?.contextAfter ? { contextAfter: capture.contextAfter } : {}),
    ...(note === undefined ? {} : { note }),
    captureEntry:
      options.captureEntry ??
      (isGettingStartedPageUrl(window.location.href) ? 'getting_started' : 'selection_toolbar')
  })
}

function waitTwoAnimationFrames(): Promise<void> {
  return new Promise(resolve => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve()
      })
    })
  })
}

/** 框选保存成功后的撤销（DELETE_MEMORY_ITEM；绝不用于 duplicate）。 */
async function handleRegionCaptureUndo(): Promise<void> {
  if (!ensureLiveContext() || !lastSavedItemId) {
    return
  }
  const itemId = lastSavedItemId
  const undoLabel = safeT('region_capture_undo') ?? 'Undo'
  const undoingLabel = safeT('region_capture_undoing') ?? 'Undoing…'
  if (savedUndoButton) {
    savedUndoButton.disabled = true
    setToolbarIconButtonLabel(savedUndoButton, undoingLabel)
  }
  try {
    const response = await deleteMemoryItem({ id: itemId })
    if (!ensureLiveContext()) {
      return
    }
    if (!response?.ok) {
      if (savedUndoButton) {
        savedUndoButton.disabled = false
        setToolbarIconButtonLabel(savedUndoButton, undoLabel)
      }
      let message = safeT('selection_toolbar_failed') ?? 'Failed'
      if (
        response &&
        'errorCode' in response &&
        isContentScriptMemoryErrorCode(response.errorCode)
      ) {
        try {
          message = contentScriptMemoryError(response.errorCode)
        } catch {
          // keep fallback
        }
      }
      showStatus('error', message)
      scheduleHideToolbar(1800)
      return
    }
    const undone = safeT('region_capture_undone') ?? 'Undone'
    showStatus('saved', undone)
    hideSavedFeedback()
    scheduleHideToolbar(1600)
  } catch (error) {
    if (isContextInvalidatedError(error) || !isExtensionContextValid()) {
      teardown()
      return
    }
    if (savedUndoButton) {
      savedUndoButton.disabled = false
      setToolbarIconButtonLabel(savedUndoButton, undoLabel)
    }
    showStatus('error', safeT('selection_toolbar_failed') ?? 'Failed')
    scheduleHideToolbar(1800)
  }
}

/** 确认同线：空文本时禁用工具条 save/find 并显示空文本提示。 */
function syncRegionConfirmSaveEnabled(): void {
  if (!regionConfirmInput) {
    return
  }
  const empty = regionConfirmInput.value.trim().length === 0
  if (saveButton) {
    saveButton.disabled = empty
  }
  if (findButton) {
    findButton.disabled = empty
  }
  if (regionConfirmEmptyEl) {
    if (empty) {
      regionConfirmEmptyEl.classList.remove('is-hidden')
    } else {
      regionConfirmEmptyEl.classList.add('is-hidden')
    }
  }
}

/** 仅拆确认编辑区 DOM 态（不 resolve Promise；resolve 由调用方负责）。 */
function hideRegionConfirmUi(): void {
  if (regionConfirmPanel) {
    regionConfirmPanel.classList.remove('is-open')
  }
  if (regionConfirmThumbEl) {
    regionConfirmThumbEl.removeAttribute('src')
    regionConfirmThumbEl.classList.add('is-hidden')
  }
  if (regionConfirmInput) {
    regionConfirmInput.value = ''
  }
  if (regionConfirmEmptyEl) {
    regionConfirmEmptyEl.classList.add('is-hidden')
  }
  regionConfirmExtracted = null
  regionConfirmAnchor = null
  if (actionsRow) {
    actionsRow.classList.remove('is-hidden')
  }
  // 恢复工具条按钮可用（非 busy 时）
  if (buttonState === 'idle') {
    if (saveButton) {
      saveButton.disabled = false
    }
    if (findButton) {
      findButton.disabled = false
    }
  }
}

/** 结束确认同线：resolve 等待中的 Promise，并收起编辑区。 */
function resolveRegionConfirm(value: NormalizedTextExcerptSelection | null): void {
  const resolve = regionConfirmResolve
  regionConfirmResolve = null
  if (uiMode === 'region_confirm' || uiMode === 'note') {
    uiMode = 'actions'
  }
  // 取消时清附注旁路；确认保存时旁路留给随后 persist 读取
  if (value === null) {
    regionConfirmNote = undefined
  }
  hideRegionConfirmUi()
  resolve?.(value)
}

/**
 * 工具条保存 / Cmd+Enter：规范编辑框文本后 resolve；空文本则留在同线态。
 * @returns 是否已提交（false = 空文本或未就绪）
 */
function submitRegionConfirm(): boolean {
  if (!regionConfirmInput || !regionConfirmExtracted || buttonState === 'saving') {
    return false
  }
  const built = buildRegionConfirmSelection(regionConfirmInput.value, {
    ...(regionConfirmExtracted.contextBefore
      ? { contextBefore: regionConfirmExtracted.contextBefore }
      : {}),
    ...(regionConfirmExtracted.contextAfter
      ? { contextAfter: regionConfirmExtracted.contextAfter }
      : {})
  })
  if (!built) {
    syncRegionConfirmSaveEnabled()
    regionConfirmInput.focus()
    return false
  }
  // 先取出规范结果，再 resolve（resolve 会清 regionConfirmExtracted）
  resolveRegionConfirm(built)
  return true
}

/**
 * 打开框选确认同线（工具条 + 下方编辑区）；返回校对后的选区，或 null（取消）。
 * 打开期间 regionCaptureInFlight 由调用方保持 true。
 */
function openRegionConfirmPanel(input: {
  extracted: RegionCaptureExtracted
  previewDataUrl?: string
  anchor: { top: number; left: number; width: number; height: number }
}): Promise<NormalizedTextExcerptSelection | null> {
  // 若上一次确认未结束，先取消
  if (regionConfirmResolve) {
    resolveRegionConfirm(null)
  }
  ensureToolbarHost()
  if (!regionConfirmPanel || !regionConfirmInput) {
    return Promise.resolve(null)
  }

  clearHideTimer()
  hideSavedFeedback()
  if (notePanel) {
    notePanel.classList.remove('is-open')
  }
  // 同线：工具条保持可见（不再隐藏 actionsRow）
  if (actionsRow) {
    actionsRow.classList.remove('is-hidden')
  }
  if (statusButton) {
    statusButton.classList.add('is-hidden')
    statusButton.classList.remove('status-button--saved', 'status-button--error')
    statusButton.textContent = ''
  }
  buttonState = 'idle'

  regionConfirmExtracted = input.extracted
  regionConfirmAnchor = input.anchor
  regionConfirmNote = undefined
  regionConfirmInput.value = input.extracted.selectedText
  if (regionConfirmThumbEl) {
    if (input.previewDataUrl) {
      regionConfirmThumbEl.src = input.previewDataUrl
      regionConfirmThumbEl.classList.remove('is-hidden')
    } else {
      regionConfirmThumbEl.removeAttribute('src')
      regionConfirmThumbEl.classList.add('is-hidden')
    }
  }
  if (regionConfirmEmptyEl) {
    regionConfirmEmptyEl.textContent = safeT('region_capture_confirm_empty') ?? 'No text to save'
  }

  uiMode = 'region_confirm'
  syncConfigurableToolbarLayout()
  syncRegionConfirmSaveEnabled()
  regionConfirmPanel.classList.add('is-open')
  positionToolbar(input.anchor, 200)
  // 停在顶部 / 首字，避免 setSelectionRange(末尾) 把长文滚到底部
  regionConfirmInput.scrollTop = 0
  regionConfirmInput.focus()
  regionConfirmInput.setSelectionRange(0, 0)

  return new Promise(resolve => {
    regionConfirmResolve = resolve
  })
}

/** SW → START_REGION_CAPTURE：挂浮层 → 提取 → 确认层 → 用户确认后保存。 */
async function handleStartRegionCapture(): Promise<ContentStartRegionCaptureResponse> {
  if (!ensureLiveContext()) {
    return { ok: true }
  }
  if (regionCaptureInFlight) {
    return { ok: true }
  }
  if (!isSavablePageUrl(window.location.href)) {
    handleShowSelectionError('CAPTURE_UNSAVABLE_PAGE')
    return { ok: true }
  }

  regionCaptureInFlight = true
  try {
    const outcome = await startRegionCaptureOverlay({ colorModePreference })
    if (!ensureLiveContext()) {
      return { ok: true }
    }
    if (outcome.status === 'cancelled') {
      return { ok: true }
    }
    if (outcome.status === 'empty') {
      ensureToolbarHost()
      const empty = safeT('region_capture_empty') ?? 'No text to save in that region'
      const anchor = {
        top: 80,
        left: Math.max(40, window.innerWidth / 2 - 80),
        width: 40,
        height: 20
      }
      positionToolbar(anchor, 36)
      showStatus('error', empty)
      scheduleHideToolbar(1800)
      return { ok: true }
    }

    // 浮层已拆除后再截图，避免拍进框选遮罩
    await waitTwoAnimationFrames()
    if (!ensureLiveContext()) {
      return { ok: true }
    }

    let previewDataUrl: string | undefined
    try {
      const preview = await captureRegionPreview({
        rect: outcome.extracted.regionCapture.rect,
        viewport: outcome.extracted.regionCapture.viewport,
        devicePixelRatio: outcome.extracted.regionCapture.devicePixelRatio,
        expectedUrl: window.location.href
      })
      if (preview?.ok) {
        previewDataUrl = preview.dataUrl
      }
    } catch {
      // 预览失败不挡确认层
    }
    if (!ensureLiveContext()) {
      return { ok: true }
    }

    const anchor = {
      top: Math.max(16, outcome.extracted.regionCapture.rect.y),
      left: Math.max(16, outcome.extracted.regionCapture.rect.x),
      width: Math.max(40, outcome.extracted.regionCapture.rect.width),
      height: 20
    }
    const confirmed = await openRegionConfirmPanel({
      extracted: outcome.extracted,
      ...(previewDataUrl ? { previewDataUrl } : {}),
      anchor
    })
    if (!ensureLiveContext()) {
      return { ok: true }
    }
    if (!confirmed) {
      regionConfirmNote = undefined
      hideToolbar()
      return { ok: true }
    }

    // 附注旁路：从确认同线附注面板带入（无附注则为 undefined）
    const noteFromConfirm = regionConfirmNote
    regionConfirmNote = undefined

    await persistExcerptCapture({
      selectedText: confirmed.selectedText,
      ...(confirmed.contextBefore ? { contextBefore: confirmed.contextBefore } : {}),
      ...(confirmed.contextAfter ? { contextAfter: confirmed.contextAfter } : {}),
      ...(noteFromConfirm === undefined ? {} : { note: noteFromConfirm }),
      captureEntry: 'region_capture',
      regionCapture: outcome.extracted.regionCapture,
      regionMode: true
    })
    return { ok: true }
  } finally {
    regionCaptureInFlight = false
  }
}

/** 保存成功后清掉页内选区高亮（与浮层收起一起给「已收进」反馈）。 */
function clearPageSelection(): void {
  try {
    window.getSelection()?.removeAllRanges()
  } catch {
    // 部分页面 Selection API 可能抛错，忽略
  }
}

/** 快捷键：保存当前选区（无附注）。无选区则静默忽略。 */
async function handleShortcutSave(): Promise<ContentSelectionCommandResponse> {
  if (!ensureLiveContext()) {
    return { ok: false, errorCode: 'SELECTION_COMMAND_FAILED' }
  }
  if (!isSavablePageUrl(window.location.href)) {
    return { ok: false, errorCode: 'CAPTURE_UNSAVABLE_PAGE' }
  }

  // 抑制误伤回收：与抑制时同用 getSelectedText() 比对；旁路不改返回值与时序
  maybeEmitSuppressedRecoveryAction(getSelectedText())

  clearPendingCapture()
  capturePendingSelection()
  if (!pendingCapture?.selectedText) {
    return { ok: true, skipped: true }
  }

  ensureToolbarHost()
  positionToolbar(pendingCapture.anchorRect, 36)
  const saved = await handleSaveClick({ captureEntry: 'shortcut' })
  return saved ? { ok: true } : { ok: false, errorCode: 'SELECTION_COMMAND_FAILED' }
}

/** 快捷键：打开附注面板（先快照选区）。无选区则静默忽略。 */
async function handleShortcutOpenNote(): Promise<ContentSelectionCommandResponse> {
  if (!ensureLiveContext()) {
    return { ok: false, errorCode: 'SELECTION_COMMAND_FAILED' }
  }
  if (!isSavablePageUrl(window.location.href)) {
    return { ok: false, errorCode: 'CAPTURE_UNSAVABLE_PAGE' }
  }

  // 抑制误伤回收：与抑制时同用 getSelectedText() 比对；旁路不改返回值与时序
  maybeEmitSuppressedRecoveryAction(getSelectedText())

  clearPendingCapture()
  capturePendingSelection()
  if (!pendingCapture?.selectedText) {
    return { ok: true, skipped: true }
  }

  openNotePanel()
  return { ok: true }
}

/** 右键等路径失败：页内浮层展示具体原因（浮层关闭时不强弹）。 */
function handleShowSelectionError(errorCode: string): boolean {
  if (!ensureLiveContext() || !toolbarEnabled) {
    return false
  }
  ensureToolbarHost()
  if (!hostElement) {
    return false
  }
  resetActionsView()
  const liveRect = getSelectionRect()
  const anchor = liveRect
    ? { top: liveRect.top, left: liveRect.left, width: liveRect.width, height: liveRect.height }
    : (pendingCapture?.anchorRect ?? { top: 80, left: 80, width: 40, height: 20 })
  positionToolbar(anchor, 36)

  let message: string
  if (isContentScriptMemoryErrorCode(errorCode)) {
    try {
      message = contentScriptMemoryError(errorCode)
    } catch {
      message = safeT('selection_toolbar_failed') ?? 'Failed'
    }
  } else {
    message = safeT('selection_toolbar_failed') ?? 'Failed'
  }
  showStatus('error', message)
  scheduleHideToolbar(1800)
  return true
}

function handleShowVoiceFeedback(message: string, title?: string): boolean {
  if (!ensureLiveContext()) {
    return false
  }
  const dismissLabel = safeT('app_toast_dismiss') ?? 'Dismiss'
  showVoiceFeedbackBanner({
    message,
    dismissLabel,
    colorModePreference,
    accentPreference,
    ...(title ? { title } : {})
  })
  return true
}

function handleRuntimeMessage(
  message: unknown,
  _sender: chrome.runtime.MessageSender,
  sendResponse: (
    response:
      | ContentSelectionCommandResponse
      | ContentSelectionErrorResponse
      | ContentVoiceFeedbackResponse
      | ContentStartRegionCaptureResponse
  ) => void
): boolean {
  const voiceFeedback = parseContentVoiceFeedbackMessage(message)
  if (voiceFeedback) {
    const shown = handleShowVoiceFeedback(voiceFeedback.message, voiceFeedback.title)
    sendResponse({ shown })
    return false
  }

  const errorMessage = parseContentSelectionErrorMessage(message)
  if (errorMessage) {
    const shown = handleShowSelectionError(errorMessage.errorCode)
    sendResponse({ shown })
    return false
  }

  const regionStart = parseContentStartRegionCaptureMessage(message)
  if (regionStart) {
    void handleStartRegionCapture()
      .then(response => {
        sendResponse(response)
      })
      .catch(() => {
        sendResponse({ ok: true })
      })
    return true
  }

  const command = parseContentSelectionCommandMessage(message)
  if (!command) {
    return false
  }

  const run = command.type === 'SELECTION_SAVE' ? handleShortcutSave() : handleShortcutOpenNote()

  void run
    .then(response => {
      sendResponse(response)
    })
    .catch(() => {
      sendResponse({ ok: false, errorCode: 'SELECTION_COMMAND_FAILED' })
    })
  return true
}

/**
 * 新选区抢占已保存/错误回执：取消收起与回响计时，撤提示，丢弃未展示完的回响。
 * 不清理 lastPointerAnchor（菜单仍锚 mouseup 释放点）。
 */
function preemptStatusFeedbackForNewSelection(): void {
  clearHideTimer()
  // hideSavedFeedback → hideCaptureEcho：清 echo 计时 + savedFeedbackWindowOpen=false
  // 迟到的 RESOLVE_CAPTURE_ECHO 因窗口已关被丢弃，不排队
  hideSavedFeedback()
  buttonState = 'idle'
  setBusy(false)
}

/**
 * 评估选区并可能延迟展示浮层。
 * @param gestureSource 本次唤起的手势来源（探针 shown 用；排程时记下，真正 show 才发）
 */
function evaluateSelectionAndMaybeShow(gestureSource: SelectionGestureSource): void {
  if (!ensureLiveContext()) {
    return
  }

  // 抑制来源不应走到展示路径（调用方已分流）；兜底直接收起
  if (gestureSource === 'dblclick-suppressed') {
    return
  }

  const selectedText = getSelectedText()
  clearSuppressedRecoveryIfStaleOrChanged(selectedText)
  const hasValidNewSelection = shouldShowSelectionToolbar({
    enabled: toolbarEnabled,
    selectedText,
    isSavablePage: isSavablePageUrl(window.location.href)
  })

  // 已保存/回响：新有效选区抢占；无新选区或附注输入中保持回执（意图优先于回执）
  if (
    !shouldEvaluateSelectionWhileFeedback({
      buttonState,
      uiMode,
      hasValidNewSelection
    })
  ) {
    return
  }
  if (isStatusFeedbackLocked()) {
    preemptStatusFeedbackForNewSelection()
  }

  clearShowTimer()

  if (!hasValidNewSelection) {
    hideToolbar()
    return
  }

  // 同步快照：delay 期间部分页面会清选区（中文站点更常见），仍要能弹出浮层
  capturePendingSelection()

  const sourceForShow = gestureSource
  showTimer = setTimeout(() => {
    showTimer = null
    runGuarded(() => {
      // delay 内若又进入 saving，勿打断；saved/error 已在入口抢占清掉
      if (buttonState === 'saving') {
        return
      }
      const latestText = getSelectedText()
      const rect = getSelectionRect()
      const snapshot = pendingCapture
      const text = latestText || snapshot?.selectedText || ''
      const anchorRect = rect
        ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
        : snapshot?.anchorRect

      if (!text || !anchorRect) {
        hideToolbar()
        return
      }

      if (!latestText && snapshot?.selectedText) {
        pendingCapture = snapshot
      }

      showToolbarAt(
        new DOMRect(anchorRect.left, anchorRect.top, anchorRect.width, anchorRect.height),
        sourceForShow
      )
    })
  }, SELECTION_TOOLBAR_SHOW_DELAY_MS)
}

/**
 * 双击抑制：收起已显示菜单与待展示状态（意图优先于回执，含 status lock）。
 * 可计数时发 outcome=none；空选区/不可保存则静默收起不发探针。
 */
function suppressToolbarForDblclickGesture(): void {
  const selectedText = getSelectedText()
  const countable = shouldShowSelectionToolbar({
    enabled: toolbarEnabled,
    selectedText,
    isSavablePage: isSavablePageUrl(window.location.href)
  })

  clearShowTimer()
  if (isStatusFeedbackLocked()) {
    preemptStatusFeedbackForNewSelection()
  }
  hideToolbar()
  lastSelectionKeyDownAt = null

  if (!countable) {
    return
  }

  const lengthBucket = selectionLengthBucket(selectedText)
  sendSelectionGestureSample?.({
    selectionSource: 'dblclick-suppressed',
    selectionLengthBucket: lengthBucket,
    selectionMenuOutcome: 'none'
  })
  suppressedGestureRecovery = {
    selectedText,
    lengthBucket,
    expiresAt: Date.now() + SUPPRESSED_GESTURE_RECOVERY_MS,
    actionEmitted: false
  }
}

function isEventInsideToolbar(event: Event): boolean {
  return hostElement !== null && event.composedPath().includes(hostElement)
}

/** 保存中 / 结果提示期间锁定浮层，避免滚动、点页、Esc 拆掉反馈。 */
function isStatusFeedbackLocked(): boolean {
  return isSelectionToolbarStatusLocked(buttonState)
}

const scrollDismiss = createSelectionToolbarScrollDismissHandler({
  getUiMode: () => uiMode,
  getButtonState: () => buttonState,
  onDismiss: () => hideToolbar(),
  onReposition: () => repositionNoteToolbar()
})

function handleScroll(): void {
  runGuarded(() => {
    scrollDismiss.onScroll()
  })
}

function handleMouseDownTracker(event: MouseEvent): void {
  mouseDown = true
  // 仅主键且工具条外记录手势；其余不覆盖既有记录
  if (event.button !== 0) {
    return
  }
  if (isEventInsideToolbar(event)) {
    return
  }
  lastMouseDownGesture = {
    detail: event.detail,
    x: event.clientX,
    y: event.clientY
  }
}

function handleMouseUpTracker(): void {
  mouseDown = false
}

function handleMouseUp(event: MouseEvent): void {
  runGuarded(() => {
    if (event.button !== 0) {
      return
    }
    if (isEventInsideToolbar(event)) {
      return
    }
    const down = lastMouseDownGesture
    // 一次消费，防陈旧 mousedown 误伤下一次 mouseup
    lastMouseDownGesture = null
    const source = classifySelectionGesture({
      detail: down?.detail ?? null,
      downX: down?.x ?? null,
      downY: down?.y ?? null,
      upX: event.clientX,
      upY: event.clientY
    })
    if (source === 'dblclick-suppressed') {
      suppressToolbarForDblclickGesture()
      return
    }
    // 记录释放点：延迟展示期间选区矩形可能漂移，菜单仍应贴近鼠标
    lastPointerAnchor = { x: event.clientX, y: event.clientY }
    evaluateSelectionAndMaybeShow(source)
  })
}

function handleDocumentMouseDown(event: MouseEvent): void {
  runGuarded(() => {
    if (isEventInsideToolbar(event)) {
      return
    }
    if (isStatusFeedbackLocked()) {
      return
    }
    hideToolbar()
  })
}

function handleKeyDown(event: KeyboardEvent): void {
  runGuarded(() => {
    const isSelectionArrow =
      event.shiftKey && (SELECTION_KEY_NAMES as readonly string[]).includes(event.key)
    const isSelectAll = (event.ctrlKey || event.metaKey) && (event.key === 'a' || event.key === 'A')
    if (isSelectionArrow || isSelectAll) {
      lastSelectionKeyDownAt = Date.now()
    }

    if (event.key !== 'Escape') {
      return
    }
    if (isStatusFeedbackLocked()) {
      return
    }
    if (uiMode === 'region_confirm') {
      resolveRegionConfirm(null)
      hideToolbar()
      return
    }
    if (uiMode === 'note') {
      dismissNotePanelOnEscape()
      return
    }
    hideToolbar()
  })
}

function handleSelectionChange(): void {
  runGuarded(() => {
    // 附注 / 框选确认层聚焦时 selectionchange 可能抖动；不因空选区立刻关掉
    if (uiMode === 'note' || uiMode === 'region_confirm') {
      return
    }
    if (isStatusFeedbackLocked()) {
      return
    }
    const text = getSelectedText()
    if (text) {
      clearSuppressedRecoveryIfStaleOrChanged(text)
      if (
        shouldEvaluateSelectionOnChange({
          mouseDown,
          msSinceSelectionKeyDown:
            lastSelectionKeyDownAt === null ? null : Date.now() - lastSelectionKeyDownAt,
          enabled: toolbarEnabled,
          selectedText: text,
          isSavablePage: isSavablePageUrl(window.location.href)
        })
      ) {
        // 键盘选区无 mouseup 释放点 → 清掉陈旧指针，回落选区矩形锚定
        lastPointerAnchor = null
        evaluateSelectionAndMaybeShow('keyboard')
      }
      return
    }
    clearSuppressedRecoveryIfStaleOrChanged('')
    // 勿在 delay / 快照撑起展示期间因短暂空选区取消弹出（与 evaluateSelection 快照策略一致）
    const toolbarVisible = hostElement !== null && hostElement.style.display !== 'none'
    if (
      !shouldHideToolbarOnEmptySelection({
        showTimerPending: showTimer !== null,
        hasPendingCapture: Boolean(pendingCapture?.selectedText),
        toolbarVisible
      })
    ) {
      return
    }
    hideToolbar()
  })
}

function handleStorageChanged(
  changes: { [key: string]: chrome.storage.StorageChange },
  areaName: string
): void {
  runGuarded(() => {
    if (areaName !== 'local' || !(USER_SETTINGS_STORAGE_KEY in changes)) {
      return
    }
    const raw = changes[USER_SETTINGS_STORAGE_KEY]?.newValue
    toolbarEnabled = readSelectionToolbarEnabled(raw)
    toolbarActions = readSelectionToolbarActions(raw)
    captureEchoEnabled = readCaptureEchoEnabled(raw)
    colorModePreference = readColorModePreference(raw)
    accentPreference = readAccentPreference(raw)
    // 已显示的划词条本批不要求热切；缓存更新供下次唤起。仍尝试写 host 无害。
    applyCachedAppearanceToToolbarHost()
    try {
      setContentScriptUiLocale(resolveSelectionToolbarLocale(raw, chrome.i18n.getUILanguage()))
    } catch {
      // locale 解析失败不挡浮层开关
    }
    if (!toolbarEnabled) {
      hideToolbar()
      return
    }
    // 总开关仍开：动作表变更时重排可见集（状态条态不打穿）
    syncConfigurableToolbarLayout()
  })
}

/** 供同通道语音横幅 / 框选读取当前颜色模式缓存。 */
export function getSelectionToolbarColorModePreference(): ColorModePreference {
  return colorModePreference
}

/** 供同通道语音横幅读取当前 Accent 缓存。 */
export function getSelectionToolbarAccentPreference(): AccentPreference {
  return accentPreference
}

/**
 * 划词 content ↔ SW keepalive。
 * Chrome 123+：页面进入 bfcache 时会主动关 port，并设置 runtime.lastError；
 * 须读取 lastError 避免控制台 Unchecked runtime.lastError，且勿在冻结态立刻重连——
 * 等 pageshow(persisted) 再 connect（见官方 bfcache-extension-messaging-changes）。
 *
 * 扩展 Reload 时：SW 销毁 → 全页 port disconnect。若同步立刻 reconnect，
 * 会在旧脚本失效窗口内形成 connect 风暴，已知可触发 Chrome 主进程 SIGSEGV。
 *
 * 生产：disconnect 后**不**常驻延迟重连（避免 SW 休眠→唤醒循环）；仅 bfcache pageshow 与首挂载 connect。
 * DEV：保留延迟重连，便于热重载 / SW 迭代调试。
 */
const KEEPALIVE_RECONNECT_DELAY_MS = 750

function connectKeepalivePort(): void {
  if (tornDown || keepalivePort || pageFrozenInBfCache || !isExtensionContextValid()) {
    return
  }
  try {
    keepalivePort = chrome.runtime.connect({ name: SELECTION_TOOLBAR_KEEPALIVE_PORT })
    keepalivePort.onDisconnect.addListener(() => {
      // 必须同步读取，否则 Chrome 打出 Unchecked runtime.lastError
      const disconnectMessage = chrome.runtime.lastError?.message ?? ''
      const closedByBfCache =
        pageFrozenInBfCache || disconnectMessage.includes('back/forward cache')
      keepalivePort = null
      // 扩展被重载/禁用：runtime.id 消失 → 拆卸旧脚本
      if (!isExtensionContextValid()) {
        teardown()
        return
      }
      // bfcache 冻结中：等 pageshow 再连
      if (closedByBfCache) {
        pageFrozenInBfCache = true
        return
      }
      // 生产：SW 休眠 disconnect 不重连；DEV 延迟重建
      if (!import.meta.env.DEV) {
        return
      }
      window.setTimeout(() => {
        if (tornDown || keepalivePort || pageFrozenInBfCache || !isExtensionContextValid()) {
          if (!isExtensionContextValid()) {
            teardown()
          }
          return
        }
        connectKeepalivePort()
      }, KEEPALIVE_RECONNECT_DELAY_MS)
    })
  } catch {
    if (!isExtensionContextValid()) {
      teardown()
    }
  }
}

function handlePageHide(event: PageTransitionEvent): void {
  if (event.persisted) {
    pageFrozenInBfCache = true
  }
}

function handlePageShow(event: PageTransitionEvent): void {
  if (!event.persisted) {
    return
  }
  // 从 bfcache 恢复：官方要求重新建立 message port
  pageFrozenInBfCache = false
  runGuarded(() => {
    if (tornDown || keepalivePort || !isExtensionContextValid()) {
      return
    }
    connectKeepalivePort()
  })
}

/**
 * 同页防重复挂载。值存当前 `chrome.runtime.id`：扩展 Reload 后 id 变化，
 * 旧实例留下的布尔/旧 id 不会挡住新注入（否则附注快捷键会「注入后仍无接收端」）。
 */
const BOOT_FLAG = '__yivenoSelectionToolbarBootId' as const

type BootFlagWindow = Window & { [BOOT_FLAG]?: string }

/** 本脚本启动时的 runtime id；teardown 只清自己写下的标记；可在 bootSelectionToolbar 补写。 */
let bootRuntimeId = (() => {
  try {
    return chrome.runtime?.id ?? ''
  } catch {
    return ''
  }
})()

function readBootFlag(): string | undefined {
  try {
    return (window as BootFlagWindow)[BOOT_FLAG]
  } catch {
    return undefined
  }
}

function writeBootFlag(runtimeId: string): void {
  try {
    ;(window as BootFlagWindow)[BOOT_FLAG] = runtimeId
  } catch {
    // 跨域 / 冻结页面上写 window 可能失败，忽略
  }
}

function clearBootFlagIfOwned(): void {
  try {
    const target = window as BootFlagWindow
    if (!bootRuntimeId || target[BOOT_FLAG] === bootRuntimeId) {
      delete target[BOOT_FLAG]
    }
  } catch {
    // ignore
  }
}

type PageApiGlobal = typeof globalThis & {
  [SELECTION_TOOLBAR_PAGE_API_KEY]?: SelectionToolbarPageApi & { ownerRuntimeId?: string }
}

function installPageApi(): void {
  const target = globalThis as PageApiGlobal
  target[SELECTION_TOOLBAR_PAGE_API_KEY] = {
    ownerRuntimeId: bootRuntimeId,
    runCommand: (type: SelectionToolbarCommandType) =>
      type === 'SELECTION_SAVE' ? handleShortcutSave() : handleShortcutOpenNote(),
    getSelectionContext: () => extractCaptureSelection()
  }
}

function uninstallPageApi(): void {
  try {
    const target = globalThis as PageApiGlobal
    const current = target[SELECTION_TOOLBAR_PAGE_API_KEY]
    // 仅卸本实例挂上的 API，避免扩展 Reload 后旧 teardown 删掉新实例 API
    if (current?.ownerRuntimeId === bootRuntimeId) {
      delete target[SELECTION_TOOLBAR_PAGE_API_KEY]
    }
  } catch {
    // ignore
  }
}

/** 是否应由本实例完成挂载（同 runtime 已挂载则跳过）。 */
function shouldBootThisInstance(): boolean {
  if (!bootRuntimeId) {
    return false
  }
  return readBootFlag() !== bootRuntimeId
}

function teardown(): void {
  if (tornDown) {
    return
  }
  tornDown = true
  clearBootFlagIfOwned()
  uninstallPageApi()
  scrollDismiss.cancel()
  clearShowTimer()
  clearHideTimer()

  try {
    keepalivePort?.disconnect()
  } catch {
    // 上下文已失效时 disconnect 可能抛错
  }
  keepalivePort = null
  pageFrozenInBfCache = false

  if (listenersRegistered) {
    document.removeEventListener('mouseup', handleMouseUp, true)
    document.removeEventListener('mouseup', handleMouseUpTracker, true)
    document.removeEventListener('mousedown', handleDocumentMouseDown, true)
    document.removeEventListener('mousedown', handleMouseDownTracker, true)
    document.removeEventListener('keydown', handleKeyDown, true)
    window.removeEventListener('scroll', handleScroll, { capture: true })
    document.removeEventListener('selectionchange', handleSelectionChange)
    window.removeEventListener('pagehide', handlePageHide)
    window.removeEventListener('pageshow', handlePageShow)
    try {
      chrome.runtime.onMessage.removeListener(handleRuntimeMessage)
    } catch {
      // 上下文已失效时 removeListener 也可能抛错，忽略即可
    }
    try {
      chrome.storage.onChanged.removeListener(handleStorageChanged)
    } catch {
      // 上下文已失效时 removeListener 也可能抛错，忽略即可
    }
    listenersRegistered = false
  }

  if (regionConfirmResolve) {
    const resolve = regionConfirmResolve
    regionConfirmResolve = null
    resolve(null)
  }
  hostElement?.remove()
  hostElement = null
  shadowRoot = null
  shellElement = null
  actionsRow = null
  notePanel = null
  savedFeedbackPanel = null
  savedRegionThumbEl = null
  savedUndoButton = null
  savedFeedbackWindowOpen = false
  hideCaptureEcho()
  savedEchoEl = null
  savedEchoTextEl = null
  savedEchoOpenButton = null
  regionConfirmPanel = null
  regionConfirmThumbEl = null
  regionConfirmInput = null
  regionConfirmEmptyEl = null
  regionConfirmExtracted = null
  regionConfirmNote = undefined
  regionConfirmAnchor = null
  saveButton = null
  findButton = null
  noteButton = null
  noteInput = null
  noteSaveButton = null
  noteCancelButton = null
  statusButton = null
  uiMode = 'actions'
  buttonState = 'idle'
  pendingNoteDraft = null
  lastSavedItemId = null
  regionCaptureInFlight = false
  mouseDown = false
  lastMouseDownGesture = null
  lastSelectionKeyDownAt = null
  lastShownGestureSession = null
  suppressedGestureRecovery = null
  clearPendingCapture()
  dismissVoiceFeedbackBanner()
}

function registerListeners(): void {
  if (tornDown || listenersRegistered || !isExtensionContextValid()) {
    return
  }

  document.addEventListener('mouseup', handleMouseUp, true)
  document.addEventListener('mouseup', handleMouseUpTracker, true)
  document.addEventListener('mousedown', handleDocumentMouseDown, true)
  document.addEventListener('mousedown', handleMouseDownTracker, true)
  document.addEventListener('keydown', handleKeyDown, true)
  window.addEventListener('scroll', handleScroll, { capture: true, passive: true })
  document.addEventListener('selectionchange', handleSelectionChange)
  window.addEventListener('pagehide', handlePageHide)
  window.addEventListener('pageshow', handlePageShow)
  try {
    chrome.runtime.onMessage.addListener(handleRuntimeMessage)
    chrome.storage.onChanged.addListener(handleStorageChanged)
  } catch {
    teardown()
    return
  }
  listenersRegistered = true
  connectKeepalivePort()
}

/**
 * 挂载划词浮层（content script IIFE 与 Getting Started 扩展页共用）。
 * 扩展页在 `getting-started/main` 再显式调用一次，避免仅靠顶层 side-effect。
 * @param options.translate 注入文案函数；缺省用 contentScriptT（跟浏览器扩展 UI 语言）
 */
export function bootSelectionToolbar(options?: { translate?: TranslateFn }): boolean {
  if (tornDown) {
    return false
  }
  if (options?.translate) {
    translateFn = options.translate
  }
  const runtimeId = (() => {
    try {
      return chrome.runtime?.id ?? ''
    } catch {
      return ''
    }
  })()
  if (!runtimeId) {
    return false
  }
  if (!bootRuntimeId) {
    bootRuntimeId = runtimeId
  }
  if (readBootFlag() === runtimeId && isSelectionToolbarBooted()) {
    return true
  }

  writeBootFlag(runtimeId)
  const rebootHost = document.getElementById(TOOLBAR_HOST_ID)
  closeContentPopoverHost(rebootHost)
  rebootHost?.remove()
  installPageApi()
  registerListeners()
  warnIfSelectionToolbarMessagesMissing(SELECTION_TOOLBAR_CRITICAL_MESSAGE_KEYS)
  void refreshToolbarEnabledFromStorage().catch(() => {
    if (!isExtensionContextValid()) {
      teardown()
      return
    }
    toolbarEnabled = DEFAULT_SELECTION_TOOLBAR_ENABLED
    toolbarActions = DEFAULT_SELECTION_TOOLBAR_ACTIONS_LITE.map(action => ({ ...action }))
  })
  return isSelectionToolbarBooted()
}

/** 划词页内 API 是否已挂上（扩展页自检用）。 */
export function isSelectionToolbarBooted(): boolean {
  try {
    return Boolean((globalThis as PageApiGlobal)[SELECTION_TOOLBAR_PAGE_API_KEY])
  } catch {
    return false
  }
}

if (shouldBootThisInstance()) {
  bootSelectionToolbar()
}
