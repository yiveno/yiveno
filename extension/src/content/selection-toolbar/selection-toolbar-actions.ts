/** 划词浮层保存/找/框选动作。 */
import type { CaptureEntry } from '@/core/memory/capture-entry-model'
import { buildRegionConfirmSelection } from '@/core/capture/region-confirm'
import type { NormalizedTextExcerptSelection } from '@/core/capture/text-excerpt-selection'
import { isGettingStartedPageUrl } from '@/infrastructure/browser/active-tab-reader'
import { captureTextExcerpt, deleteMemoryItem } from '@/infrastructure/messaging/background-client'
import type { RegionCaptureExtracted } from '@/content/selection-toolbar/region-capture'
import {
  contentScriptMemoryError,
  isContentScriptMemoryErrorCode
} from '@/infrastructure/i18n/content-script-i18n'
import { writeRecallPrefill } from '@/infrastructure/storage/first-recall-onboarding-storage'
import {
  toolbarState,
  NOTE_MAX_LENGTH,
  SAVED_FEEDBACK_HIDE_MS
} from '@/content/selection-toolbar/selection-toolbar-state'
import { fns } from '@/content/selection-toolbar/selection-toolbar-fns'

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
  /**
   * P2-05：框选确认层已裁好的预览 dataUrl；有则入库/回传与确认层一致，禁止再截一次造成不一致。
   */
  regionPreviewDataUrl?: string
  /** 框选：显示缩略图 + 撤销；隐藏 try-recall */
  regionMode?: boolean
}

/**
 * 划词与框选共用的保存链（禁止复制一份保存代码）。
 * @returns true 表示保存响应 ok（含 duplicate）
 */
fns.persistExcerptCapture = async function persistExcerptCapture(
  input: PersistExcerptInput
): Promise<boolean> {
  if (!fns.ensureLiveContext() || toolbarState.buttonState === 'saving') {
    return false
  }

  try {
    // 缺 key 用英文兜底，不卡 saving；仅扩展上下文失效才中止
    if (!fns.ensureLiveContext()) {
      return false
    }
    const saving = fns.safeT('selection_toolbar_saving') ?? 'Saving…'
    if (toolbarState.notePanel) {
      toolbarState.notePanel.classList.remove('is-open')
    }
    fns.showStatus('saving', saving)

    const response = await captureTextExcerpt({
      selectedText: input.selectedText,
      sourceUrl: window.location.href,
      pageTitle: document.title,
      ...(input.contextBefore ? { contextBefore: input.contextBefore } : {}),
      ...(input.contextAfter ? { contextAfter: input.contextAfter } : {}),
      ...(input.note === undefined ? {} : { note: input.note }),
      captureEntry: input.captureEntry,
      ...(input.regionCapture ? { regionCapture: input.regionCapture } : {}),
      ...(input.regionPreviewDataUrl ? { regionPreviewDataUrl: input.regionPreviewDataUrl } : {})
    })

    if (!fns.ensureLiveContext()) {
      return false
    }

    if (!response?.ok) {
      let message = fns.safeT('selection_toolbar_failed')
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
          if (fns.isContextInvalidatedError(error) || !fns.isExtensionContextValid()) {
            fns.teardown()
            return false
          }
          throw error
        }
      }
      fns.showStatus('error', message)
      fns.scheduleHideToolbar(1800)
      return false
    }

    const isDuplicate = response && 'duplicate' in response && response.duplicate === true
    const saved = isDuplicate
      ? fns.safeT('selection_toolbar_saved_duplicate')
      : fns.safeT('selection_toolbar_saved')
    if (saved === null) {
      return false
    }
    if (toolbarState.noteInput!) {
      toolbarState.noteInput!.value = ''
    }
    fns.showStatus('saved', saved)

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
    toolbarState.savedFeedbackWindowOpen = true
    if (regionPreviewDataUrl || undoItemId) {
      fns.openSavedCardPanel({
        ...(regionPreviewDataUrl ? { regionPreviewDataUrl } : {}),
        ...(undoItemId ? { undoItemId } : {})
      })
    }

    const savedItemId =
      response && 'item' in response && response.item?.id ? response.item.id : undefined
    // 回响在 saved 态之后异步触发：不 await，不阻塞状态条；命中才开卡。
    fns.scheduleCaptureEchoAfterSave({
      selectedText: input.selectedText,
      ...(savedItemId ? { savedItemId } : {})
    })

    fns.clearPageSelection()
    fns.clearPendingCapture()
    fns.scheduleHideToolbar(SAVED_FEEDBACK_HIDE_MS)
    return true
  } catch (error) {
    if (fns.isContextInvalidatedError(error) || !fns.isExtensionContextValid()) {
      fns.teardown()
      return false
    }
    const failed = fns.safeT('selection_toolbar_failed')
    if (failed === null) {
      return false
    }
    fns.showStatus('error', failed)
    fns.scheduleHideToolbar(1800)
    return false
  }
}

