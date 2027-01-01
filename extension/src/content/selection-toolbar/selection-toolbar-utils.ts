/** 划词浮层通用守卫与选区快照。 */
import type { HighlightAnchor } from '@/core/capture/highlight-anchor'
import { remainingEchoCollapseMs } from '@/core/recall/capture-echo-ui'
import { extractRichSelectionFromSelection } from '@/core/capture/extract-rich-selection'
import { extractSelectionContextOnPage } from '@/infrastructure/browser/selection-context-page'
import {
  setHighlightSaveRitualInterfaceAnimationPreferenceIfMounted,
  setHighlightSaveRitualThemeIfMounted
} from '@/content/selection-toolbar/highlight-save-ritual'
import { resolveSelectionAnchorRect } from '@/content/selection-toolbar/selection-toolbar-logic'
import {
  readAccentPreference,
  readCaptureEchoEnabled,
  readColorModePreference,
  readInterfaceAnimationPreference,
  readSelectionToolbarActions,
  readSelectionToolbarEnabled,
  resolveSelectionToolbarColorScheme,
  resolveSelectionToolbarLocale,
  USER_SETTINGS_STORAGE_KEY
} from '@/content/selection-toolbar/selection-toolbar-settings-lite'
import { applyAccentPreferenceToElement } from '@/ui/color-mode/apply-accent-preference'
import { applyColorSchemeToElement } from '@/ui/color-mode/apply-color-scheme'
import { setContentScriptUiLocale } from '@/infrastructure/i18n/content-script-i18n'
import type { MessageKey } from '@/infrastructure/i18n/message-keys'
import { getAppIconNodes, getAppIconViewBox, type AppIconName } from '@/ui/icons/icon-paths'

import {
  toolbarState,
  type PendingSelectionCapture
} from '@/content/selection-toolbar/selection-toolbar-state'
import { fns } from '@/content/selection-toolbar/selection-toolbar-fns'

/**
 * 扩展重载后 `chrome.runtime.id` 会变为 undefined；
 * 继续调用 i18n / storage / sendMessage 会抛 Extension context invalidated。
 */
fns.isExtensionContextValid = function isExtensionContextValid(): boolean {
  try {
    return Boolean(chrome.runtime?.id)
  } catch {
    return false
  }
}

fns.isContextInvalidatedError = function isContextInvalidatedError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false
  }
  return error.message.includes('Extension context invalidated')
}

/** 上下文已失效时静默拆卸，避免控制台刷屏。 */
fns.ensureLiveContext = function ensureLiveContext(): boolean {
  if (toolbarState.tornDown) {
    return false
  }
  if (fns.isExtensionContextValid()) {
    return true
  }
  fns.teardown()
  return false
}

/** 可注入的文案函数（Getting Started 用完整 fns.t；网页 IIFE 默认 contentScriptT）。 */
fns.t = function t(key: MessageKey, substitutions?: string | string[]): string {
  return toolbarState.translateFn(key, substitutions)
}

/**
 * 安全读文案：缺 key 返回 null（不卡 saving）；上下文失效向上抛由 fns.runGuarded 处理。
 */
fns.safeT = function safeT(key: MessageKey, substitutions?: string | string[]): string | null {
  if (!fns.ensureLiveContext()) {
    return null
  }
  const text = fns.t(key, substitutions)
  return text === key ? null : text
}

/** 事件 / 定时器入口：吞掉上下文失效，其余错误仍抛出。 */
fns.runGuarded = function runGuarded(action: () => void): void {
  if (toolbarState.tornDown) {
    return
  }
  try {
    if (!fns.ensureLiveContext()) {
      return
    }
    action()
  } catch (error) {
    if (fns.isContextInvalidatedError(error) || !fns.isExtensionContextValid()) {
      fns.teardown()
      return
    }
    throw error
  }
}

fns.clearShowTimer = function clearShowTimer(): void {
  if (toolbarState.showTimer !== null) {
    clearTimeout(toolbarState.showTimer)
    toolbarState.showTimer = null
  }
}

fns.clearHideTimer = function clearHideTimer(): void {
  if (toolbarState.hideTimer !== null) {
    clearTimeout(toolbarState.hideTimer)
    toolbarState.hideTimer = null
  }
  toolbarState.hideDeadlineMs = null
}

