/** 设置页域：语音相关开关（纯重构，零行为变化）。 */
import type { Ref } from 'vue'
import { updateUserSettings } from '@/infrastructure/messaging/background-client'
import { tSettingsError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import { triggerMicroConfirm } from '@/ui/use-micro-confirm'

export type UseSettingsPageVoiceDeps = {
  voiceRecallOpenEnabled: Ref<boolean>
  savingVoiceRecallOpen: Ref<boolean>
  captureEchoEnabled: Ref<boolean>
  savingCaptureEcho: Ref<boolean>
  voiceResultNotificationEnabled: Ref<boolean>
  savingVoiceResultNotification: Ref<boolean>
  settingsError: Ref<string>
}

export type UseSettingsPageVoiceApi = {
  handleVoiceRecallOpenToggle: (nextValue: boolean) => Promise<void>
  handleCaptureEchoToggle: (nextValue: boolean) => Promise<void>
  handleVoiceResultNotificationToggle: (nextValue: boolean) => Promise<void>
}

export function useSettingsPageVoice(deps: UseSettingsPageVoiceDeps): UseSettingsPageVoiceApi {
  const {
    voiceRecallOpenEnabled,
    savingVoiceRecallOpen,
    captureEchoEnabled,
    savingCaptureEcho,
    voiceResultNotificationEnabled,
    savingVoiceResultNotification,
    settingsError
  } = deps

  async function handleVoiceRecallOpenToggle(nextValue: boolean) {
    savingVoiceRecallOpen.value = true
    settingsError.value = ''
    try {
      const response = await updateUserSettings({ voiceRecallOpenEnabled: nextValue })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        triggerMicroConfirm('settings:switch:voice-recall-open', 'error', {
          label: t('micro_confirm_update_failed'),
          labelIcon: 'circle_alert',
          announce: settingsError.value
        })
        return
      }
      voiceRecallOpenEnabled.value = response.settings.voiceRecallOpenEnabled
      triggerMicroConfirm('settings:switch:voice-recall-open', 'success', {
        label: t('micro_confirm_updated'),
        labelIcon: 'check',
        announce: t('settings_voice_recall_open_title')
      })
    } catch {
      settingsError.value = t('settings_error_update')
      triggerMicroConfirm('settings:switch:voice-recall-open', 'error', {
        label: t('micro_confirm_update_failed'),
        labelIcon: 'circle_alert',
        announce: settingsError.value
      })
    } finally {
      savingVoiceRecallOpen.value = false
    }
  }

  async function handleCaptureEchoToggle(nextValue: boolean) {
    savingCaptureEcho.value = true
    settingsError.value = ''
    try {
      const response = await updateUserSettings({ captureEchoEnabled: nextValue })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        triggerMicroConfirm('settings:switch:capture-echo', 'error', {
          label: t('micro_confirm_update_failed'),
          labelIcon: 'circle_alert',
          announce: settingsError.value
        })
        return
      }
      captureEchoEnabled.value = response.settings.captureEchoEnabled
      triggerMicroConfirm('settings:switch:capture-echo', 'success', {
        label: t('micro_confirm_updated'),
        labelIcon: 'check',
        announce: t('settings_toggle_capture_echo')
      })
    } catch {
      settingsError.value = t('settings_error_update')
      triggerMicroConfirm('settings:switch:capture-echo', 'error', {
        label: t('micro_confirm_update_failed'),
        labelIcon: 'circle_alert',
        announce: settingsError.value
      })
    } finally {
      savingCaptureEcho.value = false
    }
  }

  async function handleVoiceResultNotificationToggle(nextValue: boolean) {
    savingVoiceResultNotification.value = true
    settingsError.value = ''
    try {
      const response = await updateUserSettings({ voiceResultNotificationEnabled: nextValue })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        triggerMicroConfirm('settings:switch:voice-result-notification', 'error', {
          label: t('micro_confirm_update_failed'),
          labelIcon: 'circle_alert',
          announce: settingsError.value
        })
        return
      }
      voiceResultNotificationEnabled.value = response.settings.voiceResultNotificationEnabled
      triggerMicroConfirm('settings:switch:voice-result-notification', 'success', {
        label: t('micro_confirm_updated'),
        labelIcon: 'check',
        announce: t('settings_toggle_voice_result_notification')
      })
    } catch {
      settingsError.value = t('settings_error_update')
      triggerMicroConfirm('settings:switch:voice-result-notification', 'error', {
        label: t('micro_confirm_update_failed'),
        labelIcon: 'circle_alert',
        announce: settingsError.value
      })
    } finally {
      savingVoiceResultNotification.value = false
    }
  }

  return {
    handleVoiceRecallOpenToggle,
    handleCaptureEchoToggle,
    handleVoiceResultNotificationToggle
  }
}