fns.handleSaveClick = async function handleSaveClick(
  options: {
    withNote?: boolean
    captureEntry?: CaptureEntry
  } = {}
): Promise<boolean> {
  if (!fns.ensureLiveContext() || toolbarState.buttonState === 'saving') {
    return false
  }

  // 框选确认同线（含从确认打开的附注）：正文走编辑框 → fns.submitRegionConfirm → 随后 persist
  if (toolbarState.regionConfirmExtracted && toolbarState.regionConfirmResolve) {
    // 框选确认层动作不发 selection-gesture action
    if (options.withNote) {
      const raw = toolbarState.noteInput?.value.trim() ?? ''
      if (!raw) {
        toolbarState.noteInput?.focus()
        return false
      }
      toolbarState.regionConfirmNote = raw.slice(0, NOTE_MAX_LENGTH)
    } else {
      toolbarState.regionConfirmNote = undefined
    }
    return fns.submitRegionConfirm()
  }

  fns.emitSelectionGestureActionIfNeeded()

  const capture = fns.resolveCaptureForSave()
  const selectedText = capture?.selectedText ?? ''
  if (!selectedText) {
    const gone = fns.safeT('selection_toolbar_selection_gone')
    if (gone === null) {
      return false
    }
    if (toolbarState.notePanel) {
      toolbarState.notePanel.classList.remove('is-open')
    }
    fns.showStatus('error', gone)
    fns.scheduleHideToolbar(1600)
    return false
  }

  let note: string | undefined
  if (options.withNote) {
    const raw = toolbarState.noteInput?.value.trim() ?? ''
    if (!raw) {
      toolbarState.noteInput?.focus()
      return false
    }
    note = raw.slice(0, NOTE_MAX_LENGTH)
  }

  return fns.persistExcerptCapture({
    selectedText,
    ...(capture?.contextBefore ? { contextBefore: capture.contextBefore } : {}),
    ...(capture?.contextAfter ? { contextAfter: capture.contextAfter } : {}),
    ...(note === undefined ? {} : { note }),
    captureEntry:
      options.captureEntry ??
      (isGettingStartedPageUrl(window.location.href) ? 'getting_started' : 'selection_toolbar')
  })
}

fns.waitTwoAnimationFrames = function waitTwoAnimationFrames(): Promise<void> {
  return new Promise(resolve => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve()
      })
    })
  })
}

