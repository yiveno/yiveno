/** 设置页域：界面语言 / 颜色模式 / Accent（纯重构，零行为变化）。 */
import type { Ref } from 'vue'
import type { UiLocalePreference } from '@/core/i18n/ui-locale'
import type { AccentPreference } from '@/core/settings/accent-preference'
import type { ColorModePreference } from '@/core/settings/color-mode'
import { applyAccentPreferenceToDocument } from '@/ui/color-mode/apply-accent-preference'
import { applyColorModePreferenceToDocument } from '@/ui/color-mode/apply-color-scheme'
import { runColorSchemeViewTransition } from '@/ui/color-mode/theme-view-transition'
import { updateUserSettings } from '@/infrastructure/messaging/background-client'
import { tSettingsError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'

export type UseSettingsPageLocaleDeps = {
  uiLocalePreference: Ref<UiLocalePreference>
  colorModePreference: Ref<ColorModePreference>
  accentPreference: Ref<AccentPreference>
  savingUiLocale: Ref<boolean>
  savingColorMode: Ref<boolean>
  savingAccent: Ref<boolean>
  settingsError: Ref<string>
}

export type UseSettingsPageLocaleApi = {
  handleUiLocalePreferenceChange: (nextValue: UiLocalePreference) => Promise<void>
  handleColorModePreferenceChange: (nextValue: ColorModePreference) => Promise<void>
  handleAccentPreferenceChange: (nextValue: AccentPreference) => Promise<void>
}

export function useSettingsPageLocale(deps: UseSettingsPageLocaleDeps): UseSettingsPageLocaleApi {
  const {
    uiLocalePreference,
    colorModePreference,
    accentPreference,
    savingUiLocale,
    savingColorMode,
    savingAccent,
    settingsError
  } = deps

  /**
   * 界面语言偏好；写入 storage 后整页 reload，使所有入口重新 `initUiLocaleFromSettings`。
   */
  async function handleUiLocalePreferenceChange(nextValue: UiLocalePreference) {
    if (nextValue === uiLocalePreference.value) {
      return
    }
    savingUiLocale.value = true
    settingsError.value = ''
    try {
      const response = await updateUserSettings({ uiLocalePreference: nextValue })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        return
      }
      uiLocalePreference.value = response.settings.uiLocalePreference
      window.location.reload()
    } catch {
      settingsError.value = t('settings_error_update')
    } finally {
      savingUiLocale.value = false
    }
  }

  /**
   * 颜色模式；写入后即时套用（无需 reload）；storage.onChanged 同步其它已开扩展页。
   */
  async function handleColorModePreferenceChange(nextValue: ColorModePreference) {
    if (nextValue === colorModePreference.value) {
      return
    }
    savingColorMode.value = true
    settingsError.value = ''
    const previous = colorModePreference.value
    // 先本地套用，避免等 round-trip 闪一下；有 VT 则圆形扩散，否则直切
    colorModePreference.value = nextValue
    runColorSchemeViewTransition(() => {
      applyColorModePreferenceToDocument(nextValue)
    })
    try {
      const response = await updateUserSettings({ colorModePreference: nextValue })
      if (!response.ok) {
        colorModePreference.value = previous
        applyColorModePreferenceToDocument(previous)
        settingsError.value = tSettingsError(response.errorCode)
        return
      }
      colorModePreference.value = response.settings.colorModePreference
      applyColorModePreferenceToDocument(response.settings.colorModePreference)
    } catch {
      colorModePreference.value = previous
      applyColorModePreferenceToDocument(previous)
      settingsError.value = t('settings_error_update')
    } finally {
      savingColorMode.value = false
    }
  }

  /**
   * Accent 强调色；写入后即时套用（无需 reload）；storage.onChanged 同步其它已开扩展页与注入面。
   */
  async function handleAccentPreferenceChange(nextValue: AccentPreference) {
    if (nextValue === accentPreference.value) {
      return
    }
    savingAccent.value = true
    settingsError.value = ''
    const previous = accentPreference.value
    accentPreference.value = nextValue
    applyAccentPreferenceToDocument(nextValue)
    try {
      const response = await updateUserSettings({ accentPreference: nextValue })
      if (!response.ok) {
        accentPreference.value = previous
        applyAccentPreferenceToDocument(previous)
        settingsError.value = tSettingsError(response.errorCode)
        return
      }
      accentPreference.value = response.settings.accentPreference
      applyAccentPreferenceToDocument(response.settings.accentPreference)
    } catch {
      accentPreference.value = previous
      applyAccentPreferenceToDocument(previous)
      settingsError.value = t('settings_error_update')
    } finally {
      savingAccent.value = false
    }
  }

  return {
    handleUiLocalePreferenceChange,
    handleColorModePreferenceChange,
    handleAccentPreferenceChange
  }
}
