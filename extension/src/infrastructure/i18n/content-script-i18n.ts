/**
 * 网页内 content script 专用 i18n（无 Zod / 无 session 目录缓存）。
 * 文案走 chrome.i18n.getMessage（跟浏览器扩展 UI 语言）；与 t.ts 在 CS 上下文
 * catalog=null 时的回退路径语义一致。
 * 扩展上下文失效时向上抛，由调用方 teardown；缺 key 返回 key 本身。
 */

import type { UiLocaleId } from '@/core/i18n/ui-locale'
import { toBcp47LangTag } from '@/core/i18n/ui-locale'
import type { MemoryErrorCode } from '@/core/messaging/memory-messages'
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

function isExtensionContextInvalidError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /extension context invalidated/i.test(message)
}

/** chrome.i18n 文案；缺 key 时返回 key 本身；上下文失效向上抛。 */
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
  } catch (error) {
    if (isExtensionContextInvalidError(error)) {
      throw error
    }
  }
  return key
}

/** 与 MemoryErrorCode 对齐；用 import type 约束，避免值级拖入 Zod。 */
const MEMORY_ERROR_KEYS = {
  MEMORY_NOT_FOUND: 'error_memory_not_found',
  MEMORY_OPERATION_FAILED: 'error_memory_operation_failed',
  MEMORY_NOTE_TOO_LONG: 'error_memory_note_too_long',
  CAPTURE_UNSAVABLE_PAGE: 'error_capture_unsavable_page',
  CAPTURE_EMPTY_SELECTION: 'error_capture_empty_selection',
  BOOKMARK_SYNC_DISABLED: 'error_bookmark_sync_disabled',
  DETAIL_EXPORT_INVALID_COUNT: 'error_detail_export_invalid_count',
  DETAIL_EXPORT_ITEM_NOT_FOUND: 'error_detail_export_item_not_found',
  DETAIL_EXPORT_OPERATION_FAILED: 'error_detail_export_operation_failed',
  PAGE_PREVIEW_NOT_FOUND: 'error_page_preview_not_found',
  EXCERPT_MEDIA_REF_NOT_FOUND: 'error_excerpt_media_ref_not_found',
  EXCERPT_MEDIA_REF_NOT_RETRYABLE: 'error_excerpt_media_ref_not_retryable',
  EXCERPT_MEDIA_REPAIR_BUSY: 'error_excerpt_media_repair_busy'
} as const satisfies Record<MemoryErrorCode, MessageKey>

export function isContentScriptMemoryErrorCode(code: string): code is MemoryErrorCode {
  return Object.prototype.hasOwnProperty.call(MEMORY_ERROR_KEYS, code)
}

export function contentScriptMemoryError(errorCode: string): string {
  if (!isContentScriptMemoryErrorCode(errorCode)) {
    return contentScriptT('error_memory_operation_failed')
  }
  return contentScriptT(MEMORY_ERROR_KEYS[errorCode])
}

/**
 * 冷启动「键是否存在」探测用空占位（最多 $1…$9）。
 * chrome.i18n：带 placeholders 的 key 若不传 substitutions 会返回 ""，
 * 与真缺 key 同形，会让 `contentScriptT(key) === key` 误判。
 */
const MESSAGE_PRESENCE_PROBE_SUBSTITUTIONS: readonly string[] = Object.freeze([
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  ''
])

/** 冷启动：关键 key 未解析时打 warn（不拖 extension-i18n-boot → t.ts）。 */
export function warnIfSelectionToolbarMessagesMissing(keys: readonly MessageKey[]): void {
  let missing: MessageKey[] = []
  try {
    missing = keys.filter(
      key => contentScriptT(key, [...MESSAGE_PRESENCE_PROBE_SUBSTITUTIONS]) === key
    )
  } catch {
    // 上下文已失效：跳过 warn
    return
  }
  if (missing.length === 0) {
    return
  }
  logger.warn('i18n', '关键 content script 文案未解析（将露出 message key）', {
    bundle: 'selection_toolbar',
    missingKeys: missing,
    hint: '运行 extension build/build:watch 同步 dist/_locales，并在 chrome://extensions 刷新 Yiveno'
  })
}
