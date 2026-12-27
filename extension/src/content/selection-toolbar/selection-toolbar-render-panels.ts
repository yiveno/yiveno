/** 划词浮层 DOM 渲染。 */
import { buildRegionConfirmSelection } from '@/core/capture/region-confirm'
import { buildRecallPrefillClue } from '@/core/recall/build-prefill-clue'
import {
  ECHO_AUTO_COLLAPSE_MS,
  planCaptureEchoUi,
  remainingEchoCollapseMs,
  toolbarHideDelayAfterEchoMs,
  type CaptureEchoUiPresentation
} from '@/core/recall/capture-echo-ui'
import { isGettingStartedPageUrl } from '@/infrastructure/browser/active-tab-reader'
import {
  navigateActiveTab,
  openRecallShell,
  recordCaptureEchoOpenClickedViaBackground,
  recordCaptureEchoShownViaBackground,
  recordMemoryOpen,
  recordSelectionFindClickedViaBackground,
  resolveCaptureEchoViaBackground
} from '@/infrastructure/messaging/background-client'
import { CAPTURE_ECHO_SELECTED_TEXT_MAX } from '@/core/messaging/capture-echo-limits'
import { resolveCaptureEchoTierIcon } from '@/ui/icons/memory-type-icons'
import { getContentScriptUILanguage } from '@/infrastructure/i18n/content-script-i18n'
import { getHighlightSaveRitualController } from '@/content/selection-toolbar/highlight-save-ritual'
import { toolbarState } from '@/content/selection-toolbar/selection-toolbar-state'
import { fns } from '@/content/selection-toolbar/selection-toolbar-fns'

fns.openSavedCardPanel = function openSavedCardPanel(input: {
  regionPreviewDataUrl?: string
  /** 非 duplicate 时传入；显示撤销按钮 */
  undoItemId?: string
}): void {
  if (!toolbarState.savedFeedbackPanel) {
    return
  }
  toolbarState.lastSavedItemId = input.undoItemId ?? null

  if (toolbarState.savedRegionThumbEl!) {
    if (input.regionPreviewDataUrl) {
      toolbarState.savedRegionThumbEl!.src = input.regionPreviewDataUrl
      toolbarState.savedRegionThumbEl!.classList.remove('is-hidden')
    } else {
      toolbarState.savedRegionThumbEl!.removeAttribute('src')
      toolbarState.savedRegionThumbEl!.classList.add('is-hidden')
    }
  }
  if (toolbarState.savedUndoButton!) {
    if (input.undoItemId) {
      toolbarState.savedUndoButton!.classList.remove('is-hidden')
      toolbarState.savedUndoButton!.disabled = false
      fns.setToolbarIconButtonLabel(
        toolbarState.savedUndoButton!,
        fns.safeT('region_capture_undo') ?? 'Undo'
      )
    } else {
      toolbarState.savedUndoButton!.classList.add('is-hidden')
    }
  }

  toolbarState.savedFeedbackPanel.classList.add('is-open')
  fns.hideCaptureEcho()
}

fns.clearEchoCollapseTimer = function clearEchoCollapseTimer(): void {
  if (toolbarState.echoCollapseTimer) {
    clearTimeout(toolbarState.echoCollapseTimer)
    toolbarState.echoCollapseTimer = null
  }
  toolbarState.echoCollapseDeadlineMs = null
}

/**
 * 武装回响自动收起；展示期内工具条收起与回响同拍（含暂停后续上剩余时间）。
 */
fns.armEchoCollapseTimer = function armEchoCollapseTimer(ms: number = ECHO_AUTO_COLLAPSE_MS): void {
  fns.clearEchoCollapseTimer()
  // 回响展示期：清掉存后 5s hide，改由本计时统管工具条收起
  fns.clearHideTimer()
  const delayMs = toolbarHideDelayAfterEchoMs(ms)
  toolbarState.echoCollapseRemainingMs = delayMs
  if (delayMs <= 0) {
    fns.hideCaptureEcho()
    fns.hideToolbar()
    return
  }
  const startedAt = Date.now()
  toolbarState.echoCollapseDeadlineMs = startedAt + delayMs
  toolbarState.echoCollapseTimer = setTimeout(() => {
    toolbarState.echoCollapseTimer = null
    toolbarState.echoCollapseDeadlineMs = null
    fns.hideCaptureEcho()
    // 回响收起后同步收工具条，避免卡悬空或条先消失
    fns.hideToolbar()
  }, delayMs)
}

