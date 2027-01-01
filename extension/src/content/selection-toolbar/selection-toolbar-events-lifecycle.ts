/** 划词浮层事件：keepalive / page API / teardown / register。 */
import {
  SELECTION_TOOLBAR_KEEPALIVE_PORT,
  SELECTION_TOOLBAR_PAGE_API_KEY,
  type SelectionToolbarCommandType,
  type SelectionToolbarPageApi
} from '@/core/messaging/content-messages'
import { scrollDismiss } from '@/content/selection-toolbar/selection-toolbar-events'
import { dismissVoiceFeedbackBanner } from '@/content/selection-toolbar/voice-feedback-banner'
import { destroyHighlightSaveRitualController } from '@/content/selection-toolbar/highlight-save-ritual'
import { clearLocateExcerptHighlight } from '@/content/selection-toolbar/locate-excerpt'
import { toolbarState } from '@/content/selection-toolbar/selection-toolbar-state'
import { fns } from '@/content/selection-toolbar/selection-toolbar-fns'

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

fns.connectKeepalivePort = function connectKeepalivePort(): void {
  if (
    toolbarState.tornDown ||
    toolbarState.keepalivePort ||
    toolbarState.pageFrozenInBfCache ||
    !fns.isExtensionContextValid()
  ) {
    return
  }
  try {
    toolbarState.keepalivePort = chrome.runtime.connect({ name: SELECTION_TOOLBAR_KEEPALIVE_PORT })
    toolbarState.keepalivePort.onDisconnect.addListener(() => {
      // 必须同步读取，否则 Chrome 打出 Unchecked runtime.lastError
      const disconnectMessage = chrome.runtime.lastError?.message ?? ''
      const closedByBfCache =
        toolbarState.pageFrozenInBfCache || disconnectMessage.includes('back/forward cache')
      toolbarState.keepalivePort = null
      // 扩展被重载/禁用：runtime.id 消失 → 拆卸旧脚本
      if (!fns.isExtensionContextValid()) {
        fns.teardown()
        return
      }
      // bfcache 冻结中：等 pageshow 再连
      if (closedByBfCache) {
        toolbarState.pageFrozenInBfCache = true
        return
      }
      // 生产：SW 休眠 disconnect 不重连；DEV 延迟重建
      if (!import.meta.env.DEV) {
        return
      }
      window.setTimeout(() => {
        if (
          toolbarState.tornDown ||
          toolbarState.keepalivePort ||
          toolbarState.pageFrozenInBfCache ||
          !fns.isExtensionContextValid()
        ) {
          if (!fns.isExtensionContextValid()) {
            fns.teardown()
          }
          return
        }
        fns.connectKeepalivePort()
      }, KEEPALIVE_RECONNECT_DELAY_MS)
    })
  } catch {
    if (!fns.isExtensionContextValid()) {
      fns.teardown()
    }
  }
}

fns.handlePageHide = function handlePageHide(event: PageTransitionEvent): void {
  if (event.persisted) {
    toolbarState.pageFrozenInBfCache = true
  }
}

fns.handlePageShow = function handlePageShow(event: PageTransitionEvent): void {
  if (!event.persisted) {
    return
  }
  // 从 bfcache 恢复：官方要求重新建立 message port
  toolbarState.pageFrozenInBfCache = false
  fns.runGuarded(() => {
    if (toolbarState.tornDown || toolbarState.keepalivePort || !fns.isExtensionContextValid()) {
      return
    }
    fns.connectKeepalivePort()
  })
}

/**
 * 同页防重复挂载。值存当前 `chrome.runtime.id`：扩展 Reload 后 id 变化，
 * 旧实例留下的布尔/旧 id 不会挡住新注入（否则附注快捷键会「注入后仍无接收端」）。
 */
const BOOT_FLAG = '__yivenoSelectionToolbarBootId' as const

type BootFlagWindow = Window & { [BOOT_FLAG]?: string }

