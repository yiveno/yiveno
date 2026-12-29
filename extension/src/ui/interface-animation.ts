/**
 * 扩展页界面动画有效判定入口（模块级缓存偏好；仪式组件只调本函数）。
 * 缓存未就绪时按 system 判定，不阻塞首帧。
 */

import {
  parseInterfaceAnimationPreference,
  resolveInterfaceAnimationEnabled,
  type InterfaceAnimationPreference
} from '@/core/settings/interface-animation'
import { USER_SETTINGS_STORAGE_KEY } from '@/core/settings/user-settings-model'
import { prefersReducedMotion } from '@/ui/prefers-reduced-motion'

/** 模块级缓存；未读到 storage 前保持 system。 */
let cachedPreference: InterfaceAnimationPreference = 'system'
let listenerInstalled = false

function applyRawUserSettings(raw: unknown): void {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    cachedPreference = 'system'
    return
  }
  cachedPreference = parseInterfaceAnimationPreference(
    (raw as Record<string, unknown>).interfaceAnimationPreference
  )
}

function handleStorageChanged(
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string
): void {
  if (areaName !== 'local' || !(USER_SETTINGS_STORAGE_KEY in changes)) {
    return
  }
  applyRawUserSettings(changes[USER_SETTINGS_STORAGE_KEY]?.newValue)
}

function ensureStorageListener(): void {
  if (listenerInstalled) {
    return
  }
  if (typeof chrome === 'undefined' || !chrome.storage?.onChanged) {
    return
  }
  chrome.storage.onChanged.addListener(handleStorageChanged)
  listenerInstalled = true
}

/** 异步读权威；失败保持 system。不 await 首帧。 */
function hydrateFromStorage(): void {
  if (typeof chrome === 'undefined' || !chrome.storage?.local?.get) {
    return
  }
  void chrome.storage.local
    .get(USER_SETTINGS_STORAGE_KEY)
    .then(result => {
      applyRawUserSettings(result[USER_SETTINGS_STORAGE_KEY])
    })
    .catch(() => {
      // 读失败不挡仪式；保持 system
    })
}

ensureStorageListener()
hydrateFromStorage()

/**
 * 仪式是否播过程动画。
 * 组合缓存偏好 + 当前 prefers-reduced-motion；缓存未就绪按 system。
 */
export function interfaceAnimationEnabled(): boolean {
  return resolveInterfaceAnimationEnabled(cachedPreference, prefersReducedMotion())
}
