/** 划词浮层 DOM 渲染。 */
import {
  matchNoteDraft,
  shouldStashNoteDraft
} from '@/content/selection-toolbar/selection-toolbar-logic'
import { toolbarState } from '@/content/selection-toolbar/selection-toolbar-state'
import { fns } from '@/content/selection-toolbar/selection-toolbar-fns'

/** 关闭存后卡片并结束存后窗口（状态条停留窗口一并视为结束）。 */
fns.hideSavedFeedback = function hideSavedFeedback(): void {
  toolbarState.savedFeedbackWindowOpen = false
  if (toolbarState.savedFeedbackPanel) {
    toolbarState.savedFeedbackPanel.classList.remove('is-open')
  }
  if (toolbarState.savedRegionThumbEl!) {
    toolbarState.savedRegionThumbEl!.removeAttribute('src')
    toolbarState.savedRegionThumbEl!.classList.add('is-hidden')
  }
  if (toolbarState.savedUndoButton!) {
    toolbarState.savedUndoButton!.classList.add('is-hidden')
    toolbarState.savedUndoButton!.disabled = false
  }
  fns.hideCaptureEcho()
  toolbarState.lastSavedItemId = null
}

fns.resetActionsView = function resetActionsView(): void {
  // 确认同线打开时被收起 → 视为取消（不落库）；附注子态下 resolve 仍在则一并取消
  if (toolbarState.regionConfirmResolve) {
    fns.resolveRegionConfirm(null)
  }
  toolbarState.buttonState = 'idle'
  toolbarState.uiMode = 'actions'
  fns.setBusy(false)
  fns.hideSavedFeedback()
  fns.hideRegionConfirmUi()

  if (toolbarState.actionsRow) {
    toolbarState.actionsRow.classList.remove('is-hidden')
  }
  if (toolbarState.statusButton!) {
    toolbarState.statusButton!.classList.add('is-hidden')
    toolbarState.statusButton!.classList.remove('status-button--saved', 'status-button--error')
    toolbarState.statusButton!.textContent = ''
  }
  // 按配置重挂可见动作（含 find GS 规则）；隐藏项不占位
  fns.syncConfigurableToolbarLayout()
  if (toolbarState.notePanel) {
    toolbarState.notePanel.classList.remove('is-open')
  }
  // 收起前 stash 非空附注草稿（所有收起路径经此；保存成功前会先清 toolbarState.noteInput）
  if (toolbarState.noteInput && shouldStashNoteDraft(toolbarState.noteInput!.value)) {
    toolbarState.pendingNoteDraft = {
      selectedText: toolbarState.pendingCapture?.selectedText ?? '',
      note: toolbarState.noteInput!.value
    }
  }
  if (toolbarState.noteInput!) {
    toolbarState.noteInput!.value = ''
  }
}

fns.openNotePanel = function openNotePanel(): void {
  if (!fns.ensureLiveContext() || toolbarState.buttonState === 'saving') {
    return
  }
  fns.ensureToolbarHost()
  if (!toolbarState.notePanel || !toolbarState.noteInput!) {
    return
  }

  // 框选确认同线：正文来自编辑框；空文本不打开附注
  if (
    toolbarState.regionConfirmExtracted &&
    toolbarState.regionConfirmInput &&
    toolbarState.regionConfirmResolve
  ) {
    // 框选确认层动作不发 selection-gesture action
    const text = toolbarState.regionConfirmInput!.value.trim()
    if (!text) {
      fns.syncRegionConfirmSaveEnabled()
      toolbarState.regionConfirmInput!.focus()
      return
    }
    const anchor = toolbarState.regionConfirmAnchor ?? {
      top: 80,
      left: 80,
      width: 40,
      height: 20
    }
    toolbarState.pendingCapture = {
      selectedText: text,
      anchorRect: anchor,
      scrollX: window.scrollX,
      scrollY: window.scrollY,
      ...(toolbarState.regionConfirmExtracted.contextBefore
        ? { contextBefore: toolbarState.regionConfirmExtracted.contextBefore }
        : {}),
      ...(toolbarState.regionConfirmExtracted.contextAfter
        ? { contextAfter: toolbarState.regionConfirmExtracted.contextAfter }
        : {})
    }
  } else {
    // 必须在 textarea.focus() 之前快照：聚焦会清掉页内选区
    fns.snapshotPendingSelectionRange()
    fns.capturePendingSelection()
    fns.emitSelectionGestureActionIfNeeded()
  }
  if (!toolbarState.pendingCapture?.selectedText) {
    const gone = fns.safeT('selection_toolbar_selection_gone')
    if (gone !== null) {
      fns.showStatus('error', gone)
      fns.scheduleHideToolbar(1600)
    }
    return
  }

  // 同选区恢复草稿；不同选区丢弃旧草稿
  const restored = matchNoteDraft(
    toolbarState.pendingNoteDraft,
    toolbarState.pendingCapture.selectedText
  )
  if (restored !== null) {
    toolbarState.noteInput!.value = restored
    toolbarState.pendingNoteDraft = null
    toolbarState.noteInput!.setSelectionRange(0, 0)
    toolbarState.noteInput!.scrollTop = 0
  } else {
    toolbarState.pendingNoteDraft = null
    toolbarState.noteInput!.value = ''
  }

  toolbarState.uiMode = 'note'
  toolbarState.notePanel.classList.add('is-open')
  const liveRect = fns.getSelectionRect()
  const anchor = liveRect ?? toolbarState.pendingCapture.anchorRect
  fns.positionToolbar(anchor, 120)
  toolbarState.noteInput!.focus()
}

