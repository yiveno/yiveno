/**
 * 划词浮层首帧设置读取（无 Zod）。
 * 只取浮层开关与 UI locale 偏好；完整 UserSettings 仍走 core/settings（扩展页 / SW）。
 */

import { resolveUiLocale, type UiLocaleId, type UiLocalePreference } from '@/core/i18n/ui-locale'

/** 与 `core/settings/user-settings` 同键；本文件禁止 import 该模块以免拖入 Zod。 */
export const USER_SETTINGS_STORAGE_KEY = 'yiveno.userSettings' as const

/** 与 DEFAULT_USER_SETTINGS.selectionToolbarEnabled 对齐。 */
export const DEFAULT_SELECTION_TOOLBAR_ENABLED = true

/** 从 storage 原始值读划词浮层开关；缺省 / 非法 → 默认开。 */
export function readSelectionToolbarEnabled(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return DEFAULT_SELECTION_TOOLBAR_ENABLED
  }
  const raw = (value as Record<string, unknown>).selectionToolbarEnabled
  return typeof raw === 'boolean' ? raw : DEFAULT_SELECTION_TOOLBAR_ENABLED
}

/** 从 storage 原始值读 UI locale 偏好。 */
export function readUiLocalePreference(value: unknown): UiLocalePreference {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return 'system'
  }
  const raw = (value as Record<string, unknown>).uiLocalePreference
  if (raw === 'en' || raw === 'zh_CN' || raw === 'system') {
    return raw
  }
  return 'system'
}

/** 解析划词页生效 locale（偏好 + 浏览器语言）。 */
export function resolveSelectionToolbarLocale(value: unknown, browserLanguage: string): UiLocaleId {
  return resolveUiLocale(readUiLocalePreference(value), browserLanguage)
}
