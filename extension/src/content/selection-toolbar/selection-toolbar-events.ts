/** 划词浮层事件与拆装。 */
import { isSavablePageUrl } from '@/infrastructure/browser/active-tab-reader'
import {
  classifySelectionGesture,
  SELECTION_TOOLBAR_SHOW_DELAY_MS,
  selectionLengthBucket,
  shouldEvaluateSelectionOnChange,
  shouldHideToolbarOnEmptySelection,
  shouldShowSelectionToolbar,
  type SelectionGestureSource
} from '@/content/selection-toolbar/selection-toolbar-logic'
import {
  isSelectionToolbarStatusLocked,
  shouldEvaluateSelectionWhileFeedback
} from '@/content/selection-toolbar/selection-toolbar-guards'
import { createSelectionToolbarScrollDismissHandler } from '@/content/selection-toolbar/selection-toolbar-scroll'
import {
  parseContentLocateExcerptMessage,
  parseContentSelectionCommandMessage,
  parseContentSelectionErrorMessage,
  parseContentStartRegionCaptureMessage,
  parseContentVoiceFeedbackMessage,
  type ContentLocateExcerptResponse,
  type ContentSelectionCommandResponse,
  type ContentSelectionErrorResponse,
  type ContentStartRegionCaptureResponse,
  type ContentVoiceFeedbackResponse
} from '@/core/messaging/content-messages'
import {
  readAccentPreference,
  readCaptureEchoEnabled,
  readColorModePreference,
  readInterfaceAnimationPreference,
  readSelectionToolbarActions,
  readSelectionToolbarEnabled,
  resolveSelectionToolbarLocale,
  USER_SETTINGS_STORAGE_KEY
} from '@/content/selection-toolbar/selection-toolbar-settings-lite'
import { setHighlightSaveRitualInterfaceAnimationPreferenceIfMounted } from '@/content/selection-toolbar/highlight-save-ritual'
import { locateExcerptInPage } from '@/content/selection-toolbar/locate-excerpt'
import type { AccentPreference } from '@/core/settings/accent-preference'
import type { ColorModePreference } from '@/core/settings/color-mode'
import { setContentScriptUiLocale } from '@/infrastructure/i18n/content-script-i18n'
import {
  toolbarState,
  SUPPRESSED_GESTURE_RECOVERY_MS,
  SELECTION_KEY_NAMES
} from '@/content/selection-toolbar/selection-toolbar-state'
import { fns } from '@/content/selection-toolbar/selection-toolbar-fns'
import { sendSelectionGestureSample } from '@/content/selection-toolbar/content-error-probe'

