import { optionalProp } from '@/core/common/optional-props'
import { sanitizeHighlightAnchor, type HighlightAnchor } from '@/core/capture/highlight-anchor'
import { SELECTION_TOOLBAR_PAGE_API_KEY } from '@/core/messaging/content-messages'
import { extractSelectionContextOnPage } from '@/infrastructure/browser/selection-context-page'
import { ensureSelectionToolbarContentScript } from '@/infrastructure/browser/selection-toolbar-command'
import { logger } from '@/infrastructure/logging/logger'

export interface TabSelectionContext {
  selectedText: string
  contextBefore?: string
  contextAfter?: string
  anchor?: HighlightAnchor
}

/**
 * 经划词页 API 读取富选区（含图 Markdown + 原位锚点）。
 * 必须自包含（供 executeScript 序列化）。
 */
function readSelectionContextViaPageApi(apiKey: string): TabSelectionContext | null {
  const holder = globalThis as Record<string, unknown>
  const api = holder[apiKey] as
    | {
        getSelectionContext?: () => {
          selectedText?: string
          contextBefore?: string
          contextAfter?: string
          anchor?: HighlightAnchor
        } | null
      }
    | undefined
  if (!api || typeof api.getSelectionContext !== 'function') {
    return null
  }
  const result = api.getSelectionContext()
  if (!result || typeof result !== 'object') {
    return null
  }
  const selectedText = String(result.selectedText ?? '').trim()
  if (!selectedText) {
    return null
  }
  return {
    selectedText,
    ...(result.contextBefore ? { contextBefore: String(result.contextBefore) } : {}),
    ...(result.contextAfter ? { contextAfter: String(result.contextAfter) } : {}),
    ...(result.anchor && typeof result.anchor === 'object' ? { anchor: result.anchor } : {})
  }
}

/**
 * 从标签页读取选区上下文；失败时返回 null（由调用方回退到 selectionText）。
 * 优先注入划词脚本 → 页内富选区 API（含图 + 锚点）；再回退自包含纯文本 extract。
 * 仅 Background 在 activeTab 上下文调用。
 */
export async function readSelectionContextFromTab(
  tabId: number
): Promise<TabSelectionContext | null> {
  try {
    await ensureSelectionToolbarContentScript(tabId)
    const richResults = await chrome.scripting.executeScript({
      target: { tabId },
      func: readSelectionContextViaPageApi,
      args: [SELECTION_TOOLBAR_PAGE_API_KEY]
    })
    const rich = richResults[0]?.result
    if (rich && typeof rich === 'object' && typeof rich.selectedText === 'string') {
      const selectedText = rich.selectedText.trim()
      if (selectedText) {
        return {
          selectedText,
          ...optionalProp('contextBefore', rich.contextBefore),
          ...optionalProp('contextAfter', rich.contextAfter),
          ...optionalProp('anchor', sanitizeHighlightAnchor(rich.anchor))
        }
      }
    }
  } catch (error) {
    logger.warn('Capture', '页内富选区读取失败，回退纯文本 extract', {
      tabId,
      error: error instanceof Error ? error.message : String(error)
    })
  }

  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: extractSelectionContextOnPage
  })

  const result = results[0]?.result
  if (!result || typeof result !== 'object' || !('selectedText' in result)) {
    return null
  }

  const selectedText = String(result.selectedText).trim()
  if (!selectedText) {
    return null
  }

  const contextBefore =
    'contextBefore' in result && result.contextBefore ? String(result.contextBefore) : undefined
  const contextAfter =
    'contextAfter' in result && result.contextAfter ? String(result.contextAfter) : undefined
  const anchor = 'anchor' in result ? sanitizeHighlightAnchor(result.anchor) : undefined

  return {
    selectedText,
    ...optionalProp('contextBefore', contextBefore),
    ...optionalProp('contextAfter', contextAfter),
    ...optionalProp('anchor', anchor)
  }
}
