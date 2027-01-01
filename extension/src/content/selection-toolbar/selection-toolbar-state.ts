/**
 * 划词浮层共享可变状态（render / position / actions / events 共用）。
 */
import type { HighlightAnchor } from '@/core/capture/highlight-anchor'
import type { CaptureEchoUiPresentation } from '@/core/recall/capture-echo-ui'
import { ECHO_AUTO_COLLAPSE_MS } from '@/core/recall/capture-echo-ui'
import type { NormalizedTextExcerptSelection } from '@/core/capture/text-excerpt-selection'
import type { RegionCaptureExtracted } from '@/content/selection-toolbar/region-capture'
import type { SelectionToolbarActionConfig } from '@/core/settings/selection-toolbar-actions'
import type { SelectionToolbarButtonState } from '@/content/selection-toolbar/selection-toolbar-guards'
import type { SelectionGestureSource } from '@/content/selection-toolbar/selection-toolbar-logic'
import {
  DEFAULT_CAPTURE_ECHO_ENABLED,
  DEFAULT_SELECTION_TOOLBAR_ACTIONS_LITE,
  DEFAULT_SELECTION_TOOLBAR_ENABLED
} from '@/content/selection-toolbar/selection-toolbar-settings-lite'
import { DEFAULT_ACCENT_PREFERENCE, type AccentPreference } from '@/core/settings/accent-preference'
import type { ColorModePreference } from '@/core/settings/color-mode'
import type { InterfaceAnimationPreference } from '@/core/settings/interface-animation'
import type { TranslateFn } from '@/core/i18n/translate'
import { contentScriptT } from '@/infrastructure/i18n/content-script-i18n'

export const TOOLBAR_HOST_ID = 'yiveno-selection-toolbar-host'
export const NOTE_MAX_LENGTH = 500
/**
 * 存后状态条停留窗口（毫秒）；同时是回响异步解析的到达窗口。
 * 窗口内命中才出卡；窗口已过（工具条已收）则丢弃。
 */
export const SAVED_FEEDBACK_HIDE_MS = 5000

/** 划词浮层 UI 模式。 */
export type ToolbarUiMode =
  | 'actions' // 操作按钮
  | 'note' // 附注输入
  | 'region_confirm' // 框选保存前确认

/** 划词浮层主按钮状态。 */
export type ToolbarButtonState = SelectionToolbarButtonState

/** 打开浮层/附注时快照的选区；textarea 聚焦后页内选区会丢，保存必须用这份。 */
export interface PendingSelectionCapture {
  selectedText: string
  contextBefore?: string
  contextAfter?: string
  anchor?: HighlightAnchor
  anchorRect: { top: number; left: number; width: number; height: number }
  /** 快照时的滚动量（附注滚动跟随用） */
  scrollX: number
  scrollY: number
}

/** 划选可配置动作表缓存（save/note 顺序与可见性；find 不在此表）。 */
/** 保存时回响开关缓存（与划词浮层开关独立；关则不调 SW 解析）。 */
/** 注入面颜色模式缓存（storage 变更时更新；唤起时写到 host）。 */
/** 注入面 Accent 缓存（storage 变更时更新；唤起时写到 host）。 */
/** 工具条自动收起截止（未暂停时）；暂停后清掉，改存 remainingMs */
/** 悬停/聚焦暂停时的剩余收起毫秒（划选已保存面板停表） */
/** 暂停引用计数（pointerenter + focusin 可叠） */
/** 浮层外壳（量 offsetWidth 做防溢出钳制） */
/**
 * 存后卡片容器：仅框选（缩略图/撤销）或回响命中时打开；普通划词只出状态条。
 * 类名仍为 `.saved-feedback`（本文件内语义 = 存后卡，非「必开预览」）。
 */
/**
 * 存后停留窗口是否仍开（状态条可读）。与卡片面板 is-open 解耦——
 * 普通划词无面板时仍为 true，供回响到达门使用。
 */