fns.handleRuntimeMessage = function handleRuntimeMessage(
  message: unknown,
  _sender: chrome.runtime.MessageSender,
  sendResponse: (
    response:
      | ContentSelectionCommandResponse
      | ContentSelectionErrorResponse
      | ContentVoiceFeedbackResponse
      | ContentStartRegionCaptureResponse
      | ContentLocateExcerptResponse
  ) => void
): boolean {
  const locateExcerpt = parseContentLocateExcerptMessage(message)
  if (locateExcerpt) {
    const notFoundText = fns.safeT('locate_excerpt_not_found') || '原页面已变化，没找到当时划的内容'
    void locateExcerptInPage({
      selectedText: locateExcerpt.selectedText,
      ...(locateExcerpt.contextBefore ? { contextBefore: locateExcerpt.contextBefore } : {}),
      ...(locateExcerpt.contextAfter ? { contextAfter: locateExcerpt.contextAfter } : {}),
      onNotFound: () => {
        fns.handleShowVoiceFeedback(notFoundText)
      }
    })
      .then(result => {
        sendResponse({ ok: true, found: result.found })
      })
      .catch(() => {
        fns.handleShowVoiceFeedback(notFoundText)
        sendResponse({ ok: true, found: false })
      })
    return true
  }

  const voiceFeedback = parseContentVoiceFeedbackMessage(message)
  if (voiceFeedback) {
    const shown = fns.handleShowVoiceFeedback(voiceFeedback.message, voiceFeedback.title)
    sendResponse({ shown })
    return false
  }

  const errorMessage = parseContentSelectionErrorMessage(message)
  if (errorMessage) {
    const shown = fns.handleShowSelectionError(errorMessage.errorCode)
    sendResponse({ shown })
    return false
  }

  const regionStart = parseContentStartRegionCaptureMessage(message)
  if (regionStart) {
    void (fns.handleStartRegionCapture() as Promise<ContentStartRegionCaptureResponse>)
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

  const run =
    command.type === 'SELECTION_SAVE' ? fns.handleShortcutSave() : fns.handleShortcutOpenNote()

  void run
    .then((response: ContentSelectionCommandResponse) => {
      sendResponse(response)
    })
    .catch(() => {
      sendResponse({ ok: false, errorCode: 'SELECTION_COMMAND_FAILED' })
    })
  return true
}

/**
 * 新选区抢占已保存/错误回执：取消收起与回响计时，撤提示，丢弃未展示完的回响。
 * 不清理 toolbarState.lastPointerAnchor（菜单仍锚 mouseup 释放点）。
 */
fns.preemptStatusFeedbackForNewSelection = function preemptStatusFeedbackForNewSelection(): void {
  fns.clearHideTimer()
  // fns.hideSavedFeedback → fns.hideCaptureEcho：清 echo 计时 + toolbarState.savedFeedbackWindowOpen=false
  // 迟到的 RESOLVE_CAPTURE_ECHO 因窗口已关被丢弃，不排队
  fns.hideSavedFeedback()
  toolbarState.buttonState = 'idle'
  fns.setBusy(false)
}

/**
 * 评估选区并可能延迟展示浮层。
 * @param gestureSource 本次唤起的手势来源（探针 shown 用；排程时记下，真正 show 才发）
 */
fns.evaluateSelectionAndMaybeShow = function evaluateSelectionAndMaybeShow(
  gestureSource: SelectionGestureSource
): void {
  if (!fns.ensureLiveContext()) {
    return
  }

  // 抑制来源不应走到展示路径（调用方已分流）；兜底直接收起
  if (gestureSource === 'dblclick-suppressed') {
    return
  }

  const selectedText = fns.getSelectedText()
  fns.clearSuppressedRecoveryIfStaleOrChanged(selectedText)
  const hasValidNewSelection = shouldShowSelectionToolbar({
    enabled: toolbarState.toolbarEnabled,
    selectedText,
    isSavablePage: isSavablePageUrl(window.location.href)
  })

  // 已保存/回响：新有效选区抢占；无新选区或附注输入中保持回执（意图优先于回执）
  if (
    !shouldEvaluateSelectionWhileFeedback({
      buttonState: toolbarState.buttonState,
      uiMode: toolbarState.uiMode,
      hasValidNewSelection
    })
  ) {
    return
  }
  if (fns.isStatusFeedbackLocked()) {
    fns.preemptStatusFeedbackForNewSelection()
  }

  fns.clearShowTimer()

  if (!hasValidNewSelection) {
    fns.hideToolbar()
    return
  }

  // 同步快照：delay 期间部分页面会清选区（中文站点更常见），仍要能弹出浮层
  fns.capturePendingSelection()

  const sourceForShow = gestureSource
  toolbarState.showTimer = setTimeout(() => {
    toolbarState.showTimer = null
    fns.runGuarded(() => {
      // delay 内若又进入 saving，勿打断；saved/error 已在入口抢占清掉
      if (toolbarState.buttonState === 'saving') {
        return
      }
      const latestText = fns.getSelectedText()
      const rect = fns.getSelectionRect()
      const snapshot = toolbarState.pendingCapture
      const text = latestText || snapshot?.selectedText || ''
      const anchorRect = rect
        ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
        : snapshot?.anchorRect

      if (!text || !anchorRect) {
        fns.hideToolbar()
        return
      }

      if (!latestText && snapshot?.selectedText) {
        toolbarState.pendingCapture = snapshot
      }

      fns.showToolbarAt(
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
fns.suppressToolbarForDblclickGesture = function suppressToolbarForDblclickGesture(): void {
  const selectedText = fns.getSelectedText()
  const countable = shouldShowSelectionToolbar({
    enabled: toolbarState.toolbarEnabled,
    selectedText,
    isSavablePage: isSavablePageUrl(window.location.href)
  })

  fns.clearShowTimer()
  if (fns.isStatusFeedbackLocked()) {
    fns.preemptStatusFeedbackForNewSelection()
  }
  fns.hideToolbar()
  toolbarState.lastSelectionKeyDownAt = null

  if (!countable) {
    return
  }

  const lengthBucket = selectionLengthBucket(selectedText)
  sendSelectionGestureSample?.({
    selectionSource: 'dblclick-suppressed',
    selectionLengthBucket: lengthBucket,
    selectionMenuOutcome: 'none'
  })
  toolbarState.suppressedGestureRecovery = {
    selectedText,
    lengthBucket,
    expiresAt: Date.now() + SUPPRESSED_GESTURE_RECOVERY_MS,
    actionEmitted: false
  }
}

fns.isEventInsideToolbar = function isEventInsideToolbar(event: Event): boolean {
  return (
    toolbarState.hostElement !== null && event.composedPath().includes(toolbarState.hostElement)
  )
}

/** 保存中 / 结果提示期间锁定浮层，避免滚动、点页、Esc 拆掉反馈。 */
fns.isStatusFeedbackLocked = function isStatusFeedbackLocked(): boolean {
  return isSelectionToolbarStatusLocked(toolbarState.buttonState)
}

export const scrollDismiss = createSelectionToolbarScrollDismissHandler({
  getUiMode: () => toolbarState.uiMode,
  getButtonState: () => toolbarState.buttonState,
  onDismiss: () => fns.hideToolbar(),
  onReposition: () => fns.repositionNoteToolbar()
})

fns.handleScroll = function handleScroll(): void {
  fns.runGuarded(() => {
    scrollDismiss.onScroll()
  })
}

fns.handleMouseDownTracker = function handleMouseDownTracker(event: MouseEvent): void {
  toolbarState.mouseDown = true
  // 仅主键且工具条外记录手势；其余不覆盖既有记录
  if (event.button !== 0) {
    return
  }
  if (fns.isEventInsideToolbar(event)) {
    return
  }
  toolbarState.lastMouseDownGesture = {
    detail: event.detail,
    x: event.clientX,
    y: event.clientY
  }
}

fns.handleMouseUpTracker = function handleMouseUpTracker(): void {
  toolbarState.mouseDown = false
}

fns.handleMouseUp = function handleMouseUp(event: MouseEvent): void {
  fns.runGuarded(() => {
    if (event.button !== 0) {
      return
    }
    if (fns.isEventInsideToolbar(event)) {
      return
    }
    const down = toolbarState.lastMouseDownGesture
    // 一次消费，防陈旧 mousedown 误伤下一次 mouseup
    toolbarState.lastMouseDownGesture = null
    const source = classifySelectionGesture({
      detail: down?.detail ?? null,
      downX: down?.x ?? null,
      downY: down?.y ?? null,
      upX: event.clientX,
      upY: event.clientY
    })
    if (source === 'dblclick-suppressed') {
      fns.suppressToolbarForDblclickGesture()
      return
    }
    // 记录释放点：延迟展示期间选区矩形可能漂移，菜单仍应贴近鼠标
    toolbarState.lastPointerAnchor = { x: event.clientX, y: event.clientY }
    fns.evaluateSelectionAndMaybeShow(source)
  })
}

fns.handleDocumentMouseDown = function handleDocumentMouseDown(event: MouseEvent): void {
  fns.runGuarded(() => {
    if (fns.isEventInsideToolbar(event)) {
      return
    }
    if (fns.isStatusFeedbackLocked()) {
      return
    }
    fns.hideToolbar()
  })
}

fns.handleKeyDown = function handleKeyDown(event: KeyboardEvent): void {
  fns.runGuarded(() => {
    const isSelectionArrow =
      event.shiftKey && (SELECTION_KEY_NAMES as readonly string[]).includes(event.key)
    const isSelectAll = (event.ctrlKey || event.metaKey) && (event.key === 'a' || event.key === 'A')
    if (isSelectionArrow || isSelectAll) {
      toolbarState.lastSelectionKeyDownAt = Date.now()
    }

    if (event.key !== 'Escape') {
      return
    }
    if (fns.isStatusFeedbackLocked()) {
      return
    }
    if (toolbarState.uiMode === 'region_confirm') {
      fns.resolveRegionConfirm(null)
      fns.hideToolbar()
      return
    }
    if (toolbarState.uiMode === 'note') {
      fns.dismissNotePanelOnEscape()
      return
    }
    fns.hideToolbar()
  })
}

fns.handleSelectionChange = function handleSelectionChange(): void {
  fns.runGuarded(() => {
    // 附注 / 框选确认层聚焦时 selectionchange 可能抖动；不因空选区立刻关掉
    if (toolbarState.uiMode === 'note' || toolbarState.uiMode === 'region_confirm') {
      return
    }
    if (fns.isStatusFeedbackLocked()) {
      return
    }
    const text = fns.getSelectedText()
    if (text) {
      fns.clearSuppressedRecoveryIfStaleOrChanged(text)
      if (
        shouldEvaluateSelectionOnChange({
          mouseDown: toolbarState.mouseDown,
          msSinceSelectionKeyDown:
            toolbarState.lastSelectionKeyDownAt === null
              ? null
              : Date.now() - toolbarState.lastSelectionKeyDownAt,
          enabled: toolbarState.toolbarEnabled,
          selectedText: text,
          isSavablePage: isSavablePageUrl(window.location.href)
        })
      ) {
        // 键盘选区无 mouseup 释放点 → 清掉陈旧指针，回落选区矩形锚定
        toolbarState.lastPointerAnchor = null
        fns.evaluateSelectionAndMaybeShow('keyboard')
      }
      return
    }
    fns.clearSuppressedRecoveryIfStaleOrChanged('')
    // 勿在 delay / 快照撑起展示期间因短暂空选区取消弹出（与 evaluateSelection 快照策略一致）
    const toolbarVisible =
      toolbarState.hostElement !== null && toolbarState.hostElement.style.display !== 'none'
    if (
      !shouldHideToolbarOnEmptySelection({
        showTimerPending: toolbarState.showTimer !== null,
        hasPendingCapture: Boolean(toolbarState.pendingCapture?.selectedText),
        toolbarVisible
      })
    ) {
      return
    }
    fns.hideToolbar()
  })
}

fns.handleStorageChanged = function handleStorageChanged(
  changes: { [key: string]: chrome.storage.StorageChange },
  areaName: string
): void {
  fns.runGuarded(() => {
    if (areaName !== 'local' || !(USER_SETTINGS_STORAGE_KEY in changes)) {
      return
    }
    const raw = changes[USER_SETTINGS_STORAGE_KEY]?.newValue
    toolbarState.toolbarEnabled = readSelectionToolbarEnabled(raw)
    toolbarState.toolbarActions = readSelectionToolbarActions(raw)
    toolbarState.captureEchoEnabled = readCaptureEchoEnabled(raw)
    toolbarState.colorModePreference = readColorModePreference(raw)
    toolbarState.accentPreference = readAccentPreference(raw)
    toolbarState.interfaceAnimationPreference = readInterfaceAnimationPreference(raw)
    setHighlightSaveRitualInterfaceAnimationPreferenceIfMounted(
      toolbarState.interfaceAnimationPreference
    )
    // 已显示的划词条本批不要求热切；缓存更新供下次唤起。仍尝试写 host 无害。
    fns.applyCachedAppearanceToToolbarHost()
    try {
      setContentScriptUiLocale(resolveSelectionToolbarLocale(raw, chrome.i18n.getUILanguage()))
    } catch {
      // locale 解析失败不挡浮层开关
    }
    if (!toolbarState.toolbarEnabled) {
      fns.hideToolbar()
      return
    }
    // 总开关仍开：动作表变更时重排可见集（状态条态不打穿）
    fns.syncConfigurableToolbarLayout()
  })
}

/** 供同通道语音横幅 / 框选读取当前颜色模式缓存。 */
export function getSelectionToolbarColorModePreference(): ColorModePreference {
  return toolbarState.colorModePreference
}

/** 供同通道语音横幅读取当前 Accent 缓存。 */
export function getSelectionToolbarAccentPreference(): AccentPreference {
  return toolbarState.accentPreference
}