/** Escape 离开附注：完整收起浮层并还原页内选区焦点（不留无选区悬空条）。 */
fns.dismissNotePanelOnEscape = function dismissNotePanelOnEscape(): void {
  if (toolbarState.buttonState === 'saving') {
    return
  }
  // 框选确认旁路附注：Esc 回到确认同线（非整次取消）
  if (
    toolbarState.regionConfirmResolve &&
    toolbarState.regionConfirmExtracted &&
    toolbarState.regionConfirmPanel
  ) {
    fns.closeNotePanel()
    return
  }
  if (
    toolbarState.noteInput &&
    shouldStashNoteDraft(toolbarState.noteInput!.value) &&
    toolbarState.pendingCapture?.selectedText
  ) {
    toolbarState.pendingNoteDraft = {
      selectedText: toolbarState.pendingCapture.selectedText,
      note: toolbarState.noteInput!.value
    }
  }
  fns.hideToolbar()
  fns.restorePendingSelectionRangeBestEffort()
}

fns.snapshotPendingSelectionRange = function snapshotPendingSelectionRange(): void {
  try {
    const selection = window.getSelection()
    if (selection && selection.rangeCount > 0) {
      toolbarState.pendingSelectionRange = selection.getRangeAt(0).cloneRange()
      return
    }
  } catch {
    // ignore
  }
  toolbarState.pendingSelectionRange = null
}

fns.restorePendingSelectionRangeBestEffort =
  function restorePendingSelectionRangeBestEffort(): void {
    const range = toolbarState.pendingSelectionRange
    toolbarState.pendingSelectionRange = null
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

fns.closeNotePanel = function closeNotePanel(): void {
  if (toolbarState.buttonState === 'saving') {
    return
  }
  // 从框选确认打开的附注：取消附注后回到确认同线（不取消整次框选）
  if (
    toolbarState.regionConfirmResolve &&
    toolbarState.regionConfirmExtracted &&
    toolbarState.regionConfirmPanel
  ) {
    if (toolbarState.noteInput && shouldStashNoteDraft(toolbarState.noteInput!.value)) {
      toolbarState.pendingNoteDraft = {
        selectedText: toolbarState.pendingCapture?.selectedText ?? '',
        note: toolbarState.noteInput!.value
      }
    }
    if (toolbarState.noteInput!) {
      toolbarState.noteInput!.value = ''
    }
    toolbarState.notePanel?.classList.remove('is-open')
    toolbarState.uiMode = 'region_confirm'
    toolbarState.regionConfirmPanel.classList.add('is-open')
    const anchor = toolbarState.regionConfirmAnchor ??
      toolbarState.pendingCapture?.anchorRect ?? { top: 80, left: 80, width: 40, height: 20 }
    fns.positionToolbar(anchor, 200)
    fns.syncRegionConfirmSaveEnabled()
    toolbarState.regionConfirmInput?.focus()
    return
  }
  fns.resetActionsView()
  const rect = fns.getSelectionRect() ?? toolbarState.pendingCapture?.anchorRect
  if (rect && toolbarState.hostElement) {
    fns.positionToolbar(rect, 36)
  }
}
