/**
 * 划词浮层首帧设置读取（无 Zod）。
 * 只取浮层开关、动作表、UI locale、颜色模式；完整 UserSettings 仍走 core/settings（扩展页 / SW）。
 */

import { resolveUiLocale, type UiLocaleId, type UiLocalePreference } from '@/core/i18n/ui-locale'
import { parseAccentPreference, type AccentPreference } from '@/core/settings/accent-preference'
import {
  parseColorModePreference,
  resolveEffectiveColorScheme,
  type ColorModePreference,
  type EffectiveColorScheme
} from '@/core/settings/color-mode'
import {
  DEFAULT_SELECTION_TOOLBAR_ACTIONS,
  sanitizeSelectionToolbarActions,
  type SelectionToolbarActionConfig
} from '@/core/settings/selection-toolbar-actions'

/** 与 `core/settings/user-settings` 同键；本文件禁止 import 该模块以免拖入 Zod。 */
export const USER_SETTINGS_STORAGE_KEY = 'yiveno.userSettings' as const

/** 与 DEFAULT_USER_SETTINGS.selectionToolbarEnabled 对齐。 */
export const DEFAULT_SELECTION_TOOLBAR_ENABLED = true

/** 与 DEFAULT_USER_SETTINGS.captureEchoEnabled 对齐。 */
export const DEFAULT_CAPTURE_ECHO_ENABLED = true

/** 与 DEFAULT_USER_SETTINGS.selectionToolbarActions 对齐（可配置 save/note）。 */
export const DEFAULT_SELECTION_TOOLBAR_ACTIONS_LITE: readonly SelectionToolbarActionConfig[] =
  DEFAULT_SELECTION_TOOLBAR_ACTIONS

/** 从 storage 原始值读划词浮层开关；缺省 / 非法 → 默认开。 */
export function readSelectionToolbarEnabled(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return DEFAULT_SELECTION_TOOLBAR_ENABLED
  }
  const raw = (value as Record<string, unknown>).selectionToolbarEnabled
  return typeof raw === 'boolean' ? raw : DEFAULT_SELECTION_TOOLBAR_ENABLED
}

/**
 * 从 storage 原始值读划选可配置动作表（无 Zod，规则同 core sanitize）。
 * 未知 id 丢弃、重复去重、缺项补默认；全关回落默认。
 */
export function readSelectionToolbarActions(value: unknown): SelectionToolbarActionConfig[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return DEFAULT_SELECTION_TOOLBAR_ACTIONS_LITE.map(action => ({ ...action }))
  }
  const raw = (value as Record<string, unknown>).selectionToolbarActions
  return sanitizeSelectionToolbarActions(raw).actions
}

/** 从 storage 原始值读保存时回响开关；缺省 / 非法 → 默认开。 */
export function readCaptureEchoEnabled(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return DEFAULT_CAPTURE_ECHO_ENABLED
  }
  const raw = (value as Record<string, unknown>).captureEchoEnabled
  return typeof raw === 'boolean' ? raw : DEFAULT_CAPTURE_ECHO_ENABLED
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

/** 从 storage 原始值读颜色模式；缺省 / 非法 → system。 */
export function readColorModePreference(value: unknown): ColorModePreference {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return 'system'
  }
  return parseColorModePreference((value as Record<string, unknown>).colorModePreference)
}

/** 从 storage 原始值读 Accent；缺省 / 非法 → sage。 */
export function readAccentPreference(value: unknown): AccentPreference {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return parseAccentPreference(undefined)
  }
  return parseAccentPreference((value as Record<string, unknown>).accentPreference)
}

/** 解析划词页生效 locale（偏好 + 浏览器语言）。 */
export function resolveSelectionToolbarLocale(value: unknown, browserLanguage: string): UiLocaleId {
  return resolveUiLocale(readUiLocalePreference(value), browserLanguage)
}

/**
 * 解析注入面生效色方案（偏好 + 系统媒体；与扩展页单点判定同函数）。
 * @param prefersDark 默认读 `matchMedia('(prefers-color-scheme: dark)')`
 */
export function resolveSelectionToolbarColorScheme(
  value: unknown,
  prefersDark?: boolean
): EffectiveColorScheme {
  const dark =
    typeof prefersDark === 'boolean'
      ? prefersDark
      : typeof matchMedia === 'function'
        ? matchMedia('(prefers-color-scheme: dark)').matches
        : false
  return resolveEffectiveColorScheme(readColorModePreference(value), dark)
}
