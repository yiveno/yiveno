/**
 * 扩展页颜色模式 + Accent 运行时：storage 权威 + 媒体变化 + 即时套用。
 * 首帧防闪靠各页 HTML 外链脚本读 localStorage；本模块负责权威对齐与热切。
 */

import { USER_SETTINGS_STORAGE_KEY } from '@/core/settings/user-settings-model'
import { parseAccentPreference, type AccentPreference } from '@/core/settings/accent-preference'
import { parseColorModePreference, type ColorModePreference } from '@/core/settings/color-mode'
import {
  applyAccentPreferenceToDocument,
  readAccentPreferenceMirror
} from '@/infrastructure/ui/color-mode/apply-accent-preference'
import {
  applyColorModePreferenceToDocument,
  readColorModePreferenceMirror
} from '@/infrastructure/ui/color-mode/apply-color-scheme'
import { logger } from '@/infrastructure/logging/logger'

let installed = false
let mediaQuery: MediaQueryList | null = null
let currentColorMode: ColorModePreference = 'system'
let currentAccent: AccentPreference = 'sage'

function onMediaChange(): void {
  if (currentColorMode !== 'system') {
    return
  }
  applyColorModePreferenceToDocument('system')
}

function applyColorMode(preference: ColorModePreference): void {
  currentColorMode = preference
  applyColorModePreferenceToDocument(preference)
}

function applyAccent(preference: AccentPreference): void {
  currentAccent = preference
  applyAccentPreferenceToDocument(preference)
}

function handleStorageChanged(
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string
): void {
  if (areaName !== 'local' || !(USER_SETTINGS_STORAGE_KEY in changes)) {
    return
  }
  const raw = changes[USER_SETTINGS_STORAGE_KEY]?.newValue
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : undefined
  applyColorMode(parseColorModePreference(record?.colorModePreference))
  applyAccent(parseAccentPreference(record?.accentPreference))
}

/**
 * 安装扩展页颜色模式与 Accent（幂等）。
 * 先套 localStorage 镜像（与 FOUC 脚本一致），再异步对齐 chrome.storage。
 */
export function installExtensionColorMode(): void {
  if (installed) {
    return
  }
  installed = true

  // 与 FOUC 脚本对齐；无镜像时按 system / sage——与默认用户零差异
  applyColorMode(readColorModePreferenceMirror())
  applyAccent(readAccentPreferenceMirror())

  if (typeof matchMedia === 'function') {
    mediaQuery = matchMedia('(prefers-color-scheme: dark)')
    mediaQuery.addEventListener('change', onMediaChange)
  }

  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener(handleStorageChanged)
  }

  void (async () => {
    try {
      const { getUserSettings } = await import('@/infrastructure/settings/user-settings-service')
      const settings = await getUserSettings()
      applyColorMode(settings.colorModePreference)
      applyAccent(settings.accentPreference)
    } catch (error) {
      logger.warn('Settings', '对齐颜色模式/Accent 偏好失败，保持当前镜像/默认', {
        error: error instanceof Error ? error.message : String(error),
        accent: currentAccent,
        colorMode: currentColorMode
      })
    }
  })()
}