/** 框选保存成功后的撤销（DELETE_MEMORY_ITEM；绝不用于 duplicate）。 */
fns.handleRegionCaptureUndo = async function handleRegionCaptureUndo(): Promise<void> {
  if (!fns.ensureLiveContext() || !toolbarState.lastSavedItemId) {
    return
  }
  const itemId = toolbarState.lastSavedItemId
  const undoLabel = fns.safeT('region_capture_undo') ?? 'Undo'
  const undoingLabel = fns.safeT('region_capture_undoing') ?? 'Undoing…'
  if (toolbarState.savedUndoButton!) {
    toolbarState.savedUndoButton!.disabled = true
    fns.setToolbarIconButtonLabel(toolbarState.savedUndoButton!, undoingLabel)
  }
  try {
    const response = await deleteMemoryItem({ id: itemId })
    if (!fns.ensureLiveContext()) {
      return
    }
    if (!response?.ok) {
      if (toolbarState.savedUndoButton!) {
        toolbarState.savedUndoButton!.disabled = false
        fns.setToolbarIconButtonLabel(toolbarState.savedUndoButton!, undoLabel)
      }
      let message = fns.safeT('selection_toolbar_failed') ?? 'Failed'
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
      fns.showStatus('error', message)
      fns.scheduleHideToolbar(1800)
      return
    }
    const undone = fns.safeT('region_capture_undone') ?? 'Undone'
    fns.showStatus('saved', undone)
    fns.hideSavedFeedback()
    fns.scheduleHideToolbar(1600)
  } catch (error) {
    if (fns.isContextInvalidatedError(error) || !fns.isExtensionContextValid()) {
      fns.teardown()
      return
    }
    if (toolbarState.savedUndoButton!) {
      toolbarState.savedUndoButton!.disabled = false
      fns.setToolbarIconButtonLabel(toolbarState.savedUndoButton!, undoLabel)
    }
    fns.showStatus('error', fns.safeT('selection_toolbar_failed') ?? 'Failed')
    fns.scheduleHideToolbar(1800)
  }
}

/** 确认同线：空文本时禁用工具条 save/find 并显示空文本提示。 */
fns.syncRegionConfirmSaveEnabled = function syncRegionConfirmSaveEnabled(): void {
  if (!toolbarState.regionConfirmInput!) {
    return
  }
  const empty = toolbarState.regionConfirmInput!.value.trim().length === 0
  if (toolbarState.saveButton!) {
    toolbarState.saveButton!.disabled = empty
  }
  if (toolbarState.findButton!) {
    toolbarState.findButton!.disabled = empty
  }
  if (toolbarState.regionConfirmEmptyEl) {
    if (empty) {
      toolbarState.regionConfirmEmptyEl.classList.remove('is-hidden')
    } else {
      toolbarState.regionConfirmEmptyEl.classList.add('is-hidden')
    }
  }
}

/** 仅拆确认编辑区 DOM 态（不 resolve Promise；resolve 由调用方负责）。 */
fns.hideRegionConfirmUi = function hideRegionConfirmUi(): void {
  if (toolbarState.regionConfirmPanel) {
    toolbarState.regionConfirmPanel.classList.remove('is-open')
  }
  if (toolbarState.regionConfirmThumbEl!) {
    toolbarState.regionConfirmThumbEl!.removeAttribute('src')
    toolbarState.regionConfirmThumbEl!.classList.add('is-hidden')
  }
  if (toolbarState.regionConfirmInput!) {
    toolbarState.regionConfirmInput!.value = ''
  }
  if (toolbarState.regionConfirmEmptyEl) {
    toolbarState.regionConfirmEmptyEl.classList.add('is-hidden')
  }
  toolbarState.regionConfirmExtracted = null
  toolbarState.regionConfirmAnchor = null
  if (toolbarState.actionsRow) {
    toolbarState.actionsRow.classList.remove('is-hidden')
  }
  // 恢复工具条按钮可用（非 busy 时）
  if (toolbarState.buttonState === 'idle') {
    if (toolbarState.saveButton!) {
      toolbarState.saveButton!.disabled = false
    }
    if (toolbarState.findButton!) {
      toolbarState.findButton!.disabled = false
    }
  }
}

/** 结束确认同线：resolve 等待中的 Promise，并收起编辑区。 */
fns.resolveRegionConfirm = function resolveRegionConfirm(
  value: NormalizedTextExcerptSelection | null
): void {
  const resolve = toolbarState.regionConfirmResolve
  toolbarState.regionConfirmResolve = null
  if (toolbarState.uiMode === 'region_confirm' || toolbarState.uiMode === 'note') {
    toolbarState.uiMode = 'actions'
  }
  // 取消时清附注旁路；确认保存时旁路留给随后 persist 读取
  if (value === null) {
    toolbarState.regionConfirmNote = undefined
  }
  fns.hideRegionConfirmUi()
  resolve?.(value)
}

/**
 * 工具条保存 / Cmd+Enter：规范编辑框文本后 resolve；空文本则留在同线态。
 * @returns 是否已提交（false = 空文本或未就绪）
 */
