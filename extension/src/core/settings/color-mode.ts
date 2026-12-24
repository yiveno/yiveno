import { STORAGE_KEYS } from '@yiveno/types'
/**
 * 颜色模式偏好与生效色方案（扩展全表面单点判定）。
 * 偏好存 UserSettings；生效态写 DOM `data-color-scheme`，供 dark.css / Logo / 注入面共用。
 */

/** 用户可选颜色模式。 */
export type ColorModePreference =
  | 'system' // 跟随系统 prefers-color-scheme
  | 'light' // 强制浅色
  | 'dark' // 强制深色

/** 解析后的实际色方案（供 CSS / color-scheme / Logo）。 */
export type EffectiveColorScheme = 'light' | 'dark'

/** 默认：跟随系统（与 b9a3577e 纯媒体查询行为一致）。 */
export const DEFAULT_COLOR_MODE_PREFERENCE: ColorModePreference = 'system'

/**
 * 扩展页 / Shadow host 上的生效色方案属性。
 * dark.css 只认本属性，不再单独靠媒体查询。
 */
export const COLOR_SCHEME_DOM_ATTR = 'data-color-scheme' as const

/**
 * 扩展页 localStorage 镜像键（同步可读，供 HTML 内联脚本首帧防闪）。
 * 与 chrome.storage 权威并存；缺省按 system。
 */
export const COLOR_MODE_LOCAL_STORAGE_KEY = STORAGE_KEYS.COLOR_MODE_PREFERENCE

/** 解析未知值为偏好；非法 / 缺省 → system。 */
export function parseColorModePreference(value: unknown): ColorModePreference {
  if (value === 'light' || value === 'dark' || value === 'system') {
    return value
  }
  return DEFAULT_COLOR_MODE_PREFERENCE
}

/**
 * 单点判定：system 跟媒体；light/dark 强制覆盖媒体。
 * @param prefersDark `matchMedia('(prefers-color-scheme: dark)').matches`
 */
export function resolveEffectiveColorScheme(
  preference: ColorModePreference,
  prefersDark: boolean
): EffectiveColorScheme {
  if (preference === 'light') {
    return 'light'
  }
  if (preference === 'dark') {
    return 'dark'
  }
  return prefersDark ? 'dark' : 'light'
}
