/**
 * 扩展页颜色模式 + Accent 运行时：storage 权威 + 镜像热切 + 可见时重对齐。
 * 首帧防闪靠各页 HTML 外链脚本读 localStorage；本模块负责权威对齐与跨面热切。
 *
 * 同步通道（一类机制，多路送达）：
 * 1. chrome.storage.onChanged（权威）
 * 2. window `storage`（Settings 等页乐观写镜像后，其它已开页即时跟）
 * 3. visibility/pageshow 重读 chrome.storage（Side Panel 隐藏后漏事件时自愈）
 * 世代号：作废迟到的 getUserSettings，避免盖掉更新的 onChanged/镜像。
 */

import { USER_SETTINGS_STORAGE_KEY } from '@/core/settings/user-settings-model'
import {
  ACCENT_LOCAL_STORAGE_KEY,
  parseAccentPreference,
  type AccentPreference
} from '@/core/settings/accent-preference'
import {
  COLOR_MODE_LOCAL_STORAGE_KEY,
  parseColorModePreference,
  type ColorModePreference
} from '@/core/settings/color-mode'
import {
  applyAccentPreferenceToDocument,
  readAccentPreferenceMirror
} from '@/ui/color-mode/apply-accent-preference'
import {
  applyColorModePreferenceToDocument,
  readColorModePreferenceMirror
} from '@/ui/color-mode/apply-color-scheme'
import { logger } from '@/infrastructure/logging/logger'

let installed = false
let mediaQuery: MediaQueryList | null = null
let currentColorMode: ColorModePreference = 'system'
let currentAccent: AccentPreference = 'sage'
/** 单调递增；每次热切/重对齐前自增，作废仍在途的 getUserSettings。 */
let applyEpoch = 0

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

function bumpEpoch(): void {
  applyEpoch += 1
}

function applyFromUserSettingsFields(input: {
  colorModePreference: unknown
  accentPreference: unknown
}): void {
  applyColorMode(parseColorModePreference(input.colorModePreference))
  applyAccent(parseAccentPreference(input.accentPreference))
}

function handleStorageChanged(
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string
): void {
  if (areaName !== 'local' || !(USER_SETTINGS_STORAGE_KEY in changes)) {
    return
  }
  bumpEpoch()
  const raw = changes[USER_SETTINGS_STORAGE_KEY]?.newValue
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : undefined
  applyFromUserSettingsFields({
    colorModePreference: record?.colorModePreference,
    accentPreference: record?.accentPreference
  })
}

/**
 * 其它扩展页乐观写 localStorage 镜像时触发（本页 setItem 不触发）。
 * 覆盖 Settings 先写镜像、SW chrome.storage 尚未落盘的窗口。
 */
function handleMirrorStorageEvent(event: StorageEvent): void {
  // 仅忽略明确来自 sessionStorage 的事件；storageArea 缺省（部分宿主）仍按 key 处理
  if (typeof sessionStorage !== 'undefined' && event.storageArea === sessionStorage) {
    return
  }
  if (event.key === COLOR_MODE_LOCAL_STORAGE_KEY) {
    bumpEpoch()
    applyColorMode(parseColorModePreference(event.newValue))
    return
  }
  if (event.key === ACCENT_LOCAL_STORAGE_KEY) {
    bumpEpoch()
    applyAccent(parseAccentPreference(event.newValue))
  }
}

function handleVisibilityRealign(): void {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return
  }
  void alignFromChromeStorage()
}

async function alignFromChromeStorage(): Promise<void> {
  const epoch = ++applyEpoch
  try {
    const { getUserSettings } = await import('@/infrastructure/settings/user-settings-service')
    const settings = await getUserSettings()
    if (epoch !== applyEpoch) {
      // 已被更新的 onChanged / 镜像 / 另一次对齐取代
      return
    }
    applyColorMode(settings.colorModePreference)
    applyAccent(settings.accentPreference)
  } catch (error) {
    if (epoch !== applyEpoch) {
      return
    }
    logger.warn('Settings', '对齐颜色模式/Accent 偏好失败，保持当前镜像/默认', {
      error: error instanceof Error ? error.message : String(error),
      accent: currentAccent,
      colorMode: currentColorMode
    })
  }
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

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('storage', handleMirrorStorageEvent)
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', handleVisibilityRealign)
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    // bfcache / 部分宿主回前台时 visibility 未必变；pageshow 补一刀
    window.addEventListener('pageshow', handleVisibilityRealign)
  }

  void alignFromChromeStorage()
}

/** 测试专用：卸监听并复位模块态。 */
export function resetExtensionColorModeForTests(): void {
  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.removeListener(handleStorageChanged)
  }
  if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
    window.removeEventListener('storage', handleMirrorStorageEvent)
    window.removeEventListener('pageshow', handleVisibilityRealign)
  }
  if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
    document.removeEventListener('visibilitychange', handleVisibilityRealign)
  }
  if (mediaQuery) {
    mediaQuery.removeEventListener('change', onMediaChange)
    mediaQuery = null
  }
  installed = false
  applyEpoch = 0
  currentColorMode = 'system'
  currentAccent = 'sage'
}
