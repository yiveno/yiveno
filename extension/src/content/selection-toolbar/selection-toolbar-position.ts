/** 划词浮层定位与显隐。 */
import {
  computeSelectionToolbarAnchor,
  resolveScrolledSelectionAnchor,
  selectionLengthBucket,
  type SelectionGestureSource
} from '@/content/selection-toolbar/selection-toolbar-logic'

import { toolbarState } from '@/content/selection-toolbar/selection-toolbar-state'
import { fns } from '@/content/selection-toolbar/selection-toolbar-fns'
import { sendSelectionGestureSample } from '@/content/selection-toolbar/content-error-probe'

fns.positionToolbar = function positionToolbar(
  rect: { top: number; left: number; width: number; height: number },
  estimatedHeight: number,
  pointer: { x: number; y: number } | null = null
): void {
  if (!toolbarState.hostElement) {
    return
  }
  // 先显示再量宽：display:none 时 offsetWidth 为 0
  toolbarState.hostElement.style.display = 'block'
  const toolbarWidth = toolbarState.shellElement?.offsetWidth || 320
  const anchor = computeSelectionToolbarAnchor(rect, {
    estimatedHeight,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    toolbarWidth,
    ...(pointer ? { pointer } : {})
  })
  toolbarState.hostElement.style.top = `${anchor.top}px`
  toolbarState.hostElement.style.left = `${anchor.left}px`
}

/** 附注模式滚动：按快照锚点跟随；滚出视口则收起（走草稿 stash）。 */
fns.repositionNoteToolbar = function repositionNoteToolbar(): void {
  if (toolbarState.uiMode !== 'note' || !toolbarState.pendingCapture) {
    return
  }
  const next = resolveScrolledSelectionAnchor({
    snapshotRect: toolbarState.pendingCapture.anchorRect,
    snapshotScroll: {
      x: toolbarState.pendingCapture.scrollX,
      y: toolbarState.pendingCapture.scrollY
    },
    currentScroll: { x: window.scrollX, y: window.scrollY },
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight
  })
  if (!next) {
    fns.closeNotePanel()
    return
  }
  fns.positionToolbar(next, 120)
}

fns.hideToolbar = function hideToolbar(): void {
  fns.clearShowTimer()
  fns.clearHideTimer()
  toolbarState.lastPointerAnchor = null
  toolbarState.lastShownGestureSession = null
  if (toolbarState.hostElement) {
    toolbarState.hostElement.style.display = 'none'
  }
  fns.resetActionsView()
  fns.clearPendingCapture()
}

/**
 * 菜单真正展示后发 selection-gesture shown（DEV）；同选区文本不重复发。
 */
fns.emitSelectionGestureShownIfNeeded = function emitSelectionGestureShownIfNeeded(
  gestureSource: Exclude<SelectionGestureSource, 'dblclick-suppressed'>,
  selectedText: string
): void {
  if (!selectedText) {
    return
  }
  if (toolbarState.lastShownGestureSession?.selectedText === selectedText) {
    return
  }
  const lengthBucket = selectionLengthBucket(selectedText)
  sendSelectionGestureSample?.({
    selectionSource: gestureSource,
    selectionLengthBucket: lengthBucket,
    selectionMenuOutcome: 'shown'
  })
  toolbarState.lastShownGestureSession = {
    source: gestureSource,
    lengthBucket,
    selectedText,
    actionEmitted: false
  }
}

/** 用户对已展示菜单点 save/find/note：同一次展示只发一次 action。 */
fns.emitSelectionGestureActionIfNeeded = function emitSelectionGestureActionIfNeeded(): void {
  const session = toolbarState.lastShownGestureSession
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
fns.maybeEmitSuppressedRecoveryAction = function maybeEmitSuppressedRecoveryAction(
  currentSelectedText: string
): void {
  const recovery = toolbarState.suppressedGestureRecovery
  if (!recovery || recovery.actionEmitted) {
    return
  }
  if (Date.now() >= recovery.expiresAt) {
    toolbarState.suppressedGestureRecovery = null
    return
  }
  if (currentSelectedText !== recovery.selectedText) {
    toolbarState.suppressedGestureRecovery = null
    return
  }
  sendSelectionGestureSample?.({
    selectionSource: 'dblclick-suppressed',
    selectionLengthBucket: recovery.lengthBucket,
    selectionMenuOutcome: 'action'
  })
  toolbarState.suppressedGestureRecovery = null
}

/** 选区变化或超时后清掉抑制回收记录（原文不进探针）。 */
fns.clearSuppressedRecoveryIfStaleOrChanged = function clearSuppressedRecoveryIfStaleOrChanged(
  currentSelectedText: string
): void {
  const recovery = toolbarState.suppressedGestureRecovery
  if (!recovery) {
    return
  }
  if (Date.now() >= recovery.expiresAt || currentSelectedText !== recovery.selectedText) {
    toolbarState.suppressedGestureRecovery = null
  }
}

fns.showToolbarAt = function showToolbarAt(
  rect: DOMRect,
  gestureSource: Exclude<SelectionGestureSource, 'dblclick-suppressed'>
): void {
  if (!fns.ensureLiveContext()) {
    return
  }
  fns.ensureToolbarHost()
  if (!toolbarState.hostElement) {
    return
  }

  fns.resetActionsView()
  fns.capturePendingSelection()
  // 有 mouseup 点则锚释放点；键盘选区 toolbarState.lastPointerAnchor 为 null → 选区矩形回落
  fns.positionToolbar(rect, 36, toolbarState.lastPointerAnchor)
  const shownText = toolbarState.pendingCapture?.selectedText || fns.getSelectedText()
  fns.emitSelectionGestureShownIfNeeded(gestureSource, shownText)
}

fns.scheduleHideToolbar = function scheduleHideToolbar(delayMs = 0): void {
  fns.clearHideTimer()
  toolbarState.hidePauseDepth = 0
  const remaining = Math.max(0, delayMs)
  toolbarState.hideRemainingMs = remaining
  if (remaining === 0) {
    fns.runGuarded(() => {
      fns.hideToolbar()
    })
    return
  }
  toolbarState.hideDeadlineMs = Date.now() + remaining
  toolbarState.hideTimer = setTimeout(() => {
    toolbarState.hideTimer = null
    toolbarState.hideDeadlineMs = null
    toolbarState.hideRemainingMs = 0
    toolbarState.hidePauseDepth = 0
    fns.runGuarded(() => {
      fns.hideToolbar()
    })
  }, remaining)
}
