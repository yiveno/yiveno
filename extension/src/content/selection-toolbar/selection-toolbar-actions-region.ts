/** 划词浮层框选 / 快捷键 / 语音反馈动作。 */
import { isSavablePageUrl } from '@/infrastructure/browser/active-tab-reader'
import { captureRegionPreview } from '@/infrastructure/messaging/background-client'
import { startRegionCaptureOverlay } from '@/content/selection-toolbar/region-capture'
import type {
  ContentSelectionCommandResponse,
  ContentStartRegionCaptureResponse
} from '@/core/messaging/content-messages'
import { showVoiceFeedbackBanner } from '@/content/selection-toolbar/voice-feedback-banner'
import {
  contentScriptMemoryError,
  isContentScriptMemoryErrorCode
} from '@/infrastructure/i18n/content-script-i18n'
import { toolbarState } from '@/content/selection-toolbar/selection-toolbar-state'
import { fns } from '@/content/selection-toolbar/selection-toolbar-fns'

/**
 * 划词与框选共用的保存链（禁止复制一份保存代码）。
 * @returns true 表示保存响应 ok（含 duplicate）
 */
fns.handleStartRegionCapture =
  async function handleStartRegionCapture(): Promise<ContentStartRegionCaptureResponse> {
    if (!fns.ensureLiveContext()) {
      return { ok: true }
    }
    if (toolbarState.regionCaptureInFlight) {
      return { ok: true }
    }
    if (!isSavablePageUrl(window.location.href)) {
      fns.handleShowSelectionError('CAPTURE_UNSAVABLE_PAGE')
      return { ok: true }
    }

    toolbarState.regionCaptureInFlight = true
    try {
      const outcome = await startRegionCaptureOverlay({
        colorModePreference: toolbarState.colorModePreference
      })
      if (!fns.ensureLiveContext()) {
        return { ok: true }
      }
      if (outcome.status === 'cancelled') {
        return { ok: true }
      }
      if (outcome.status === 'empty') {
        fns.ensureToolbarHost()
        const empty = fns.safeT('region_capture_empty') ?? 'No text to save in that region'
        const anchor = {
          top: 80,
          left: Math.max(40, window.innerWidth / 2 - 80),
          width: 40,
          height: 20
        }
        fns.positionToolbar(anchor, 36)
        fns.showStatus('error', empty)
        fns.scheduleHideToolbar(1800)
        return { ok: true }
      }

      // 浮层已拆除后再截图，避免拍进框选遮罩
      await fns.waitTwoAnimationFrames()
      if (!fns.ensureLiveContext()) {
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
      if (!fns.ensureLiveContext()) {
        return { ok: true }
      }

      const anchor = {
        top: Math.max(16, outcome.extracted.regionCapture.rect.y),
        left: Math.max(16, outcome.extracted.regionCapture.rect.x),
        width: Math.max(40, outcome.extracted.regionCapture.rect.width),
        height: 20
      }
      const confirmed = await fns.openRegionConfirmPanel({
        extracted: outcome.extracted,
        ...(previewDataUrl ? { previewDataUrl } : {}),
        anchor
      })
      if (!fns.ensureLiveContext()) {
        return { ok: true }
      }
      if (!confirmed) {
        toolbarState.regionConfirmNote = undefined
        fns.hideToolbar()
        return { ok: true }
      }

      // 附注旁路：从确认同线附注面板带入（无附注则为 undefined）
      const noteFromConfirm = toolbarState.regionConfirmNote
      toolbarState.regionConfirmNote = undefined

      await fns.persistExcerptCapture({
        selectedText: confirmed.selectedText,
        ...(confirmed.contextBefore ? { contextBefore: confirmed.contextBefore } : {}),
        ...(confirmed.contextAfter ? { contextAfter: confirmed.contextAfter } : {}),
        ...(noteFromConfirm === undefined ? {} : { note: noteFromConfirm }),
        captureEntry: 'region_capture',
        regionCapture: outcome.extracted.regionCapture,
        // P2-05：确认层预览与入库同图，避免再截一次不一致
        ...(previewDataUrl ? { regionPreviewDataUrl: previewDataUrl } : {}),
        regionMode: true
      })
      return { ok: true }
    } finally {
      toolbarState.regionCaptureInFlight = false
    }
  }

/** 保存成功后清掉页内选区高亮（与浮层收起一起给「已收进」反馈）。 */
fns.clearPageSelection = function clearPageSelection(): void {
  try {
    window.getSelection()?.removeAllRanges()
  } catch {
    // 部分页面 Selection API 可能抛错，忽略
  }
}

/** 快捷键：保存当前选区（无附注）。无选区则静默忽略。 */
fns.handleShortcutSave =
  async function handleShortcutSave(): Promise<ContentSelectionCommandResponse> {
    if (!fns.ensureLiveContext()) {
      return { ok: false, errorCode: 'SELECTION_COMMAND_FAILED' }
    }
    if (!isSavablePageUrl(window.location.href)) {
      return { ok: false, errorCode: 'CAPTURE_UNSAVABLE_PAGE' }
    }

    // 抑制误伤回收：与抑制时同用 fns.getSelectedText() 比对；旁路不改返回值与时序
    fns.maybeEmitSuppressedRecoveryAction(fns.getSelectedText())

    fns.clearPendingCapture()
    fns.capturePendingSelection()
    if (!toolbarState.pendingCapture?.selectedText) {
      return { ok: true, skipped: true }
    }

    fns.ensureToolbarHost()
    fns.positionToolbar(toolbarState.pendingCapture.anchorRect, 36)
    const saved = await fns.handleSaveClick({ captureEntry: 'shortcut' })
    return saved ? { ok: true } : { ok: false, errorCode: 'SELECTION_COMMAND_FAILED' }
  }

/** 快捷键：打开附注面板（先快照选区）。无选区则静默忽略。 */
fns.handleShortcutOpenNote =
  async function handleShortcutOpenNote(): Promise<ContentSelectionCommandResponse> {
    if (!fns.ensureLiveContext()) {
      return { ok: false, errorCode: 'SELECTION_COMMAND_FAILED' }
    }
    if (!isSavablePageUrl(window.location.href)) {
      return { ok: false, errorCode: 'CAPTURE_UNSAVABLE_PAGE' }
    }

    // 抑制误伤回收：与抑制时同用 fns.getSelectedText() 比对；旁路不改返回值与时序
    fns.maybeEmitSuppressedRecoveryAction(fns.getSelectedText())

    fns.clearPendingCapture()
    fns.capturePendingSelection()
    if (!toolbarState.pendingCapture?.selectedText) {
      return { ok: true, skipped: true }
    }

    fns.openNotePanel()
    return { ok: true }
  }

/** 右键等路径失败：页内浮层展示具体原因（浮层关闭时不强弹）。 */
fns.handleShowSelectionError = function handleShowSelectionError(errorCode: string): boolean {
  if (!fns.ensureLiveContext() || !toolbarState.toolbarEnabled) {
    return false
  }
  fns.ensureToolbarHost()
  if (!toolbarState.hostElement) {
    return false
  }
  fns.resetActionsView()
  const liveRect = fns.getSelectionRect()
  const anchor = liveRect
    ? { top: liveRect.top, left: liveRect.left, width: liveRect.width, height: liveRect.height }
    : (toolbarState.pendingCapture?.anchorRect ?? { top: 80, left: 80, width: 40, height: 20 })
  fns.positionToolbar(anchor, 36)

  let message: string
  if (isContentScriptMemoryErrorCode(errorCode)) {
    try {
      message = contentScriptMemoryError(errorCode)
    } catch {
      message = fns.safeT('selection_toolbar_failed') ?? 'Failed'
    }
  } else {
    message = fns.safeT('selection_toolbar_failed') ?? 'Failed'
  }
  fns.showStatus('error', message)
  fns.scheduleHideToolbar(1800)
  return true
}

fns.handleShowVoiceFeedback = function handleShowVoiceFeedback(
  message: string,
  title?: string
): boolean {
  if (!fns.ensureLiveContext()) {
    return false
  }
  const dismissLabel = fns.safeT('app_toast_dismiss') ?? 'Dismiss'
  showVoiceFeedbackBanner({
    message,
    dismissLabel,
    colorModePreference: toolbarState.colorModePreference,
    accentPreference: toolbarState.accentPreference,
    ...(title ? { title } : {})
  })
  return true
}