/** 悬停 / 聚焦回响行：暂停收起计时；工具条同期不得收起。 */
fns.pauseEchoCollapseTimer = function pauseEchoCollapseTimer(): void {
  if (!toolbarState.echoCollapseTimer) {
    return
  }
  toolbarState.echoCollapseRemainingMs = remainingEchoCollapseMs({
    nowMs: Date.now(),
    deadlineMs: toolbarState.echoCollapseDeadlineMs
  })
  clearTimeout(toolbarState.echoCollapseTimer)
  toolbarState.echoCollapseTimer = null
  toolbarState.echoCollapseDeadlineMs = null
  fns.clearHideTimer()
}

/** 移开回响行：按剩余时间继续收起（工具条同拍）。 */
fns.resumeEchoCollapseTimer = function resumeEchoCollapseTimer(): void {
  if (toolbarState.echoCollapseTimer || !toolbarState.activeEchoPresentation) {
    return
  }
  fns.armEchoCollapseTimer(toolbarState.echoCollapseRemainingMs)
}

/** 当前卡片是否仍有框选缩略图/撤销（无则回响收起后可关面板）。 */
fns.hasSavedRegionCardContent = function hasSavedRegionCardContent(): boolean {
  const thumbVisible = Boolean(
    toolbarState.savedRegionThumbEl &&
    !toolbarState.savedRegionThumbEl!.classList.contains('is-hidden') &&
    toolbarState.savedRegionThumbEl!.getAttribute('src')
  )
  const undoVisible = Boolean(
    toolbarState.savedUndoButton && !toolbarState.savedUndoButton!.classList.contains('is-hidden')
  )
  return thumbVisible || undoVisible
}

/** 收起回响行（框选缩略图/撤销保留；仅回响开的面板一并关）。 */
fns.hideCaptureEcho = function hideCaptureEcho(): void {
  fns.clearEchoCollapseTimer()
  toolbarState.echoCollapseRemainingMs = ECHO_AUTO_COLLAPSE_MS
  toolbarState.activeEchoPresentation = null
  toolbarState.activeEchoTelemetrySession = null
  if (toolbarState.savedEchoTextEl) {
    toolbarState.savedEchoTextEl.textContent = ''
  }
  if (toolbarState.savedEchoEl) {
    toolbarState.savedEchoEl.classList.add('is-slot-empty')
  }
  if (toolbarState.savedEchoOpenButton!) {
    toolbarState.savedEchoOpenButton!.disabled = false
  }
  if (toolbarState.savedFeedbackPanel && !fns.hasSavedRegionCardContent()) {
    toolbarState.savedFeedbackPanel.classList.remove('is-open')
  }
}

