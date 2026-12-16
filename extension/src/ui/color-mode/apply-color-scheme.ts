/**
 * 把生效色方案写到 DOM（扩展页 documentElement 或注入面 host）。
 * 全表面只吃本属性 + color-scheme，不各自再判媒体。
 */

import {
  COLOR_MODE_LOCAL_STORAGE_KEY,
  COLOR_SCHEME_DOM_ATTR,
  parseColorModePreference,
  resolveEffectiveColorScheme,
  type ColorModePreference,
  type EffectiveColorScheme
} from '@/core/settings/color-mode'

/** 扩展页广播：色方案已变（Logo 等可监听；多数表面只靠 CSS 属性）。 */
export const COLOR_SCHEME_CHANGED_EVENT = 'yiveno:color-scheme-changed' as const

/** 当前文档是否偏好系统深色。 */
export function readPrefersColorSchemeDark(
  media: { matches: boolean } | null | undefined = undefined
): boolean {
  if (media) {
    return media.matches
  }
  if (typeof matchMedia !== 'function') {
    return false
  }
  return matchMedia('(prefers-color-scheme: dark)').matches
}

/** 从偏好 + 媒体解析生效方案。 */
export function resolveSchemeFromPreference(
  preference: ColorModePreference,
  prefersDark = readPrefersColorSchemeDark()
): EffectiveColorScheme {
  return resolveEffectiveColorScheme(preference, prefersDark)
}

/**
 * 将生效方案写到元素：`data-color-scheme` + `style.colorScheme`。
 * 扩展页传 document.documentElement；划词/语音/region 传 host。
 */
export function applyColorSchemeToElement(
  element: HTMLElement,
  scheme: EffectiveColorScheme
): void {
  element.setAttribute(COLOR_SCHEME_DOM_ATTR, scheme)
  element.style.colorScheme = scheme
}

/** 写扩展页 localStorage 镜像（SW 无 localStorage；由页面侧维护）。 */
export function writeColorModePreferenceMirror(preference: ColorModePreference): void {
  try {
    if (typeof localStorage === 'undefined') {
      return
    }
    // eslint-disable-next-line no-restricted-syntax -- FOUC 首帧镜像：须同步可读；权威仍在 chrome.storage
    localStorage.setItem(COLOR_MODE_LOCAL_STORAGE_KEY, preference)
  } catch {
    // 隐私模式等：忽略镜像失败，仍靠 storage + 异步 apply
  }
}

/** 读扩展页 localStorage 镜像；失败 / 缺省 → system。 */
export function readColorModePreferenceMirror(): ColorModePreference {
  try {
    if (typeof localStorage === 'undefined') {
      return 'system'
    }
    // eslint-disable-next-line no-restricted-syntax -- FOUC 首帧镜像：须同步可读；权威仍在 chrome.storage
    return parseColorModePreference(localStorage.getItem(COLOR_MODE_LOCAL_STORAGE_KEY))
  } catch {
    return 'system'
  }
}

/**
 * 应用到 documentElement，并可选广播。
 * @returns 本次写入的生效方案
 */
export function applyColorModePreferenceToDocument(
  preference: ColorModePreference,
  options: { dispatchEvent?: boolean; writeMirror?: boolean } = {}
): EffectiveColorScheme {
  const scheme = resolveSchemeFromPreference(preference)
  applyColorSchemeToElement(document.documentElement, scheme)
  if (options.writeMirror !== false) {
    writeColorModePreferenceMirror(preference)
  }
  if (options.dispatchEvent !== false && typeof document.dispatchEvent === 'function') {
    document.dispatchEvent(
      new CustomEvent(COLOR_SCHEME_CHANGED_EVENT, { detail: { preference, scheme } })
    )
  }
  return scheme
}
