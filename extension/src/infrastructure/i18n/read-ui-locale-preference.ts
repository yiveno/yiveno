/**
 * 轻量读 UI 语言偏好：只碰 chrome.storage.local + 字面量校验。
 * 供 i18n 冷启使用，避免经 user-settings Zod 拖入 Side Panel / SW 首帧图。
 */

import type { UiLocalePreference } from '@/core/i18n/ui-locale'
import { USER_SETTINGS_STORAGE_KEY } from '@/core/settings/user-settings-model'

/** 合法偏好闭集（与 UserSettings.uiLocalePreference 对齐）。 */
function isUiLocalePreference(value: unknown): value is UiLocalePreference {
  return value === 'system' || value === 'en' || value === 'zh_CN'
}

/**
 * 读本机 UI 语言偏好；缺字段 / 损坏 / 读失败 → `'system'`。
 */
export async function readUiLocalePreference(): Promise<UiLocalePreference> {
  try {
    const result = await chrome.storage.local.get(USER_SETTINGS_STORAGE_KEY)
    const raw = result[USER_SETTINGS_STORAGE_KEY]
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      const preference = (raw as Record<string, unknown>).uiLocalePreference
      if (isUiLocalePreference(preference)) {
        return preference
      }
    }
  } catch {
    // fail-open：回落 system
  }
  return 'system'
}
