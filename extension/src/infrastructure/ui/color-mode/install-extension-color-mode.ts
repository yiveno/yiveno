/**
 * 扩展页颜色模式运行时：storage 权威 + 媒体变化 + 即时套用。
 * 首帧防闪靠各页 HTML 内联脚本读 localStorage；本模块负责权威对齐与热切。
 */

import { USER_SETTINGS_STORAGE_KEY } from '@/core/settings/user-settings-model'
import { parseColorModePreference, type ColorModePreference } from '@/core/settings/color-mode'
import {
  applyColorModePreferenceToDocument,
  readColorModePreferenceMirror
} from '@/infrastructure/ui/color-mode/apply-color-scheme'
import { logger } from '@/infrastructure/logging/logger'

let installed = false
let mediaQuery: MediaQueryList | null = null
let currentPreference: ColorModePreference = 'system'

function onMediaChange(): void {
  if (currentPreference !== 'system') {
    return
  }
  applyColorModePreferenceToDocument('system')
}

function applyPreference(preference: ColorModePreference): void {
  currentPreference = preference
  applyColorModePreferenceToDocument(preference)
}

function handleStorageChanged(
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string
): void {
  if (areaName !== 'local' || !(USER_SETTINGS_STORAGE_KEY in changes)) {
    return
  }
  const raw = changes[USER_SETTINGS_STORAGE_KEY]?.newValue
  const preference = parseColorModePreference(
    raw && typeof raw === 'object'
      ? (raw as Record<string, unknown>).colorModePreference
      : undefined
  )
  applyPreference(preference)
}

/**
 * 安装扩展页颜色模式（幂等）。
 * 先套 localStorage 镜像（与内联脚本一致），再异步对齐 chrome.storage。
 */
export function installExtensionColorMode(): void {
  if (installed) {
    return
  }
  installed = true

  // 与 FOUC 脚本对齐；无镜像时按 system（媒体）——与默认用户零差异
  applyPreference(readColorModePreferenceMirror())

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
      applyPreference(settings.colorModePreference)
    } catch (error) {
      logger.warn('Settings', '对齐颜色模式偏好失败，保持当前镜像/system', {
        error: error instanceof Error ? error.message : String(error)
      })
    }
  })()
}
