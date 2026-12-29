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
  parseInterfaceAnimationPreference,
  type InterfaceAnimationPreference
} from '@/core/settings/interface-animation'
import {
  applySelectionToolbarEnabledFalseMigration,
  DEFAULT_SELECTION_TOOLBAR_ACTIONS,
  deriveSelectionToolbarEnabled,
  sanitizeSelectionToolbarActions,
  type SelectionToolbarActionConfig
} from '@/core/settings/selection-toolbar-actions'
import { STORAGE_KEYS } from '@yiveno/types'

/** 与 `core/settings/user-settings` 同键；本文件禁止 import 该模块以免拖入 Zod。 */
export const USER_SETTINGS_STORAGE_KEY = STORAGE_KEYS.USER_SETTINGS

/** 与 DEFAULT_USER_SETTINGS.selectionToolbarEnabled 对齐（派生位默认开）。 */
export const DEFAULT_SELECTION_TOOLBAR_ENABLED = true

/** 与 DEFAULT_USER_SETTINGS.captureEchoEnabled 对齐。 */
export const DEFAULT_CAPTURE_ECHO_ENABLED = true

/** 与 DEFAULT_USER_SETTINGS.selectionToolbarActions 对齐。 */
export const DEFAULT_SELECTION_TOOLBAR_ACTIONS_LITE: readonly SelectionToolbarActionConfig[] =
  DEFAULT_SELECTION_TOOLBAR_ACTIONS

/**
 * 从 storage 原始值读划选动作表（无 Zod，规则同 core sanitize + 旧总开关迁移）。
 */
export function readSelectionToolbarActions(value: unknown): SelectionToolbarActionConfig[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return DEFAULT_SELECTION_TOOLBAR_ACTIONS_LITE.map(action => ({ ...action }))
  }
  const record = value as Record<string, unknown>
  let actions = sanitizeSelectionToolbarActions(record.selectionToolbarActions).actions
  // 旧总开关 false → 全取消保序（与 parseUserSettings 同口径）
  if (record.selectionToolbarEnabled === false) {
    actions = applySelectionToolbarEnabledFalseMigration(actions)
  }
  return actions
}

/**
 * 从 storage 原始值读划词浮层是否出现。
 * 权威 = 动作表是否任一可见（旧 enabled 字段经迁移后派生）。
 */
export function readSelectionToolbarEnabled(value: unknown): boolean {
  return deriveSelectionToolbarEnabled(readSelectionToolbarActions(value))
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

/** 从 storage 原始值读界面动画偏好；缺省 / 非法 → system（规则同 parse）。 */
export function readInterfaceAnimationPreference(value: unknown): InterfaceAnimationPreference {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return parseInterfaceAnimationPreference(undefined)
  }
  return parseInterfaceAnimationPreference(
    (value as Record<string, unknown>).interfaceAnimationPreference
  )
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
