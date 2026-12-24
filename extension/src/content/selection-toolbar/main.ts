/**
 * 划词浮层入口：组装域模块 + 兼容 re-export。
 */
import '@/content/selection-toolbar/selection-toolbar-utils'
import '@/content/selection-toolbar/selection-toolbar-render'
import '@/content/selection-toolbar/selection-toolbar-render-panels'
import '@/content/selection-toolbar/selection-toolbar-render-note'
import '@/content/selection-toolbar/selection-toolbar-position'
import '@/content/selection-toolbar/selection-toolbar-actions'
import '@/content/selection-toolbar/selection-toolbar-actions-region'
import '@/content/selection-toolbar/selection-toolbar-events'
import '@/content/selection-toolbar/selection-toolbar-events-lifecycle'
import { toolbarState } from '@/content/selection-toolbar/selection-toolbar-state'
import { fns } from '@/content/selection-toolbar/selection-toolbar-fns'
import { TOOLBAR_HOST_ID } from '@/content/selection-toolbar/selection-toolbar-state'
import {
  DEFAULT_SELECTION_TOOLBAR_ACTIONS_LITE,
  DEFAULT_SELECTION_TOOLBAR_ENABLED
} from '@/content/selection-toolbar/selection-toolbar-settings-lite'
import type { TranslateFn } from '@/core/i18n/translate'
import { warnIfSelectionToolbarMessagesMissing } from '@/infrastructure/i18n/content-script-i18n'
import { SELECTION_TOOLBAR_CRITICAL_MESSAGE_KEYS } from '@/infrastructure/i18n/selection-toolbar-critical-keys'
import { closeContentPopoverHost } from '@/content/selection-toolbar/adopt-shadow-styles'
import type { PageApiGlobal } from '@/content/selection-toolbar/selection-toolbar-events-lifecycle'
import { SELECTION_TOOLBAR_PAGE_API_KEY } from '@/core/messaging/content-messages'

export {
  shouldRegisterContentErrorListeners,
  shouldSkipHostWorldContentError,
  mapContentScriptRejectionErrorCode,
  extractContentChromeExtensionStackTopFrame,
  buildContentErrorProbePayload,
  sendContentErrorProbeSample,
  sendSelectionGestureProbeSample,
  type ContentErrorProbeErrorCode,
  type ContentErrorProbeReasonKind,
  type ContentErrorProbePayload
} from '@/content/selection-toolbar/content-error-probe'

export {
  getSelectionToolbarColorModePreference,
  getSelectionToolbarAccentPreference
} from '@/content/selection-toolbar/selection-toolbar-events'

export function bootSelectionToolbar(options?: { translate?: TranslateFn }): boolean {
  if (toolbarState.tornDown) {
    return false
  }
  if (options?.translate) {
    toolbarState.translateFn = options.translate
  }
  const runtimeId = (() => {
    try {
      return chrome.runtime?.id ?? ''
    } catch {
      return ''
    }
  })()
  if (!runtimeId) {
    return false
  }
  if (!toolbarState.bootRuntimeId) {
    toolbarState.bootRuntimeId = runtimeId
  }
  if (fns.readBootFlag() === runtimeId && fns.isSelectionToolbarBooted()) {
    return true
  }

  fns.writeBootFlag(runtimeId)
  const rebootHost = document.getElementById(TOOLBAR_HOST_ID)
  closeContentPopoverHost(rebootHost)
  rebootHost?.remove()
  fns.installPageApi()
  fns.registerListeners()
  warnIfSelectionToolbarMessagesMissing(SELECTION_TOOLBAR_CRITICAL_MESSAGE_KEYS)
  void fns.refreshToolbarEnabledFromStorage().catch(() => {
    if (!fns.isExtensionContextValid()) {
      fns.teardown()
      return
    }
    toolbarState.toolbarEnabled = DEFAULT_SELECTION_TOOLBAR_ENABLED
    toolbarState.toolbarActions = DEFAULT_SELECTION_TOOLBAR_ACTIONS_LITE.map(action => ({
      ...action
    }))
  })
  return fns.isSelectionToolbarBooted()
}

/** 划词页内 API 是否已挂上（扩展页自检用）。 */
export function isSelectionToolbarBooted(): boolean {
  try {
    return Boolean((globalThis as PageApiGlobal)[SELECTION_TOOLBAR_PAGE_API_KEY])
  } catch {
    return false
  }
}

if (fns.shouldBootThisInstance()) {
  fns.bootSelectionToolbar()
}

fns.bootSelectionToolbar = bootSelectionToolbar
fns.isSelectionToolbarBooted = isSelectionToolbarBooted