/** 本脚本启动时的 runtime id；fns.teardown 只清自己写下的标记；可在 fns.bootSelectionToolbar 补写。 */
fns.readBootFlag = function readBootFlag(): string | undefined {
  try {
    return (window as BootFlagWindow)[BOOT_FLAG]
  } catch {
    return undefined
  }
}

fns.writeBootFlag = function writeBootFlag(runtimeId: string): void {
  try {
    ;(window as BootFlagWindow)[BOOT_FLAG] = runtimeId
  } catch {
    // 跨域 / 冻结页面上写 window 可能失败，忽略
  }
}

fns.clearBootFlagIfOwned = function clearBootFlagIfOwned(): void {
  try {
    const target = window as BootFlagWindow
    if (!toolbarState.bootRuntimeId || target[BOOT_FLAG] === toolbarState.bootRuntimeId) {
      delete target[BOOT_FLAG]
    }
  } catch {
    // ignore
  }
}

export type PageApiGlobal = typeof globalThis & {
  [SELECTION_TOOLBAR_PAGE_API_KEY]?: SelectionToolbarPageApi & { ownerRuntimeId?: string }
}

fns.installPageApi = function installPageApi(): void {
  const target = globalThis as PageApiGlobal
  target[SELECTION_TOOLBAR_PAGE_API_KEY] = {
    ownerRuntimeId: toolbarState.bootRuntimeId,
    runCommand: (type: SelectionToolbarCommandType) =>
      type === 'SELECTION_SAVE' ? fns.handleShortcutSave() : fns.handleShortcutOpenNote(),
    getSelectionContext: () => fns.extractCaptureSelection()
  }
}

fns.uninstallPageApi = function uninstallPageApi(): void {
  try {
    const target = globalThis as PageApiGlobal
    const current = target[SELECTION_TOOLBAR_PAGE_API_KEY]
    // 仅卸本实例挂上的 API，避免扩展 Reload 后旧 fns.teardown 删掉新实例 API
    if (current?.ownerRuntimeId === toolbarState.bootRuntimeId) {
      delete target[SELECTION_TOOLBAR_PAGE_API_KEY]
    }
  } catch {
    // ignore
  }
}

/** 是否应由本实例完成挂载（同 runtime 已挂载则跳过）。 */
fns.shouldBootThisInstance = function shouldBootThisInstance(): boolean {
  if (!toolbarState.bootRuntimeId) {
    return false
  }
  return fns.readBootFlag() !== toolbarState.bootRuntimeId
}

