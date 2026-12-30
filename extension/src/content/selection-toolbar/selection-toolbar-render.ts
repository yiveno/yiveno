/** 划词浮层 DOM 渲染。 */
import { isGettingStartedPageUrl } from '@/infrastructure/browser/active-tab-reader'
import {
  buildSelectionToolbarRenderSlots,
  joinToolbarAriaLabels
} from '@/content/selection-toolbar/selection-toolbar-logic'
import { resolveSelectionToolbarColorScheme } from '@/content/selection-toolbar/selection-toolbar-settings-lite'
import { SELECTION_TOOLBAR_ACTION_ICONS } from '@/ui/selection-toolbar-chrome'
import { applyAccentPreferenceToElement } from '@/ui/color-mode/apply-accent-preference'
import { applyColorSchemeToElement } from '@/ui/color-mode/apply-color-scheme'
import { getContentScriptUILanguage } from '@/infrastructure/i18n/content-script-i18n'
import {
  adoptShadowCss,
  closeContentPopoverHost,
  openContentPopoverHost
} from '@/content/selection-toolbar/adopt-shadow-styles'
import { getSelectionToolbarShadowStyles } from '@/content/selection-toolbar/selection-toolbar-shadow-styles'
import {
  toolbarState,
  TOOLBAR_HOST_ID,
  NOTE_MAX_LENGTH
} from '@/content/selection-toolbar/selection-toolbar-state'
import { fns } from '@/content/selection-toolbar/selection-toolbar-fns'