/** 保存时回响行（默认隐藏；命中旧存后展示）。 */
/** 回响自动收起定时器（仅收起回响行，不改 5s 面板收起）。 */
/** 回响收起截止时间（悬停/聚焦暂停时用来算剩余）。 */
/** 暂停后剩余收起毫秒。 */
/** 当前展示的回响条目（展开参考用）。 */
/** 回响埋点会话（shown → open_clicked 配对；由 SW RESOLVE 返回）。 */
/** 框选确认编辑区（工具条下方：缩略图 + 可编辑正文；与划词同线）。 */
/** 打开附注前快照的选区 Range（Escape 收起时还原焦点）。 */
/** 划选「用这段来找」：选区当 clue 预填 composer，不要求先存。 */
/** 附注草稿：Esc/失焦/滚动出视口时 stash，同选区重开附注时恢复 */
/** 框选保存成功后的条目 id（撤销用；duplicate 不设） */
/** 框选进行中：禁止并发第二次 START_REGION_CAPTURE */
/** 框选确认层：等待用户保存/取消的 Promise resolve */
/** 框选确认层打开时持有的提取上下文（保存时原样带入） */
/** 框选确认后附注（附注面板保存时写入，供随后 persistExcerptCapture 读取） */
/** 框选确认层锚点（附注取消后回到确认态时重定位） */
/** 鼠标按下中（拖拽选词过程中 selectionchange 不评估展示） */
/**
 * 最近一次主键 mousedown 的 detail/坐标（工具条外）；mouseup 一次消费后置 null。
 * 用于双击抑制分流；非 0 键 / 工具条内按下不覆盖。
 */
/**
 * 最近一次划选 mouseup 的视口坐标；键盘选区路径会清掉。
 * 仅初次展示 actions 浮层时传入定位；附注滚动跟随 / 框选确认仍用选区矩形。
 */
/** 最近一次选区类按键时间（键盘唤出守卫） */
/**
 * 本次已展示菜单的手势探针会话（仅内存；无选区原文进载荷）。
 * hide 后清空；同选区重复 show 不重复发 shown。
 */
/**
 * 双击抑制后的误伤回收窗口（30s）：选区原文仅存内存，绝不进探针。
 */
export const SUPPRESSED_GESTURE_RECOVERY_MS = 30_000
/** 扩展热重载后旧 content script 仍存活时置 true，停止一切 Chrome API / DOM 交互 */
/** 用于在扩展重载时立刻收到 onDisconnect，早于用户交互拆卸 */
/** 页面是否正因历史导航停在 bfcache（port 已被 Chrome 主动断开）。 */
export const SELECTION_KEY_NAMES = [
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown'
] as const

export type ToolbarState = {
  toolbarEnabled: boolean
  toolbarActions: SelectionToolbarActionConfig[]
  captureEchoEnabled: boolean
  colorModePreference: ColorModePreference
  accentPreference: AccentPreference
  interfaceAnimationPreference: InterfaceAnimationPreference
  showTimer: ReturnType<typeof setTimeout> | null
  hideTimer: ReturnType<typeof setTimeout> | null
  hideDeadlineMs: number | null
  hideRemainingMs: number
  hidePauseDepth: number
  hostElement: HTMLElement | null
  shadowRoot: ShadowRoot | null
  shellElement: HTMLElement | null
  actionsRow: HTMLElement | null
  notePanel: HTMLElement | null
  savedFeedbackPanel: HTMLElement | null
  savedRegionThumbEl: HTMLImageElement | null
  savedUndoButton: HTMLButtonElement | null
  savedFeedbackWindowOpen: boolean
  savedEchoEl: HTMLElement | null
  savedEchoLeadEl: HTMLElement | null
  savedEchoTypeIconEl: HTMLSpanElement | null
  savedEchoTextEl: HTMLElement | null
  savedEchoOpenButton: HTMLButtonElement | null
  echoCollapseTimer: ReturnType<typeof setTimeout> | null
  echoCollapseDeadlineMs: number | null
  echoCollapseRemainingMs: number
  activeEchoPresentation: CaptureEchoUiPresentation | null
  activeEchoTelemetrySession: {
    taskId: string
    traceId: string
    memoryItemId: string
  } | null
  regionConfirmPanel: HTMLElement | null
  regionConfirmThumbEl: HTMLImageElement | null
  regionConfirmInput: HTMLTextAreaElement | null
  regionConfirmEmptyEl: HTMLElement | null
  regionConfirmCancelButton: HTMLButtonElement | null
  pendingSelectionRange: Range | null
  saveButton: HTMLButtonElement | null
  findButton: HTMLButtonElement | null
  noteButton: HTMLButtonElement | null
  noteInput: HTMLTextAreaElement | null
  noteSaveButton: HTMLButtonElement | null
  noteCancelButton: HTMLButtonElement | null
  statusButton: HTMLButtonElement | null
  uiMode: ToolbarUiMode
  buttonState: ToolbarButtonState
  pendingCapture: PendingSelectionCapture | null
  pendingNoteDraft: { selectedText: string; note: string } | null
  lastSavedItemId: string | null
  regionCaptureInFlight: boolean
  regionConfirmResolve: ((value: NormalizedTextExcerptSelection | null) => void) | null
  regionConfirmExtracted: RegionCaptureExtracted | null
  regionConfirmNote: string | undefined
  regionConfirmAnchor: { top: number; left: number; width: number; height: number } | null
  mouseDown: boolean
  lastMouseDownGesture: { detail: number; x: number; y: number } | null
  lastPointerAnchor: { x: number; y: number } | null
  lastSelectionKeyDownAt: number | null
  lastShownGestureSession: {
    source: Exclude<SelectionGestureSource, 'dblclick-suppressed'>
    lengthBucket: '1-4' | '5-12' | '13-40' | '41+'
    selectedText: string
    actionEmitted: boolean
  } | null
  suppressedGestureRecovery: {
    selectedText: string
    lengthBucket: '1-4' | '5-12' | '13-40' | '41+'
    expiresAt: number
    actionEmitted: boolean
  } | null
  tornDown: boolean
  listenersRegistered: boolean
  keepalivePort: chrome.runtime.Port | null
  pageFrozenInBfCache: boolean
  translateFn: TranslateFn
  captureEchoGeneration: number
  bootRuntimeId: string
}