fns.teardown = function teardown(): void {
  if (toolbarState.tornDown) {
    return
  }
  toolbarState.tornDown = true
  fns.clearBootFlagIfOwned()
  fns.uninstallPageApi()
  scrollDismiss.cancel()
  fns.clearShowTimer()
  fns.clearHideTimer()

  try {
    toolbarState.keepalivePort?.disconnect()
  } catch {
    // 上下文已失效时 disconnect 可能抛错
  }
  toolbarState.keepalivePort = null
  toolbarState.pageFrozenInBfCache = false

  if (toolbarState.listenersRegistered) {
    document.removeEventListener('mouseup', fns.handleMouseUp as EventListener, true)
    document.removeEventListener('mouseup', fns.handleMouseUpTracker as EventListener, true)
    document.removeEventListener('mousedown', fns.handleDocumentMouseDown as EventListener, true)
    document.removeEventListener('mousedown', fns.handleMouseDownTracker as EventListener, true)
    document.removeEventListener('keydown', fns.handleKeyDown as EventListener, true)
    window.removeEventListener('scroll', fns.handleScroll as EventListener, { capture: true })
    document.removeEventListener('selectionchange', fns.handleSelectionChange as EventListener)
    window.removeEventListener('pagehide', fns.handlePageHide as EventListener)
    window.removeEventListener('pageshow', fns.handlePageShow as EventListener)
    try {
      chrome.runtime.onMessage.removeListener(fns.handleRuntimeMessage as never)
    } catch {
      // 上下文已失效时 removeListener 也可能抛错，忽略即可
    }
    try {
      chrome.storage.onChanged.removeListener(fns.handleStorageChanged as never)
    } catch {
      // 上下文已失效时 removeListener 也可能抛错，忽略即可
    }
    toolbarState.listenersRegistered = false
  }

  if (toolbarState.regionConfirmResolve) {
    const resolve = toolbarState.regionConfirmResolve
    toolbarState.regionConfirmResolve = null
    resolve(null)
  }
  toolbarState.hostElement?.remove()
  toolbarState.hostElement = null
  toolbarState.shadowRoot = null
  toolbarState.shellElement = null
  toolbarState.actionsRow = null
  toolbarState.notePanel = null
  toolbarState.savedFeedbackPanel = null
  toolbarState.savedRegionThumbEl = null
  toolbarState.savedUndoButton = null
  toolbarState.savedFeedbackWindowOpen = false
  destroyHighlightSaveRitualController()
  clearLocateExcerptHighlight()
  fns.hideCaptureEcho()
  toolbarState.savedEchoEl = null
  toolbarState.savedEchoTextEl = null
  toolbarState.savedEchoOpenButton = null
  toolbarState.regionConfirmPanel = null
  toolbarState.regionConfirmThumbEl = null
  toolbarState.regionConfirmInput = null
  toolbarState.regionConfirmEmptyEl = null
  toolbarState.regionConfirmExtracted = null
  toolbarState.regionConfirmNote = undefined
  toolbarState.regionConfirmAnchor = null
  toolbarState.saveButton = null
  toolbarState.findButton = null
  toolbarState.noteButton = null
  toolbarState.noteInput = null
  toolbarState.noteSaveButton = null
  toolbarState.noteCancelButton = null
  toolbarState.statusButton = null
  toolbarState.uiMode = 'actions'
  toolbarState.buttonState = 'idle'
  toolbarState.pendingNoteDraft = null
  toolbarState.lastSavedItemId = null
  toolbarState.regionCaptureInFlight = false
  toolbarState.mouseDown = false
  toolbarState.lastMouseDownGesture = null
  toolbarState.lastSelectionKeyDownAt = null
  toolbarState.lastShownGestureSession = null
  toolbarState.suppressedGestureRecovery = null
  fns.clearPendingCapture()
  dismissVoiceFeedbackBanner()
}

fns.registerListeners = function registerListeners(): void {
  if (toolbarState.tornDown || toolbarState.listenersRegistered || !fns.isExtensionContextValid()) {
    return
  }

  document.addEventListener('mouseup', fns.handleMouseUp as EventListener, true)
  document.addEventListener('mouseup', fns.handleMouseUpTracker as EventListener, true)
  document.addEventListener('mousedown', fns.handleDocumentMouseDown as EventListener, true)
  document.addEventListener('mousedown', fns.handleMouseDownTracker as EventListener, true)
  document.addEventListener('keydown', fns.handleKeyDown as EventListener, true)
  window.addEventListener('scroll', fns.handleScroll as EventListener, {
    capture: true,
    passive: true
  })
  document.addEventListener('selectionchange', fns.handleSelectionChange as EventListener)
  window.addEventListener('pagehide', fns.handlePageHide as EventListener)
  window.addEventListener('pageshow', fns.handlePageShow as EventListener)
  try {
    chrome.runtime.onMessage.addListener(fns.handleRuntimeMessage as never)
    chrome.storage.onChanged.addListener(fns.handleStorageChanged as never)
  } catch {
    fns.teardown()
    return
  }
  toolbarState.listenersRegistered = true
  fns.connectKeepalivePort()
}

/**
 * 挂载划词浮层（content script IIFE 与 Getting Started 扩展页共用）。
 * 扩展页在 `getting-started/main` 再显式调用一次，避免仅靠顶层 side-effect。
 * @param options.translate 注入文案函数；缺省用 contentScriptT（跟浏览器扩展 UI 语言）
 */