fns.ensureToolbarHost = function ensureToolbarHost(): void {
  if (!fns.ensureLiveContext()) {
    return
  }
  if (toolbarState.hostElement?.isConnected) {
    return
  }

  // 扩展热重载后旧 host 可能残留；先清再挂，避免只剩旧版单按钮
  const staleHost = document.getElementById(TOOLBAR_HOST_ID)
  closeContentPopoverHost(staleHost)
  staleHost?.remove()

  const saveLabel = fns.safeT('context_menu_save_selection')
  const findLabel = fns.safeT('selection_toolbar_try_recall')
  const noteLabel = fns.safeT('selection_toolbar_add_note')
  const notePlaceholder = fns.safeT('selection_toolbar_note_placeholder')
  if (saveLabel === null || findLabel === null || noteLabel === null || notePlaceholder === null) {
    return
  }

  toolbarState.hostElement = document.createElement('div')
  toolbarState.hostElement.id = TOOLBAR_HOST_ID
  toolbarState.hostElement.style.position = 'fixed'
  toolbarState.hostElement.style.top = '0'
  toolbarState.hostElement.style.left = '0'
  toolbarState.hostElement.style.pointerEvents = 'none'
  applyColorSchemeToElement(
    toolbarState.hostElement,
    resolveSelectionToolbarColorScheme({ colorModePreference: toolbarState.colorModePreference })
  )
  applyAccentPreferenceToElement(toolbarState.hostElement, toolbarState.accentPreference)

  toolbarState.shadowRoot = toolbarState.hostElement.attachShadow({ mode: 'closed' })
  adoptShadowCss(toolbarState.shadowRoot!, getSelectionToolbarShadowStyles())

  toolbarState.actionsRow = document.createElement('div')
  toolbarState.actionsRow.className = 'toolbar'
  toolbarState.actionsRow.setAttribute('role', 'toolbar')

  toolbarState.saveButton = fns.createIconActionButton(
    SELECTION_TOOLBAR_ACTION_ICONS.save,
    saveLabel,
    'save'
  )
  toolbarState.saveButton!.addEventListener(
    'mousedown',
    fns.preserveSelectionOnMouseDown as EventListener
  )
  toolbarState.saveButton!.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    void fns.handleSaveClick()
  })

  // 选区当 clue 开 Recall（不必先存）；GS 页隐藏，避免与 Step 2 抢路径
  toolbarState.findButton = fns.createIconActionButton(
    SELECTION_TOOLBAR_ACTION_ICONS.find,
    findLabel,
    'find'
  )
  toolbarState.findButton!.addEventListener(
    'mousedown',
    fns.preserveSelectionOnMouseDown as EventListener
  )
  toolbarState.findButton!.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    void fns.handleFindWithSelectionClick()
  })

  toolbarState.noteButton = fns.createIconActionButton(
    SELECTION_TOOLBAR_ACTION_ICONS.note,
    noteLabel,
    'note'
  )
  toolbarState.noteButton!.addEventListener(
    'mousedown',
    fns.preserveSelectionOnMouseDown as EventListener
  )
  toolbarState.noteButton!.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    fns.openNotePanel()
  })

  toolbarState.statusButton = document.createElement('button')
  toolbarState.statusButton!.type = 'button'
  toolbarState.statusButton!.className = 'status-button is-hidden'
  toolbarState.statusButton!.disabled = true

  // 初始按配置顺序挂载（默认 save→find→note）；分隔线随可见集生成
  fns.syncConfigurableToolbarLayout()

  toolbarState.notePanel = document.createElement('div')
  toolbarState.notePanel.className = 'note-panel'

  toolbarState.noteInput = document.createElement('textarea')
  toolbarState.noteInput!.className = 'note-input'
  toolbarState.noteInput!.rows = 2
  toolbarState.noteInput!.maxLength = NOTE_MAX_LENGTH
  toolbarState.noteInput!.placeholder = notePlaceholder
  toolbarState.noteInput!.setAttribute('aria-label', notePlaceholder)
  toolbarState.noteInput!.addEventListener('mousedown', event => {
    // 聚焦输入时保留页内选区，避免浮层一开选区就丢
    event.stopPropagation()
  })
  toolbarState.noteInput!.addEventListener('keydown', event => {
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      fns.dismissNotePanelOnEscape()
      return
    }
    // Enter 保存；Shift+Enter 换行；IME 合成中不触发
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      void fns.handleSaveClick({ withNote: true })
    }
  })
  toolbarState.noteInput!.addEventListener('blur', () => {
    // 延迟一拍：让 Enter 保存先进入 saving，避免失焦误取消
    window.setTimeout(() => {
      if (toolbarState.tornDown || !fns.ensureLiveContext()) {
        return
      }
      if (toolbarState.uiMode !== 'note') {
        return
      }
      if (
        toolbarState.buttonState === 'saving' ||
        toolbarState.buttonState === 'saved' ||
        toolbarState.buttonState === 'error'
      ) {
        return
      }
      fns.closeNotePanel()
    }, 0)
  })

  const noteActions = document.createElement('div')
  noteActions.className = 'note-actions'

  const noteSaveLabel = fns.safeT('selection_toolbar_note_save') ?? 'Save'
  toolbarState.noteSaveButton = fns.createToolbarIconButton(
    'check',
    noteSaveLabel,
    'note-action-button note-action-button--primary note-action-button--icon'
  )
  toolbarState.noteSaveButton!.addEventListener(
    'mousedown',
    fns.preserveSelectionOnMouseDown as EventListener
  )
  toolbarState.noteSaveButton!.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    void fns.handleSaveClick({ withNote: true })
  })

  const noteCancelLabel = fns.safeT('common_cancel') ?? 'Cancel'
  toolbarState.noteCancelButton = fns.createToolbarIconButton(
    'close',
    noteCancelLabel,
    'note-action-button note-action-button--icon'
  )
  toolbarState.noteCancelButton!.addEventListener(
    'mousedown',
    fns.preserveSelectionOnMouseDown as EventListener
  )
  toolbarState.noteCancelButton!.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    fns.closeNotePanel()
  })

  // 右对齐双按钮：左取消 · 右主操作（保存）
  noteActions.append(toolbarState.noteCancelButton!, toolbarState.noteSaveButton!)
  toolbarState.notePanel.append(toolbarState.noteInput!, noteActions)

  toolbarState.savedFeedbackPanel = document.createElement('div')
  toolbarState.savedFeedbackPanel.className = 'saved-feedback'
  // AUD-13：已保存面板悬停/聚焦停表，离开按 remainingMs 续计
  toolbarState.savedFeedbackPanel.addEventListener(
    'pointerenter',
    fns.pauseHideTimer as EventListener
  )
  toolbarState.savedFeedbackPanel.addEventListener(
    'pointerleave',
    fns.resumeHideTimer as EventListener
  )
  toolbarState.savedFeedbackPanel.addEventListener('focusin', fns.pauseHideTimer as EventListener)
  toolbarState.savedFeedbackPanel.addEventListener('focusout', event => {
    const next = event.relatedTarget
    if (next instanceof Node && toolbarState.savedFeedbackPanel?.contains(next)) {
      return
    }
    fns.resumeHideTimer()
  })
  const savedRegionThumbSlot = document.createElement('div')
  savedRegionThumbSlot.className = 'saved-region-thumb-slot'
  toolbarState.savedRegionThumbEl = document.createElement('img')
  toolbarState.savedRegionThumbEl!.className = 'saved-region-thumb is-hidden'
  toolbarState.savedRegionThumbEl!.alt = ''
  toolbarState.savedRegionThumbEl!.width = 320
  toolbarState.savedRegionThumbEl!.height = 180
  toolbarState.savedRegionThumbEl!.decoding = 'async'
  savedRegionThumbSlot.append(toolbarState.savedRegionThumbEl!)
  const undoLabelInit = fns.safeT('region_capture_undo') ?? 'Undo'
  toolbarState.savedUndoButton = fns.createToolbarIconButton(
    'undo',
    undoLabelInit,
    'saved-undo-button is-hidden'
  )
  const savedUndoLabelEl = document.createElement('span')
  savedUndoLabelEl.className = 'saved-undo-label'
  savedUndoLabelEl.textContent = undoLabelInit
  toolbarState.savedUndoButton!.appendChild(savedUndoLabelEl)
  toolbarState.savedUndoButton!.addEventListener(
    'mousedown',
    fns.preserveSelectionOnMouseDown as EventListener
  )
  toolbarState.savedUndoButton!.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    void fns.handleRegionCaptureUndo()
  })
  toolbarState.savedEchoEl = document.createElement('div')
  // DEF-26：无回响挂 is-slot-empty → display:none 零占高；有回响再去掉
  toolbarState.savedEchoEl.className = 'saved-echo is-slot-empty'
  toolbarState.savedEchoLeadEl = document.createElement('div')
  toolbarState.savedEchoLeadEl.className = 'saved-echo-lead'
  toolbarState.savedEchoTypeIconEl = fns.createToolbarMemoryTypeIconSpan(
    'highlighter',
    fns.safeT('type_label_excerpt') ?? 'Highlight'
  )
  toolbarState.savedEchoTextEl = document.createElement('p')
  toolbarState.savedEchoTextEl.className = 'saved-echo-text'
  const echoOpenAria =
    fns.safeT('selection_toolbar_capture_echo_open_aria') ?? 'Open the related saved item'
  toolbarState.savedEchoOpenButton = fns.createToolbarIconButton(
    'open_in_new',
    echoOpenAria,
    'saved-echo-open saved-echo-open--icon'
  )
  toolbarState.savedEchoOpenButton!.addEventListener(
    'mousedown',
    fns.preserveSelectionOnMouseDown as EventListener
  )
  toolbarState.savedEchoOpenButton!.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    void fns.handleCaptureEchoOpenClick()
  })
  toolbarState.savedEchoLeadEl.append(
    toolbarState.savedEchoTypeIconEl!,
    toolbarState.savedEchoTextEl
  )
  toolbarState.savedEchoEl.append(toolbarState.savedEchoLeadEl, toolbarState.savedEchoOpenButton!)
  toolbarState.savedEchoEl.addEventListener(
    'pointerenter',
    fns.pauseEchoCollapseTimer as EventListener
  )
  toolbarState.savedEchoEl.addEventListener(
    'pointerleave',
    fns.resumeEchoCollapseTimer as EventListener
  )
  toolbarState.savedEchoEl.addEventListener('focusin', fns.pauseEchoCollapseTimer as EventListener)
  toolbarState.savedEchoEl.addEventListener('focusout', event => {
    const next = event.relatedTarget
    if (next instanceof Node && toolbarState.savedEchoEl?.contains(next)) {
      return
    }
    fns.resumeEchoCollapseTimer()
  })
  toolbarState.savedFeedbackPanel.append(
    savedRegionThumbSlot,
    toolbarState.savedUndoButton!,
    toolbarState.savedEchoEl
  )

  // 框选确认编辑区：工具条下方（缩略图 + 正文 + 可见取消）
  toolbarState.regionConfirmPanel = document.createElement('div')
  toolbarState.regionConfirmPanel.className = 'region-confirm'
  toolbarState.regionConfirmPanel.setAttribute(
    'aria-label',
    fns.safeT('region_capture_confirm_aria') ?? 'Confirm what to save'
  )
  const regionConfirmThumbSlot = document.createElement('div')
  regionConfirmThumbSlot.className = 'region-confirm-thumb-slot'
  toolbarState.regionConfirmThumbEl = document.createElement('img')
  toolbarState.regionConfirmThumbEl!.className = 'region-confirm-thumb is-hidden'
  toolbarState.regionConfirmThumbEl!.alt = ''
  toolbarState.regionConfirmThumbEl!.width = 320
  toolbarState.regionConfirmThumbEl!.height = 180
  toolbarState.regionConfirmThumbEl!.decoding = 'async'
  regionConfirmThumbSlot.append(toolbarState.regionConfirmThumbEl!)
  toolbarState.regionConfirmInput = document.createElement('textarea')
  toolbarState.regionConfirmInput!.className = 'region-confirm-input'
  toolbarState.regionConfirmInput!.rows = 4
  toolbarState.regionConfirmInput!.setAttribute(
    'aria-label',
    fns.safeT('region_capture_confirm_input_aria') ?? 'Text to save'
  )
  toolbarState.regionConfirmInput!.addEventListener('mousedown', event => {
    event.stopPropagation()
  })
  toolbarState.regionConfirmInput!.addEventListener('input', () => {
    fns.syncRegionConfirmSaveEnabled()
  })
  toolbarState.regionConfirmInput!.addEventListener('keydown', event => {
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      fns.resolveRegionConfirm(null)
      fns.hideToolbar()
      return
    }
    // Cmd/Ctrl+Enter 保存（等同点工具条 save）；普通 Enter 换行；IME 合成中不触发
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.isComposing) {
      event.preventDefault()
      void fns.handleSaveClick()
    }
  })
  toolbarState.regionConfirmEmptyEl = document.createElement('p')
  toolbarState.regionConfirmEmptyEl.className = 'region-confirm-empty is-hidden'
  toolbarState.regionConfirmEmptyEl.textContent =
    fns.safeT('region_capture_confirm_empty') ?? 'No text to save'
  const regionConfirmActions = document.createElement('div')
  regionConfirmActions.className = 'region-confirm-actions'
  toolbarState.regionConfirmCancelButton = fns.createToolbarIconButton(
    'close',
    fns.safeT('common_cancel') ?? 'Cancel',
    'note-action-button note-action-button--icon'
  )
  toolbarState.regionConfirmCancelButton!.addEventListener(
    'mousedown',
    fns.preserveSelectionOnMouseDown as EventListener
  )
  toolbarState.regionConfirmCancelButton!.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    fns.resolveRegionConfirm(null)
    fns.hideToolbar()
  })
  regionConfirmActions.append(toolbarState.regionConfirmCancelButton!)
  toolbarState.regionConfirmPanel.append(
    regionConfirmThumbSlot,
    toolbarState.regionConfirmInput!,
    toolbarState.regionConfirmEmptyEl,
    regionConfirmActions
  )

  toolbarState.shellElement = document.createElement('div')
  toolbarState.shellElement.className = 'shell'
  toolbarState.shellElement.append(
    toolbarState.actionsRow,
    toolbarState.notePanel,
    toolbarState.regionConfirmPanel,
    toolbarState.savedFeedbackPanel
  )
  toolbarState.shadowRoot!.append(toolbarState.shellElement)
  document.documentElement.appendChild(toolbarState.hostElement)
  openContentPopoverHost(toolbarState.hostElement)
  toolbarState.uiMode = 'actions'
  toolbarState.buttonState = 'idle'
}

