/**
 * 网页内 content script 专用 i18n（无 Zod / 无 session 目录缓存）。
 * 文案走 chrome.i18n.getMessage（跟浏览器扩展 UI 语言）；与 t.ts 在 CS 上下文
 * catalog=null 时的回退路径语义一致。
 */

import type { UiLocaleId } from '@/core/i18n/ui-locale'
import { toBcp47LangTag } from '@/core/i18n/ui-locale'
import type { MessageKey } from '@/infrastructure/i18n/message-keys'
import { logger } from '@/infrastructure/logging/logger'

/** 当前生效 locale（仅影响 getUILanguage；文案仍由 chrome.i18n 解析）。 */
let effectiveLocale: UiLocaleId = detectSystemLocaleSafe()

function detectSystemLocaleSafe(): UiLocaleId {
  try {
    const lang = chrome.i18n.getUILanguage().toLowerCase().replace(/_/g, '-')
    return lang === 'zh' || lang.startsWith('zh-') ? 'zh_CN' : 'en'
  } catch {
    return 'en'
  }
}

/** 钉死 content script 生效 locale（来自设置偏好解析结果）。 */
export function setContentScriptUiLocale(locale: UiLocaleId): void {
  effectiveLocale = locale
}

/** BCP47 语言标签（回响相对时间等）。 */
export function getContentScriptUILanguage(): string {
  return toBcp47LangTag(effectiveLocale)
}

/** chrome.i18n 文案；缺 key 时返回 key 本身。 */
export function contentScriptT(key: MessageKey, substitutions?: string | string[]): string {
  try {
    const message = chrome.i18n.getMessage(
      key,
      substitutions === undefined
        ? undefined
        : Array.isArray(substitutions)
          ? substitutions
          : [substitutions]
    )
    if (message) {
      return message
    }
  } catch {
    // 扩展上下文失效等
  }
  return key
}

const MEMORY_ERROR_KEYS: Record<string, MessageKey> = {
  MEMORY_NOT_FOUND: 'error_memory_not_found',
  MEMORY_OPERATION_FAILED: 'error_memory_operation_failed',
  CAPTURE_UNSAVABLE_PAGE: 'error_capture_unsavable_page',
  CAPTURE_EMPTY_SELECTION: 'error_capture_empty_selection',
  BOOKMARK_INGEST_DISABLED: 'error_bookmark_ingest_disabled',
  EMBEDDING_BACKFILL_AUTH_REQUIRED: 'settings_ai_quota_sign_in',
  DETAIL_EXPORT_INVALID_COUNT: 'error_detail_export_invalid_count',
  DETAIL_EXPORT_ITEM_NOT_FOUND: 'error_detail_export_item_not_found',
  DETAIL_EXPORT_OPERATION_FAILED: 'error_detail_export_operation_failed',
  PAGE_PREVIEW_NOT_FOUND: 'error_page_preview_not_found'
}

export function isContentScriptMemoryErrorCode(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(MEMORY_ERROR_KEYS, code)
}

export function contentScriptMemoryError(errorCode: string): string {
  const key = MEMORY_ERROR_KEYS[errorCode]
  return key ? contentScriptT(key) : contentScriptT('error_memory_operation_failed')
}

/** 冷启动：关键 key 未解析时打 warn（不拖 extension-i18n-boot → t.ts）。 */
export function warnIfSelectionToolbarMessagesMissing(keys: readonly MessageKey[]): void {
  const missing = keys.filter(key => contentScriptT(key) === key)
  if (missing.length === 0) {
    return
  }
  logger.warn('i18n', '关键 content script 文案未解析（将露出 message key）', {
    bundle: 'selection_toolbar',
    missingKeys: missing,
    hint: '运行 extension build/build:watch 同步 dist/_locales，并在 chrome://extensions 刷新 Yiveno'
  })
}