/** 悬停 / 聚焦已保存面板：暂停自动收起倒计时（remainingMs 口径）。 */
fns.pauseHideTimer = function pauseHideTimer(): void {
  if (!toolbarState.hideTimer && toolbarState.hidePauseDepth === 0) {
    return
  }
  toolbarState.hidePauseDepth += 1
  if (toolbarState.hidePauseDepth > 1) {
    return
  }
  toolbarState.hideRemainingMs = remainingEchoCollapseMs({
    nowMs: Date.now(),
    deadlineMs: toolbarState.hideDeadlineMs,
    fullMs: toolbarState.hideRemainingMs
  })
  if (toolbarState.hideTimer !== null) {
    clearTimeout(toolbarState.hideTimer)
    toolbarState.hideTimer = null
  }
  toolbarState.hideDeadlineMs = null
}

/** 移出 / 失焦：按剩余毫秒续计收起。 */
fns.resumeHideTimer = function resumeHideTimer(): void {
  if (toolbarState.hidePauseDepth <= 0) {
    return
  }
  toolbarState.hidePauseDepth -= 1
  if (toolbarState.hidePauseDepth > 0) {
    return
  }
  if (toolbarState.hideRemainingMs <= 0) {
    return
  }
  fns.scheduleHideToolbar(toolbarState.hideRemainingMs)
}

fns.getSelectionRect = function getSelectionRect(): DOMRect | null {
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

fns.getSelectedText = function getSelectedText(): string {
  return window.getSelection()?.toString().trim() ?? ''
}

/**
 * 划词保存用选区：优先富文本（含图 Markdown）；失败再回退纯文本上下文。
 * 禁止只用 toString——相交 img 时会静默丢图。
 */
fns.extractCaptureSelection = function extractCaptureSelection(): {
  selectedText: string
  contextBefore?: string
  contextAfter?: string
  anchor?: HighlightAnchor
} | null {
  const rich = extractRichSelectionFromSelection(window.getSelection(), window.location.href)
  if (rich) {
    return rich
  }
  return extractSelectionContextOnPage()
}

/** 在选区仍有效时写入快照；已有快照且当前选区为空则保留旧快照。 */
fns.capturePendingSelection = function capturePendingSelection(): void {
  const context = fns.extractCaptureSelection()
  const selectedText = context?.selectedText ?? fns.getSelectedText()
  if (!selectedText) {
    return
  }

  const rect = fns.getSelectionRect()
  const anchorRect = rect
    ? { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
    : (toolbarState.pendingCapture?.anchorRect ?? { top: 80, left: 80, width: 40, height: 20 })

  toolbarState.pendingCapture = {
    selectedText,
    anchorRect,
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    ...(context?.contextBefore ? { contextBefore: context.contextBefore } : {}),
    ...(context?.contextAfter ? { contextAfter: context.contextAfter } : {}),
    ...(context?.anchor ? { anchor: context.anchor } : {})
  }
}

fns.clearPendingCapture = function clearPendingCapture(): void {
  toolbarState.pendingCapture = null
}

/** 优先用快照；页内选区仍在时再刷新一次。 */
fns.resolveCaptureForSave = function resolveCaptureForSave(): PendingSelectionCapture | null {
  fns.capturePendingSelection()
  return toolbarState.pendingCapture
}

/** 把缓存的颜色模式与 Accent 写到划词 host（已挂载时）。 */
fns.applyCachedAppearanceToToolbarHost = function applyCachedAppearanceToToolbarHost(): void {
  const scheme = resolveSelectionToolbarColorScheme({
    colorModePreference: toolbarState.colorModePreference
  })
  if (toolbarState.hostElement) {
    applyColorSchemeToElement(toolbarState.hostElement, scheme)
    applyAccentPreferenceToElement(toolbarState.hostElement, toolbarState.accentPreference)
  }
  // 入账仪式层跟随同一外观偏好（已挂载才同步，不提前注入）
  setHighlightSaveRitualThemeIfMounted(scheme === 'dark' ? 'dark' : 'light')
}

fns.refreshToolbarEnabledFromStorage =
  async function refreshToolbarEnabledFromStorage(): Promise<void> {
    if (!fns.ensureLiveContext()) {
      return
    }
    try {
      const result = await chrome.storage.local.get(USER_SETTINGS_STORAGE_KEY)
      if (!fns.ensureLiveContext()) {
        return
      }
      const raw = result[USER_SETTINGS_STORAGE_KEY]
      toolbarState.toolbarEnabled = readSelectionToolbarEnabled(raw)
      toolbarState.toolbarActions = readSelectionToolbarActions(raw)
      toolbarState.captureEchoEnabled = readCaptureEchoEnabled(raw)
      toolbarState.colorModePreference = readColorModePreference(raw)
      toolbarState.accentPreference = readAccentPreference(raw)
      toolbarState.interfaceAnimationPreference = readInterfaceAnimationPreference(raw)
      setHighlightSaveRitualInterfaceAnimationPreferenceIfMounted(
        toolbarState.interfaceAnimationPreference
      )
      fns.applyCachedAppearanceToToolbarHost()
      try {
        setContentScriptUiLocale(resolveSelectionToolbarLocale(raw, chrome.i18n.getUILanguage()))
      } catch {
        // locale 解析失败不挡浮层开关
      }
      // 动作表可能变了：已挂载则按配置重排（状态条态不打穿）
      fns.syncConfigurableToolbarLayout()
    } catch (error) {
      if (fns.isContextInvalidatedError(error) || !fns.isExtensionContextValid()) {
        fns.teardown()
        return
      }
      throw error
    }
  }

fns.preserveSelectionOnMouseDown = function preserveSelectionOnMouseDown(event: MouseEvent): void {
  event.preventDefault()
  event.stopPropagation()
}

/** 纯 icon 钮：可见 SVG + title/aria-label；几何靠 class，禁写可见文案。 */
fns.createToolbarIconButton = function createToolbarIconButton(
  icon: AppIconName,
  label: string,
  className: string
): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = className
  fns.setToolbarIconButtonLabel(button, label)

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

const TOOLBAR_MEMORY_TYPE_ICON_PX = 16

/** 保存回响行类型示意（16px · 资产身份色）；可达名走 label，叙述文案仍在正文行。 */
fns.createToolbarMemoryTypeIconSpan = function createToolbarMemoryTypeIconSpan(
  icon: AppIconName,
  label: string
): HTMLSpanElement {
  const span = document.createElement('span')
  span.className = 'saved-echo-type-icon'
  span.dataset.assetKind = icon === 'bookmark' ? 'bookmark' : 'highlight'
  span.setAttribute('role', 'img')
  span.title = label
  span.setAttribute('aria-label', label)
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', getAppIconViewBox(icon))
  svg.setAttribute('width', String(TOOLBAR_MEMORY_TYPE_ICON_PX))
  svg.setAttribute('height', String(TOOLBAR_MEMORY_TYPE_ICON_PX))
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')
  for (const [tag, attrs] of getAppIconNodes(icon)) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [key, value] of Object.entries(attrs)) {
      el.setAttribute(key, value)
    }
    svg.appendChild(el)
  }
  span.appendChild(svg)
  return span
}