export const toolbarState: ToolbarState = {
  toolbarEnabled: DEFAULT_SELECTION_TOOLBAR_ENABLED,
  toolbarActions: DEFAULT_SELECTION_TOOLBAR_ACTIONS_LITE.map(action => ({ ...action })),
  captureEchoEnabled: DEFAULT_CAPTURE_ECHO_ENABLED,
  colorModePreference: 'system',
  accentPreference: DEFAULT_ACCENT_PREFERENCE,
  interfaceAnimationPreference: 'system',
  showTimer: null,
  hideTimer: null,
  hideDeadlineMs: null,
  hideRemainingMs: 0,
  hidePauseDepth: 0,
  hostElement: null,
  shadowRoot: null,
  shellElement: null,
  actionsRow: null,
  notePanel: null,
  savedFeedbackPanel: null,
  savedRegionThumbEl: null,
  savedUndoButton: null,
  savedFeedbackWindowOpen: false,
  savedEchoEl: null,
  savedEchoLeadEl: null,
  savedEchoTypeIconEl: null,
  savedEchoTextEl: null,
  savedEchoOpenButton: null,
  echoCollapseTimer: null,
  echoCollapseDeadlineMs: null,
  echoCollapseRemainingMs: ECHO_AUTO_COLLAPSE_MS,
  activeEchoPresentation: null,
  activeEchoTelemetrySession: null,
  regionConfirmPanel: null,
  regionConfirmThumbEl: null,
  regionConfirmInput: null,
  regionConfirmEmptyEl: null,
  regionConfirmCancelButton: null,
  pendingSelectionRange: null,
  saveButton: null,
  findButton: null,
  noteButton: null,
  noteInput: null,
  noteSaveButton: null,
  noteCancelButton: null,
  statusButton: null,
  uiMode: 'actions',
  buttonState: 'idle',
  pendingCapture: null,
  pendingNoteDraft: null,
  lastSavedItemId: null,
  regionCaptureInFlight: false,
  regionConfirmResolve: null,
  regionConfirmExtracted: null,
  regionConfirmNote: undefined,
  regionConfirmAnchor: null,
  mouseDown: false,
  lastMouseDownGesture: null,
  lastPointerAnchor: null,
  lastSelectionKeyDownAt: null,
  lastShownGestureSession: null,
  suppressedGestureRecovery: null,
  tornDown: false,
  listenersRegistered: false,
  keepalivePort: null,
  pageFrozenInBfCache: false,
  translateFn: (key, substitutions) => contentScriptT(key, substitutions),
  captureEchoGeneration: 0,
  bootRuntimeId: (() => {
    try {
      return chrome.runtime?.id ?? ''
    } catch {
      return ''
    }
  })()
}