/**
 * 按配置序重排可见动作（含 find）；隐藏项不占位，分隔线随可见集；GS 仍可藏 find。
 * GS 页不展示 find（规则不变）。保存中/已保存/错误态不重排，避免打穿状态条。
 */
fns.syncConfigurableToolbarLayout = function syncConfigurableToolbarLayout(): void {
  if (
    !toolbarState.actionsRow ||
    !toolbarState.saveButton ||
    !toolbarState.findButton ||
    !toolbarState.noteButton ||
    !toolbarState.statusButton!
  ) {
    return
  }
  // 状态条展示中：动作已由 fns.showStatus 隐藏，勿重排
  if (toolbarState.buttonState !== 'idle') {
    return
  }

  const findVisible = !isGettingStartedPageUrl(window.location.href)
  const slots = buildSelectionToolbarRenderSlots({
    actions: toolbarState.toolbarActions,
    findVisible
  })

  const buttonById = {
    save: toolbarState.saveButton!,
    find: toolbarState.findButton!,
    note: toolbarState.noteButton
  } as const

  // 先全部藏起，再按槽位显式挂上可见项（隐藏不占位）
  toolbarState.saveButton!.classList.add('is-hidden')
  toolbarState.findButton!.classList.add('is-hidden')
  toolbarState.noteButton!.classList.add('is-hidden')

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
  toolbarState.statusButton!.classList.add('is-hidden')
  nodes.push(toolbarState.statusButton!)
  toolbarState.actionsRow.replaceChildren(...nodes)
  toolbarState.actionsRow.setAttribute(
    'aria-label',
    joinToolbarAriaLabels(visibleLabels, getContentScriptUILanguage())
  )
}