fns.applyToolbarMemoryTypeIcon = function applyToolbarMemoryTypeIcon(
  span: HTMLSpanElement,
  icon: AppIconName,
  label: string
): void {
  span.title = label
  span.setAttribute('aria-label', label)
  span.dataset.assetKind = icon === 'bookmark' ? 'bookmark' : 'highlight'
  const next = fns.createToolbarMemoryTypeIconSpan(icon, label)
  span.replaceChildren(...next.childNodes)
}

/** 更新工具条图标钮无障碍名（带 .saved-undo-label 时同步可见短文案，不冲掉 SVG）。 */
fns.setToolbarIconButtonLabel = function setToolbarIconButtonLabel(
  button: HTMLButtonElement,
  label: string
): void {
  button.title = label
  button.setAttribute('aria-label', label)
  const labelEl = button.querySelector<HTMLElement>('.saved-undo-label')
  if (labelEl) {
    labelEl.textContent = label
  }
}

/** 划词主条动作：可见图标 + title/aria-label；aria 随动作 id 不变。 */
fns.createIconActionButton = function createIconActionButton(
  icon: AppIconName,
  label: string,
  actionId: 'save' | 'note' | 'find'
): HTMLButtonElement {
  const button = fns.createToolbarIconButton(icon, label, 'action-button action-button--icon')
  button.dataset.action = actionId
  return button
}