/** 连续保存回响世代号：过期响应丢弃，防串台。 */
/** 命中后打开卡片并展示回响；收起计时顺延工具条（悬停/聚焦暂停同拍）。 */
fns.showCaptureEcho = function showCaptureEcho(presentation: CaptureEchoUiPresentation): void {
  if (
    !toolbarState.savedEchoEl ||
    !toolbarState.savedEchoTextEl ||
    !toolbarState.savedEchoOpenButton ||
    !toolbarState.savedFeedbackPanel
  ) {
    return
  }
  let line: string
  try {
    line = presentation.hasNote
      ? fns.t('selection_toolbar_capture_echo_with_note', [
          presentation.relativeTime,
          presentation.preview
        ])
      : fns.t('selection_toolbar_capture_echo_excerpt', [
          presentation.relativeTime,
          presentation.preview
        ])
  } catch {
    return
  }
  toolbarState.savedEchoTextEl.textContent = line
  toolbarState.savedEchoTextEl.title = line
  // 入账仪式回响层：仅命中旧重点时出现关联小字（pointer-events:none）
  try {
    getHighlightSaveRitualController().showAssociation(line)
  } catch {
    // 仪式层失败不挡交互回响卡
  }
  if (toolbarState.savedEchoTypeIconEl) {
    const typeLabelKey =
      presentation.tier === 2 ? ('type_label_bookmark' as const) : ('type_label_excerpt' as const)
    let typeLabel: string
    try {
      typeLabel = fns.t(typeLabelKey)
    } catch {
      typeLabel = typeLabelKey === 'type_label_bookmark' ? 'Bookmark' : 'Highlight'
    }
    fns.applyToolbarMemoryTypeIcon(
      toolbarState.savedEchoTypeIconEl,
      resolveCaptureEchoTierIcon(presentation.tier),
      typeLabel
    )
  }
  fns.setToolbarIconButtonLabel(
    toolbarState.savedEchoOpenButton!,
    fns.safeT('selection_toolbar_capture_echo_open_aria') ?? 'Open the related saved item'
  )
  toolbarState.savedEchoOpenButton!.disabled = false
  toolbarState.savedFeedbackPanel.classList.add('is-open')
  toolbarState.savedEchoEl.classList.remove('is-slot-empty')
  toolbarState.activeEchoPresentation = presentation
  toolbarState.activeEchoTelemetrySession = null
  fns.armEchoCollapseTimer(ECHO_AUTO_COLLAPSE_MS)

  // DOM 已写入后再记 shown（未展示不计）
  void recordCaptureEchoShownViaBackground({
    memoryItemId: presentation.memoryItemId,
    tier: presentation.tier
  })
    .then(response => {
      if (!response?.ok || !('telemetrySession' in response) || !response.telemetrySession) {
        return
      }
      if (toolbarState.activeEchoPresentation?.memoryItemId !== presentation.memoryItemId) {
        return
      }
      toolbarState.activeEchoTelemetrySession = response.telemetrySession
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
fns.scheduleCaptureEchoAfterSave = function scheduleCaptureEchoAfterSave(input: {
  selectedText: string
  savedItemId?: string
}): void {
  // content 早退：关开关不发 RESOLVE_CAPTURE_ECHO（SW 仍有第二道闸）
  if (!toolbarState.captureEchoEnabled) {
    return
  }
  const selectedText = input.selectedText.trim().slice(0, CAPTURE_ECHO_SELECTED_TEXT_MAX)
  if (!selectedText) {
    return
  }
  const generation = ++toolbarState.captureEchoGeneration
  void (async () => {
    try {
      if (!fns.ensureLiveContext() || !toolbarState.captureEchoEnabled) {
        return
      }
      const response = await resolveCaptureEchoViaBackground({
        selectedText,
        ...(input.savedItemId ? { excludeItemId: input.savedItemId } : {}),
        locale: getContentScriptUILanguage()
      })
      if (generation !== toolbarState.captureEchoGeneration) {
        return
      }
      if (!fns.ensureLiveContext()) {
        return
      }
      if (!toolbarState.savedFeedbackWindowOpen || !response?.ok || !('echo' in response)) {
        return
      }
      const presentation = response.echo
      const plan = planCaptureEchoUi({
        savedWindowOpen: toolbarState.savedFeedbackWindowOpen,
        presentation
      })
      if (!plan.show || generation !== toolbarState.captureEchoGeneration) {
        return
      }
      fns.showCaptureEcho(plan.presentation)
    } catch {
      // 回响失败不得改保存结果、不出 error 态
    }
  })()
}

/** 展开参考：打开旧条目详情（摘录→detail.html；书签→原 URL）。 */
fns.handleCaptureEchoOpenClick = async function handleCaptureEchoOpenClick(): Promise<void> {
  if (!fns.ensureLiveContext() || !toolbarState.activeEchoPresentation) {
    return
  }
  const presentation = toolbarState.activeEchoPresentation
  const session = toolbarState.activeEchoTelemetrySession
  if (session) {
    void recordCaptureEchoOpenClickedViaBackground(session).catch(() => {
      // 埋点失败不挡导航
    })
  }
  if (toolbarState.savedEchoOpenButton!) {
    toolbarState.savedEchoOpenButton!.disabled = true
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
    if (!fns.ensureLiveContext()) {
      return
    }
    if (response?.ok) {
      fns.hideCaptureEcho()
      fns.hideToolbar()
      return
    }
  } catch {
    // 静默：不改保存态
  }
  if (toolbarState.savedEchoOpenButton!) {
    toolbarState.savedEchoOpenButton!.disabled = false
  }
}

/** 预填开 Side Panel（不自动发）；成功收起浮层，失败报错。 */
fns.openRecallWithPrefill = async function openRecallWithPrefill(
  prefill: string
): Promise<boolean> {
  const openFailedLabel =
    fns.safeT('selection_toolbar_open_recall_failed') ?? 'Could not open the side panel.'
  try {
    // 预填交给 SW：先开火开壳再写 session（content 先 await storage 会丢手势且与 Panel mount 竞态）。
    const response = await openRecallShell({ clue: prefill, autoSubmit: false })
    if (!fns.ensureLiveContext()) {
      return false
    }
    if (response?.ok) {
      fns.hideToolbar()
      return true
    }
    fns.showStatus('error', openFailedLabel)
    fns.scheduleHideToolbar(3200)
    return false
  } catch (error) {
    if (fns.isContextInvalidatedError(error) || !fns.isExtensionContextValid()) {
      fns.teardown()
      return false
    }
    fns.showStatus('error', openFailedLabel)
    fns.scheduleHideToolbar(3200)
    return false
  }
}

/**
 * 划选「用这段来找」：选区 → composer 预填（可改、不自动发）。
 * 不要求先 Capture；找的是库里已有痕迹，不是「刚划的这段本身」。
 */
fns.handleFindWithSelectionClick = async function handleFindWithSelectionClick(): Promise<void> {
  if (
    !fns.ensureLiveContext() ||
    !toolbarState.findButton ||
    toolbarState.buttonState === 'saving'
  ) {
    return
  }
  if (isGettingStartedPageUrl(window.location.href)) {
    return
  }

  fns.clearHideTimer()

  // 框选确认同线：clue 来自编辑框规范文本；空文本与 save 同步不触发
  if (
    toolbarState.regionConfirmExtracted &&
    toolbarState.regionConfirmInput &&
    toolbarState.regionConfirmResolve
  ) {
    // 框选确认层动作不发 selection-gesture action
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
      return
    }
    const prefill = buildRecallPrefillClue(built.selectedText)
    if (!prefill) {
      fns.showStatus('error', fns.safeT('selection_toolbar_selection_gone') ?? 'Selection is gone')
      fns.scheduleHideToolbar(1600)
      return
    }
    // 埋点：仅 source，不带选区/clue；失败静默，不挡开壳
    void recordSelectionFindClickedViaBackground({ source: 'region_confirm' }).catch(() => {})
    const openingLabel = fns.safeT('selection_toolbar_opening_recall') ?? 'Opening…'
    const previousTitle = toolbarState.findButton!.title
    const previousAria = toolbarState.findButton!.getAttribute('aria-label') ?? previousTitle
    toolbarState.findButton!.disabled = true
    toolbarState.findButton!.title = openingLabel
    toolbarState.findButton!.setAttribute('aria-label', openingLabel)
    toolbarState.findButton!.setAttribute('aria-busy', 'true')
    const ok = await fns.openRecallWithPrefill(prefill)
    // 开壳成功会 fns.hideToolbar → 取消确认（不落库）；失败则恢复禁用态
    if (!ok && toolbarState.findButton!) {
      toolbarState.findButton!.title = previousTitle
      toolbarState.findButton!.setAttribute('aria-label', previousAria)
      toolbarState.findButton!.removeAttribute('aria-busy')
      fns.syncRegionConfirmSaveEnabled()
    }
    return
  }

  fns.emitSelectionGestureActionIfNeeded()
  fns.capturePendingSelection()
  const selectedText = toolbarState.pendingCapture?.selectedText || fns.getSelectedText()
  const prefill = buildRecallPrefillClue(selectedText)
  if (!prefill) {
    fns.showStatus('error', fns.safeT('selection_toolbar_selection_gone') ?? 'Selection is gone')
    fns.scheduleHideToolbar(1600)
    return
  }

  // 埋点：仅 source，不带选区/clue；失败静默，不挡开壳
  void recordSelectionFindClickedViaBackground({ source: 'selection' }).catch(() => {})
  const openingLabel = fns.safeT('selection_toolbar_opening_recall') ?? 'Opening…'
  const previousTitle = toolbarState.findButton!.title
  const previousAria = toolbarState.findButton!.getAttribute('aria-label') ?? previousTitle
  toolbarState.findButton!.disabled = true
  toolbarState.findButton!.title = openingLabel
  toolbarState.findButton!.setAttribute('aria-label', openingLabel)
  toolbarState.findButton!.setAttribute('aria-busy', 'true')
  const ok = await fns.openRecallWithPrefill(prefill)
  if (!ok && toolbarState.findButton!) {
    toolbarState.findButton!.disabled = false
    toolbarState.findButton!.title = previousTitle
    toolbarState.findButton!.setAttribute('aria-label', previousAria)
    toolbarState.findButton!.removeAttribute('aria-busy')
  }
}
