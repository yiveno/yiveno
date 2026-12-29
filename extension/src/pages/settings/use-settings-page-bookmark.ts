/** 设置页域：Chrome 书签同步 + 浏览习惯（纯重构，零行为变化）。 */
import { computed, type ComputedRef, type Ref } from 'vue'
import type { BehaviorHistoryImportState } from '@/core/behavior/behavior-history-import-state'
import type { ChromeBookmarkImportState } from '@/core/memory/chrome-bookmark-import-state'
import { resolveBehaviorHistoryStatusView } from '@/pages/settings/behavior-history-status-copy'
import { shouldShowBehaviorImportProgress } from '@/pages/settings/settings-long-running-progress'
import {
  clearBehaviorHistoryMessage,
  fetchBehaviorHistoryImportStatus,
  importBehaviorHistoryMessage,
  updateUserSettings
} from '@/infrastructure/messaging/background-client'
import { tImportError, tSettingsError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import { triggerMicroConfirm } from '@/ui/use-micro-confirm'

type SettingsConfirmAction =
  | 'clear_local'
  | 'clear_recall_adaptation'
  | 'delete_cloud'
  | 'privacy_sync'
  | 'delete_dual_thread_contributed'
  | 'clear_behavior'

export type UseSettingsPageBookmarkDeps = {
  chromeBookmarkSyncEnabled: Ref<boolean>
  savingChromeBookmarkSync: Ref<boolean>
  chromeBookmarkImportState: Ref<ChromeBookmarkImportState | null>
  behaviorHistoryEnabled: Ref<boolean>
  behaviorHistoryIntent: Ref<boolean>
  behaviorHistoryPermissionGranted: Ref<boolean>
  behaviorHistoryStatsCount: Ref<number>
  behaviorImportState: Ref<BehaviorHistoryImportState | null>
  savingBehaviorHistory: Ref<boolean>
  behaviorImportBusy: Ref<boolean>
  behaviorClearBusy: Ref<boolean>
  behaviorClearDone: Ref<boolean>
  settingsError: Ref<string>
  confirmDialogError: Ref<string>
  confirmDialogAction: Ref<SettingsConfirmAction | null>
  loadChromeBookmarkImportStatus: () => Promise<void>
  startBookmarkImportListening: () => void
  stopBookmarkImportListening: () => void
  /** 可变单元格：浏览习惯导入监听开关（与 storage watch 共用）。 */
  behaviorImportListeningCell: { value: boolean }
  behaviorClearDoneTimerCell: { value: ReturnType<typeof setTimeout> | null }
}

export type UseSettingsPageBookmarkApi = {
  handleChromeBookmarkSyncToggle: (nextValue: boolean) => Promise<void>
  stopBehaviorImportListening: () => void
  startBehaviorImportListening: () => void
  refreshBehaviorImportStatus: () => Promise<void>
  behaviorImportStatusCopy: ComputedRef<string>
  showBehaviorImportProgress: ComputedRef<boolean>
  handleBehaviorHistoryToggle: (nextValue: boolean) => Promise<void>
  handleClearBehaviorHistory: () => void
  executeClearBehaviorHistory: () => Promise<boolean>
}

export function useSettingsPageBookmark(
  deps: UseSettingsPageBookmarkDeps
): UseSettingsPageBookmarkApi {
  const {
    chromeBookmarkSyncEnabled,
    savingChromeBookmarkSync,
    chromeBookmarkImportState,
    behaviorHistoryEnabled,
    behaviorHistoryIntent,
    behaviorHistoryPermissionGranted,
    behaviorHistoryStatsCount,
    behaviorImportState,
    savingBehaviorHistory,
    behaviorImportBusy,
    behaviorClearBusy,
    behaviorClearDone,
    settingsError,
    confirmDialogError,
    confirmDialogAction,
    loadChromeBookmarkImportStatus,
    startBookmarkImportListening,
    stopBookmarkImportListening,
    behaviorImportListeningCell,
    behaviorClearDoneTimerCell
  } = deps

  /** Chrome 书签同步开关（开=全量+跟随；关=保留已入库、停跟随 · ADR-031）。 */
  async function handleChromeBookmarkSyncToggle(nextValue: boolean) {
    savingChromeBookmarkSync.value = true
    settingsError.value = ''

    try {
      const response = await updateUserSettings({ chromeBookmarkSyncEnabled: nextValue })
      if (!response.ok) {
        settingsError.value = tSettingsError(response.errorCode)
        triggerMicroConfirm('settings:switch:chrome-bookmark-sync', 'error', {
          label: t('micro_confirm_update_failed'),
          labelIcon: 'circle_alert',
          announce: settingsError.value
        })
        return
      }

      chromeBookmarkSyncEnabled.value = response.settings.chromeBookmarkSyncEnabled
      triggerMicroConfirm('settings:switch:chrome-bookmark-sync', 'success', {
        label: t('micro_confirm_updated'),
        labelIcon: 'check',
        announce: t('settings_toggle_chrome_bookmark_sync')
      })
      await loadChromeBookmarkImportStatus()
      const status = chromeBookmarkImportState.value?.status
      if (nextValue && (status === 'running' || status === 'pending')) {
        startBookmarkImportListening()
      } else if (!nextValue) {
        stopBookmarkImportListening()
      }
    } catch {
      settingsError.value = t('settings_error_update')
      triggerMicroConfirm('settings:switch:chrome-bookmark-sync', 'error', {
        label: t('micro_confirm_update_failed'),
        labelIcon: 'circle_alert',
        announce: settingsError.value
      })
    } finally {
      savingChromeBookmarkSync.value = false
    }
  }

  function stopBehaviorImportListening(): void {
    behaviorImportListeningCell.value = false
  }

  function startBehaviorImportListening(): void {
    behaviorImportListeningCell.value = true
  }

  async function refreshBehaviorImportStatus(): Promise<void> {
    try {
      const response = await fetchBehaviorHistoryImportStatus()
      if (!response.ok) {
        return
      }
      behaviorImportState.value = response.state
      behaviorHistoryEnabled.value = response.enabled
      behaviorHistoryIntent.value = response.intent
      behaviorHistoryPermissionGranted.value = response.permissionGranted
      behaviorHistoryStatsCount.value = response.statsCount
      if (response.state?.status === 'running') {
        startBehaviorImportListening()
      } else {
        stopBehaviorImportListening()
        behaviorImportBusy.value = false
      }
    } catch {
      // 推送刷新失败不打断 UI
    }
  }

  const behaviorImportStatusCopy = computed(() => {
    const view = resolveBehaviorHistoryStatusView({
      enabled: behaviorHistoryEnabled.value,
      intent: behaviorHistoryIntent.value,
      permissionGranted: behaviorHistoryPermissionGranted.value,
      statsCount: behaviorHistoryStatsCount.value,
      state: behaviorImportState.value,
      busy: savingBehaviorHistory.value || behaviorImportBusy.value
    })
    switch (view.kind) {
      case 'off':
        return t('settings_behavior_off_status')
      case 'off_with_data':
        return t('settings_behavior_off_with_data_status', [String(view.count)])
      case 'permission_missing':
        return t('settings_behavior_permission_missing_status')
      case 'working':
        return t('settings_behavior_import_progress', [String(view.count)])
      case 'on':
        return t('settings_behavior_on_status', [String(view.count)])
      case 'denied':
        return t('settings_behavior_import_permission_denied')
      case 'failed':
        return t('settings_behavior_import_failed')
      default:
        return ''
    }
  })

  /** 浏览习惯进度条：busy 或 running → 不确定态。 */
  const showBehaviorImportProgress = computed(() =>
    shouldShowBehaviorImportProgress(
      savingBehaviorHistory.value || behaviorImportBusy.value,
      behaviorImportState.value?.status
    )
  )

  /**
   * 浏览习惯开关。
   * 开启：手势内 request history → 持久化 → 触发读取；关闭：持久化并停读取。
   */
  async function handleBehaviorHistoryToggle(nextValue: boolean) {
    if (savingBehaviorHistory.value || behaviorImportBusy.value) {
      return
    }
    savingBehaviorHistory.value = true
    settingsError.value = ''
    try {
      if (nextValue) {
        // 第一个 await 必须是 permissions.request：用户手势只活到本 handler 的首个 await；
        // 若先发消息 / 写 settings，SW 内再 request 会丢手势、永不弹窗。
        let granted = false
        if (chrome.permissions?.request) {
          granted = await chrome.permissions.request({ permissions: ['history'] })
        }
        if (granted) {
          const settingsResponse = await updateUserSettings({ behaviorHistoryEnabled: true })
          if (!settingsResponse.ok) {
            settingsError.value = tSettingsError(settingsResponse.errorCode)
            triggerMicroConfirm('settings:switch:behavior-history', 'error', {
              label: t('micro_confirm_update_failed'),
              labelIcon: 'circle_alert',
              announce: settingsError.value
            })
            return
          }
        }
        // 无论授权/拒绝都发消息：拒绝则 SW 写 failed + PERMISSION_DENIED，状态行报真实原因
        behaviorImportBusy.value = true
        const response = await importBehaviorHistoryMessage()
        if (!response.ok) {
          settingsError.value = tImportError(response.errorCode)
          behaviorImportBusy.value = false
          triggerMicroConfirm('settings:switch:behavior-history', 'error', {
            label: t('micro_confirm_update_failed'),
            labelIcon: 'circle_alert',
            announce: settingsError.value
          })
          await refreshBehaviorImportStatus()
          return
        }
        behaviorImportState.value = response.state
        if (response.state.status === 'running') {
          startBehaviorImportListening()
        } else {
          behaviorImportBusy.value = false
        }
        if (granted) {
          triggerMicroConfirm('settings:switch:behavior-history', 'success', {
            label: t('micro_confirm_updated'),
            labelIcon: 'check',
            announce: t('settings_behavior_toggle_title')
          })
        } else {
          triggerMicroConfirm('settings:switch:behavior-history', 'error', {
            label: t('micro_confirm_update_failed'),
            labelIcon: 'circle_alert',
            announce: t('settings_behavior_import_permission_denied')
          })
        }
        await refreshBehaviorImportStatus()
        return
      }

      const settingsResponse = await updateUserSettings({ behaviorHistoryEnabled: false })
      if (!settingsResponse.ok) {
        settingsError.value = tSettingsError(settingsResponse.errorCode)
        triggerMicroConfirm('settings:switch:behavior-history', 'error', {
          label: t('micro_confirm_update_failed'),
          labelIcon: 'circle_alert',
          announce: settingsError.value
        })
        return
      }
      triggerMicroConfirm('settings:switch:behavior-history', 'success', {
        label: t('micro_confirm_updated'),
        labelIcon: 'check',
        announce: t('settings_behavior_toggle_title')
      })
      await refreshBehaviorImportStatus()
    } catch {
      settingsError.value = t('settings_error_update')
      triggerMicroConfirm('settings:switch:behavior-history', 'error', {
        label: t('micro_confirm_update_failed'),
        labelIcon: 'circle_alert',
        announce: settingsError.value
      })
    } finally {
      savingBehaviorHistory.value = false
    }
  }

  /** 打开清除行为数据确认。 */
  function handleClearBehaviorHistory() {
    confirmDialogError.value = ''
    confirmDialogAction.value = 'clear_behavior'
  }

  /** 清除当前 owner 行为数据（确认后执行）。 */
  async function executeClearBehaviorHistory(): Promise<boolean> {
    if (behaviorClearBusy.value) {
      return false
    }
    behaviorClearBusy.value = true
    behaviorClearDone.value = false
    settingsError.value = ''
    if (behaviorClearDoneTimerCell.value !== null) {
      clearTimeout(behaviorClearDoneTimerCell.value)
      behaviorClearDoneTimerCell.value = null
    }
    try {
      const response = await clearBehaviorHistoryMessage()
      if (!response.ok) {
        confirmDialogError.value = tImportError(response.errorCode)
        return false
      }
      behaviorImportState.value = null
      await refreshBehaviorImportStatus()
      behaviorClearDone.value = true
      behaviorClearDoneTimerCell.value = setTimeout(() => {
        behaviorClearDone.value = false
        behaviorClearDoneTimerCell.value = null
      }, 2500)
      return true
    } catch {
      confirmDialogError.value = t('settings_error_update')
      return false
    } finally {
      behaviorClearBusy.value = false
    }
  }

  return {
    handleChromeBookmarkSyncToggle,
    stopBehaviorImportListening,
    startBehaviorImportListening,
    refreshBehaviorImportStatus,
    behaviorImportStatusCopy,
    showBehaviorImportProgress,
    handleBehaviorHistoryToggle,
    handleClearBehaviorHistory,
    executeClearBehaviorHistory
  }
}