fns.setBusy = function setBusy(busy: boolean): void {
  if (toolbarState.saveButton!) {
    toolbarState.saveButton!.disabled = busy
  }
  if (toolbarState.findButton!) {
    toolbarState.findButton!.disabled = busy
  }
  if (toolbarState.noteButton!) {
    toolbarState.noteButton!.disabled = busy
  }
  if (toolbarState.noteInput!) {
    toolbarState.noteInput!.disabled = busy
  }
  // 解除 busy 后若仍在确认同线态，按编辑框空态重新同步 save/find
  if (!busy && toolbarState.uiMode === 'region_confirm') {
    fns.syncRegionConfirmSaveEnabled()
  }
}

fns.showStatus = function showStatus(state: 'saving' | 'saved' | 'error', label: string): void {
  toolbarState.buttonState = state
  if (
    !toolbarState.statusButton ||
    !toolbarState.actionsRow ||
    !toolbarState.saveButton ||
    !toolbarState.noteButton!
  ) {
    return
  }

  fns.setBusy(state === 'saving')
  toolbarState.saveButton!.classList.add('is-hidden')
  if (toolbarState.findButton!) {
    toolbarState.findButton!.classList.add('is-hidden')
  }
  toolbarState.noteButton!.classList.add('is-hidden')
  for (const divider of toolbarState.actionsRow.querySelectorAll('.divider')) {
    if (divider instanceof HTMLElement) {
      divider.classList.add('is-hidden')
    }
  }

  toolbarState.statusButton!.classList.remove(
    'is-hidden',
    'status-button--saved',
    'status-button--error'
  )
  if (state === 'saved') {
    toolbarState.statusButton!.classList.add('status-button--saved')
  }
  if (state === 'error') {
    toolbarState.statusButton!.classList.add('status-button--error')
    fns.hideSavedFeedback()
  }
  toolbarState.statusButton!.textContent = label
  // saved/error 仅作状态展示，勿用 disabled 置灰（易误解为不可保存）
  toolbarState.statusButton!.disabled = state === 'saving'
  toolbarState.statusButton!.setAttribute(
    'aria-disabled',
    state === 'saved' || state === 'error' ? 'true' : 'false'
  )
}

/**
 * 打开存后卡片容器：仅框选缩略图/撤销时调用。
 * 普通划词 / duplicate / 附注保存不走此函数（只出状态条）。
 */
