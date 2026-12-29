/** 设置页域：同步开关 / 立即同步 / sync_runtime（纯重构，零行为变化）。 */
import type { ComputedRef, Ref } from 'vue'
import type { SyncRuntime } from '@/core/identity/sync-runtime'
import { getSyncRuntime } from '@/infrastructure/identity/sync-runtime-service'
import {
  runIncrementalMemorySync,
  setSyncEnabled
} from '@/infrastructure/messaging/background-client'
import { parseSyncPullDropCount } from '@/core/identity/parse-sync-pull-drop-count'
import { tAccountSyncError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import { triggerMicroConfirm } from '@/ui/use-micro-confirm'
import { logger } from '@/infrastructure/logging/logger'
import { readBrowserOnline } from '@/infrastructure/browser/browser-online'

type SettingsConfirmAction =
  | 'clear_local'
  | 'clear_recall_adaptation'
  | 'delete_cloud'
  | 'privacy_sync'
  | 'delete_dual_thread_contributed'
  | 'clear_behavior'

export type UseSettingsPageSyncActionsDeps = {
  signedIn: Ref<boolean>
  subscriptionIsPro: Ref<boolean>
  savingSync: Ref<boolean>
  syncEnabled: Ref<boolean>
  privacyNoticeAcked: Ref<boolean>
  pendingSyncEnable: Ref<boolean | null>
  privacySyncEnablePrevious: Ref<boolean>
  confirmDialogError: Ref<string>
  privacySyncConsentChecked: Ref<boolean>
  confirmDialogAction: Ref<SettingsConfirmAction | null>
  runningIncrementalSync: Ref<boolean>
  syncRuntime: Ref<SyncRuntime | null>
  syncRuntimeKnown: Ref<boolean>
  syncIconSpinning: ComputedRef<boolean>
  syncRuntimeReadSeqCell: { value: number }
  showToastError: (message: string) => void
  showToastSuccess: (message: string) => void
  bumpSyncEnabledWriteEpoch: () => void
  refreshSyncStatus: () => Promise<void>
  loadSyncContext: () => Promise<void>
}

export type UseSettingsPageSyncActionsApi = {
  handleSyncToggle: (nextValue: boolean) => Promise<void>
  handleRunIncrementalSync: () => Promise<void>
  handleSyncStatusRefreshClick: () => void
  loadSyncRuntime: () => Promise<void>
}

export function useSettingsPageSyncActions(
  deps: UseSettingsPageSyncActionsDeps
): UseSettingsPageSyncActionsApi {
  const {
    signedIn,
    subscriptionIsPro,
    savingSync,
    syncEnabled,
    privacyNoticeAcked,
    pendingSyncEnable,
    privacySyncEnablePrevious,
    confirmDialogError,
    privacySyncConsentChecked,
    confirmDialogAction,
    runningIncrementalSync,
    syncRuntime,
    syncRuntimeKnown,
    syncIconSpinning,
    syncRuntimeReadSeqCell,
    showToastError,
    showToastSuccess,
    bumpSyncEnabledWriteEpoch,
    refreshSyncStatus,
    loadSyncContext
  } = deps

  async function handleSyncToggle(nextValue: boolean) {
    if (!signedIn.value) {
      showToastError(t('settings_sync_sign_in_required'))
      return
    }
    if (nextValue && !subscriptionIsPro.value) {
      showToastError(t('settings_error_sync_pro_required'))
      return
    }
    if (savingSync.value) {
      return
    }

    // 隐私未确认：不乐观翻转，先弹窗；确认后 executePrivacySyncEnable 再翻
    if (nextValue && !privacyNoticeAcked.value) {
      pendingSyncEnable.value = nextValue
      privacySyncEnablePrevious.value = syncEnabled.value
      confirmDialogError.value = ''
      privacySyncConsentChecked.value = false
      confirmDialogAction.value = 'privacy_sync'
      return
    }

    const previous = syncEnabled.value
    bumpSyncEnabledWriteEpoch()
    syncEnabled.value = nextValue
    savingSync.value = true
    try {
      const response = await setSyncEnabled(nextValue)
      if (!response.ok) {
        // 代际失效：静默对齐最新态，不弹错、不回滚乐观开关
        if (response.error === 'generation_invalidated') {
          void loadSyncContext()
          void loadSyncRuntime()
          return
        }
        bumpSyncEnabledWriteEpoch()
        syncEnabled.value = previous
        const errMsg = tAccountSyncError(response.errorCode)
        triggerMicroConfirm('settings:switch:sync', 'error', {
          label: t('micro_confirm_update_failed'),
          labelIcon: 'circle_alert',
          announce: errMsg
        })
        showToastError(errMsg)
        return
      }
      syncEnabled.value = response.syncPrefs.enabled
      triggerMicroConfirm('settings:switch:sync', 'success', {
        label: t('micro_confirm_updated'),
        labelIcon: 'check',
        announce: t('settings_sync_toggle')
      })
      await refreshSyncStatus()
    } catch {
      // 消息 reject（SW 被杀等）：不盲目回滚，先以 SW 真值对齐开关
      try {
        await refreshSyncStatus()
      } catch {
        // refresh 失败仍提示；开关保持乐观值直至下次成功 refresh
      }
      const errMsg = t('settings_error_sync_prefs')
      triggerMicroConfirm('settings:switch:sync', 'error', {
        label: t('micro_confirm_update_failed'),
        labelIcon: 'circle_alert',
        announce: errMsg
      })
      showToastError(errMsg)
    } finally {
      savingSync.value = false
    }
  }

  async function handleRunIncrementalSync() {
    if (!signedIn.value || !syncEnabled.value || runningIncrementalSync.value) {
      return
    }
    runningIncrementalSync.value = true
    try {
      const response = await runIncrementalMemorySync()
      if (!response.ok) {
        // 代际失效：静默重拉上下文，不把裸错误码拼进 Toast
        if (response.error === 'generation_invalidated') {
          void loadSyncContext()
          void loadSyncRuntime()
          return
        }
        if (response.error) {
          // 裸 error 只进日志；用户面只显映射句（文案标准：真实但不裸露）
          logger.warn('Settings', '立即同步失败 detail 未拼进 Toast', {
            errorCode: response.errorCode,
            error: response.error
          })
        }
        if (response.error === 'media_timeout') {
          showToastError(t('settings_sync_media_timeout_background'))
        } else if (response.error?.startsWith('media_')) {
          showToastError(t('settings_sync_media_incomplete'))
        } else {
          // P2-06：云端恢复/同步丢脏行 — Toast 明示计数（不拼裸 error 串）
          const drop = parseSyncPullDropCount(response.error)
          if (drop) {
            showToastError(t('settings_error_sync_pull_rows_dropped', [String(drop.count)]))
          } else {
            showToastError(tAccountSyncError(response.errorCode))
          }
        }
        void loadSyncRuntime()
        return
      }
      // 0·0 说「已是最新」；有进出量只说「已同步」（计数留在日志/状态刷新，不进 Toast）
      const upToDate = response.pulled === 0 && response.pushed === 0
      showToastSuccess(upToDate ? t('settings_sync_now_up_to_date') : t('settings_sync_now_done'))
      await refreshSyncStatus()
    } catch {
      showToastError(
        readBrowserOnline()
          ? t('settings_error_sync_incremental')
          : t('settings_error_sync_incremental_offline')
      )
      void loadSyncRuntime()
    } finally {
      runningIncrementalSync.value = false
    }
  }

  /** 状态行 refresh icon：running 时无操作；否则等价立即同步。 */
  function handleSyncStatusRefreshClick() {
    if (syncIconSpinning.value) {
      return
    }
    void handleRunIncrementalSync()
  }

  /** 读 sync_runtime；首读失败不猜测值（known 保持 false）。 */
  async function loadSyncRuntime(): Promise<void> {
    const seq = ++syncRuntimeReadSeqCell.value
    try {
      const next = await getSyncRuntime()
      if (seq !== syncRuntimeReadSeqCell.value) {
        return
      }
      syncRuntime.value = next
      syncRuntimeKnown.value = true
    } catch (error) {
      // 未知态：文字位留空槽；过期读不改 known。须归因，禁止空 catch 漏全局。
      if (seq !== syncRuntimeReadSeqCell.value) {
        return
      }
      logger.warn('Settings', '读 sync_runtime 失败（保持未知态）', {
        errorName:
          error instanceof Error
            ? error.name
            : error && typeof error === 'object'
              ? 'Object'
              : typeof error
      })
    }
  }

  return {
    handleSyncToggle,
    handleRunIncrementalSync,
    handleSyncStatusRefreshClick,
    loadSyncRuntime
  }
}
