/**
 * 把 Accent 偏好写到 DOM（扩展页 documentElement 或注入面 host）。
 * 全表面只吃 `data-accent` + accent.css，不各自再判预设。
 */

import {
  ACCENT_DOM_ATTR,
  ACCENT_LOCAL_STORAGE_KEY,
  DEFAULT_ACCENT_PREFERENCE,
  parseAccentPreference,
  type AccentPreference
} from '@/core/settings/accent-preference'

/** 扩展页广播：Accent 已变（多数表面只靠 CSS 属性）。 */
export const ACCENT_CHANGED_EVENT = 'yiveno:accent-changed' as const

/**
 * 将 Accent 写到元素：`data-accent`。
 * 扩展页传 document.documentElement；划词/语音传 host。
 */
export function applyAccentPreferenceToElement(
  element: HTMLElement,
  preference: AccentPreference
): void {
  element.setAttribute(ACCENT_DOM_ATTR, preference)
}

/** 写扩展页 localStorage 镜像（SW 无 localStorage；由页面侧维护）。 */
export function writeAccentPreferenceMirror(preference: AccentPreference): void {
  try {
    if (typeof localStorage === 'undefined') {
      return
    }
    // eslint-disable-next-line no-restricted-syntax -- FOUC 首帧镜像：须同步可读；权威仍在 chrome.storage
    localStorage.setItem(ACCENT_LOCAL_STORAGE_KEY, preference)
  } catch {
    // 隐私模式等：忽略镜像失败，仍靠 storage + 异步 apply
  }
}

/** 读扩展页 localStorage 镜像；失败 / 缺省 → sage。 */
export function readAccentPreferenceMirror(): AccentPreference {
  try {
    if (typeof localStorage === 'undefined') {
      return DEFAULT_ACCENT_PREFERENCE
    }
    // eslint-disable-next-line no-restricted-syntax -- FOUC 首帧镜像：须同步可读；权威仍在 chrome.storage
    return parseAccentPreference(localStorage.getItem(ACCENT_LOCAL_STORAGE_KEY))
  } catch {
    return DEFAULT_ACCENT_PREFERENCE
  }
}

/**
 * 应用到 documentElement，并可选广播。
 * @returns 本次写入的偏好
 */
export function applyAccentPreferenceToDocument(
  preference: AccentPreference,
  options: { dispatchEvent?: boolean; writeMirror?: boolean } = {}
): AccentPreference {
  applyAccentPreferenceToElement(document.documentElement, preference)
  if (options.writeMirror !== false) {
    writeAccentPreferenceMirror(preference)
  }
  if (options.dispatchEvent !== false && typeof document.dispatchEvent === 'function') {
    document.dispatchEvent(new CustomEvent(ACCENT_CHANGED_EVENT, { detail: { preference } }))
  }
  return preference
}