fns.submitRegionConfirm = function submitRegionConfirm(): boolean {
  if (
    !toolbarState.regionConfirmInput ||
    !toolbarState.regionConfirmExtracted ||
    toolbarState.buttonState === 'saving'
  ) {
    return false
  }
  const built = buildRegionConfirmSelection(toolbarState.regionConfirmInput!.value, {
    ...(toolbarState.regionConfirmExtracted.contextBefore
      ? { contextBefore: toolbarState.regionConfirmExtracted.contextBefore }
      : {}),
    ...(toolbarState.regionConfirmExtracted.contextAfter
      ? { contextAfter: toolbarState.regionConfirmExtracted.contextAfter }
      : {})
  })
  if (!built) {
    fns.syncRegionConfirmSaveEnabled()
    toolbarState.regionConfirmInput!.focus()
    return false
  }
  // 先取出规范结果，再 resolve（resolve 会清 toolbarState.regionConfirmExtracted）
  fns.resolveRegionConfirm(built)
  return true
}

/**
 * 打开框选确认同线（工具条 + 下方编辑区）；返回校对后的选区，或 null（取消）。
 * 打开期间 toolbarState.regionCaptureInFlight 由调用方保持 true。
 */
fns.openRegionConfirmPanel = function openRegionConfirmPanel(input: {
  extracted: RegionCaptureExtracted
  previewDataUrl?: string
  anchor: { top: number; left: number; width: number; height: number }
}): Promise<NormalizedTextExcerptSelection | null> {
  // 若上一次确认未结束，先取消
  if (toolbarState.regionConfirmResolve) {
    fns.resolveRegionConfirm(null)
  }
  fns.ensureToolbarHost()
  if (!toolbarState.regionConfirmPanel || !toolbarState.regionConfirmInput!) {
    return Promise.resolve(null)
  }

  fns.clearHideTimer()
  fns.hideSavedFeedback()
  if (toolbarState.notePanel) {
    toolbarState.notePanel.classList.remove('is-open')
  }
  // 同线：工具条保持可见（不再隐藏 toolbarState.actionsRow）
  if (toolbarState.actionsRow) {
    toolbarState.actionsRow.classList.remove('is-hidden')
  }
  if (toolbarState.statusButton!) {
    toolbarState.statusButton!.classList.add('is-hidden')
    toolbarState.statusButton!.classList.remove('status-button--saved', 'status-button--error')
    toolbarState.statusButton!.textContent = ''
  }
  toolbarState.buttonState = 'idle'

  toolbarState.regionConfirmExtracted = input.extracted
  toolbarState.regionConfirmAnchor = input.anchor
  toolbarState.regionConfirmNote = undefined
  toolbarState.regionConfirmInput!.value = input.extracted.selectedText
  if (toolbarState.regionConfirmThumbEl!) {
    if (input.previewDataUrl) {
      toolbarState.regionConfirmThumbEl!.src = input.previewDataUrl
      toolbarState.regionConfirmThumbEl!.classList.remove('is-hidden')
    } else {
      toolbarState.regionConfirmThumbEl!.removeAttribute('src')
      toolbarState.regionConfirmThumbEl!.classList.add('is-hidden')
    }
  }
  if (toolbarState.regionConfirmEmptyEl) {
    toolbarState.regionConfirmEmptyEl.textContent =
      fns.safeT('region_capture_confirm_empty') ?? 'No text to save'
  }

  toolbarState.uiMode = 'region_confirm'
  fns.syncConfigurableToolbarLayout()
  fns.syncRegionConfirmSaveEnabled()
  toolbarState.regionConfirmPanel.classList.add('is-open')
  fns.positionToolbar(input.anchor, 200)
  // 停在顶部 / 首字，避免 setSelectionRange(末尾) 把长文滚到底部
  toolbarState.regionConfirmInput!.scrollTop = 0
  toolbarState.regionConfirmInput!.focus()
  toolbarState.regionConfirmInput!.setSelectionRange(0, 0)

  return new Promise(resolve => {
    toolbarState.regionConfirmResolve = resolve
  })
}

/** SW → START_REGION_CAPTURE：挂浮层 → 提取 → 确认层 → 用户确认后保存。 */
