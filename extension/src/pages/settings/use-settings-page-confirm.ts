/** 设置页域：确认弹窗 / 删云 / 删账号 / 隐私同步同意（纯重构，零行为变化）。 */
import { computed, type ComputedRef, type Ref } from 'vue'
import {
  ackPrivacyNotice,
  deleteAccount,
  deleteCloudMemory,
  setSyncEnabled
} from '@/infrastructure/messaging/background-client'
import { tAccountSyncError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import type { AppIconName } from '@/ui/icons/icon-paths'

type SettingsConfirmAction =
  | 'clear_local'
  | 'clear_recall_adaptation'
  | 'delete_cloud'
  | 'privacy_sync'
  | 'delete_dual_thread_contributed'
  | 'clear_behavior'

export type UseSettingsPageConfirmDeps = {
  signedIn: Ref<boolean>
  signingOut: Ref<boolean>
  dataWorking: Ref<boolean>
  dataError: Ref<string>
  syncEnabled: Ref<boolean>
  privacyNoticeAcked: Ref<boolean>
  imagePrivacyNoticeAcked: Ref<boolean>
  savingSync: Ref<boolean>
  savingImagePrivacyAck: Ref<boolean>
  pendingSyncEnable: Ref<boolean | null>
  privacySyncEnablePrevious: Ref<boolean>
  privacySyncConsentChecked: Ref<boolean>
  pendingSignOutAfterSyncEnable: Ref<boolean>
  confirmDialogAction: Ref<SettingsConfirmAction | null>
  confirmDialogError: Ref<string>
  deleteAccountDialogOpen: Ref<boolean>
  accountEmail: Ref<string>
  accountDisplayName: Ref<string>
  dualThreadDeleteWorking: Ref<boolean>
  behaviorClearBusy: Ref<boolean>
  showToastSuccess: (message: string) => void
  showToastError: (message: string) => void
  refreshSyncStatus: () => Promise<void>
  loadSyncContext: () => Promise<void>
  loadSyncRuntime: () => Promise<void>
  bumpSyncEnabledWriteEpoch: () => void
  executeClearBehaviorHistory: () => Promise<boolean>
  executeDeleteDualThreadContributedSketches: () => Promise<boolean>
  flushSyncThenClearForSignOut: () => Promise<void>
  executeClearLocalMemory: () => Promise<boolean>
  executeClearLocalRecallAdaptation: () => Promise<boolean>
}

export type UseSettingsPageConfirmApi = {
  handleDeleteCloudMemory: () => void
  executeDeleteCloudMemory: () => Promise<boolean>
  openDeleteAccountDialog: () => void
  closeDeleteAccountDialog: () => void
  confirmDeleteAccount: () => Promise<void>
  confirmDialogOpen: ComputedRef<boolean>
  confirmDialogTitle: ComputedRef<string>
  confirmDialogBody: ComputedRef<string>
  confirmDialogTone: ComputedRef<'default' | 'danger'>
  /** 危险确认 icon；非 danger 为 null */
  confirmDialogIcon: ComputedRef<AppIconName | null>
  confirmDialogLoading: ComputedRef<boolean>
  confirmDialogConfirmDisabled: ComputedRef<boolean>
  closeConfirmDialog: () => void
  executePrivacySyncEnable: () => Promise<boolean>
  confirmImagePrivacySync: () => Promise<void>
  runConfirmDialog: () => Promise<void>
}

export function useSettingsPageConfirm(
  deps: UseSettingsPageConfirmDeps
): UseSettingsPageConfirmApi {
  const {
    signedIn,
    signingOut,
    dataWorking,
    dataError,
    syncEnabled,
    privacyNoticeAcked,
    imagePrivacyNoticeAcked,
    savingSync,
    savingImagePrivacyAck,
    pendingSyncEnable,
    privacySyncEnablePrevious,
    privacySyncConsentChecked,
    pendingSignOutAfterSyncEnable,
    confirmDialogAction,
    confirmDialogError,
    deleteAccountDialogOpen,
    accountEmail,
    accountDisplayName,
    dualThreadDeleteWorking,
    behaviorClearBusy,
    showToastSuccess,
    showToastError,
    refreshSyncStatus,
    loadSyncContext,
    loadSyncRuntime,
    bumpSyncEnabledWriteEpoch,
    executeClearBehaviorHistory,
    executeDeleteDualThreadContributedSketches,
    flushSyncThenClearForSignOut,
    executeClearLocalMemory,
    executeClearLocalRecallAdaptation
  } = deps

  function handleDeleteCloudMemory() {
    if (!signedIn.value || dataWorking.value) {
      return
    }
    confirmDialogError.value = ''
    confirmDialogAction.value = 'delete_cloud'
  }

  async function executeDeleteCloudMemory(): Promise<boolean> {
    dataWorking.value = true
    dataError.value = ''
    try {
      const response = await deleteCloudMemory()
      if (!response.ok) {
        confirmDialogError.value = tAccountSyncError(response.errorCode)
        return false
      }
      showToastSuccess(t('settings_privacy_delete_cloud_done', [String(response.deletedItems)]))
      syncEnabled.value = false
      await refreshSyncStatus()
      return true
    } catch {
      confirmDialogError.value = t('settings_error_cloud_delete')
      return false
    } finally {
      dataWorking.value = false
    }
  }

  /** 打开删除账号确认弹窗。 */
  function openDeleteAccountDialog() {
    if (!signedIn.value || dataWorking.value || signingOut.value) {
      return
    }
    dataError.value = ''
    deleteAccountDialogOpen.value = true
  }

  function closeDeleteAccountDialog() {
    if (dataWorking.value) {
      return
    }
    deleteAccountDialogOpen.value = false
  }

  /** 删除账号：云 + Auth + 本机账号桶 + 退登。 */
  async function confirmDeleteAccount() {
    if (!signedIn.value || dataWorking.value || signingOut.value) {
      return
    }

    dataWorking.value = true
    dataError.value = ''
    try {
      const response = await deleteAccount()
      if (!response.ok) {
        dataError.value = tAccountSyncError(response.errorCode)
        return
      }
      deleteAccountDialogOpen.value = false
      showToastSuccess(
        t('settings_privacy_delete_account_done', [
          String(response.deletedItems),
          String(response.clearedLocalCount)
        ])
      )
      signedIn.value = false
      accountEmail.value = ''
      accountDisplayName.value = ''
      syncEnabled.value = false
      privacyNoticeAcked.value = false
      await refreshSyncStatus()
    } catch {
      dataError.value = t('settings_error_account_delete')
    } finally {
      dataWorking.value = false
    }
  }

  const confirmDialogOpen = computed(() => confirmDialogAction.value !== null)

  const confirmDialogTitle = computed(() => {
    switch (confirmDialogAction.value) {
      case 'clear_local':
        return t('settings_data_clear_device')
      case 'clear_recall_adaptation':
        return t('settings_data_clear_recall_adaptation')
      case 'delete_cloud':
        return t('settings_privacy_delete_cloud')
      case 'privacy_sync':
        return t('settings_sync_toggle')
      case 'delete_dual_thread_contributed':
        return t('settings_dual_thread_delete_contributed')
      case 'clear_behavior':
        return t('settings_behavior_clear_title')
      default:
        return ''
    }
  })

  const confirmDialogBody = computed(() => {
    switch (confirmDialogAction.value) {
      case 'clear_local':
        return signedIn.value
          ? t('settings_data_clear_device_confirm_signed_in')
          : t('settings_data_clear_device_confirm')
      case 'clear_recall_adaptation':
        return t('settings_data_clear_recall_adaptation_confirm')
      case 'delete_cloud':
        return t('settings_privacy_delete_cloud_confirm')
      case 'privacy_sync':
        return t('settings_privacy_sync_confirm')
      case 'delete_dual_thread_contributed':
        return t('settings_dual_thread_delete_contributed_confirm')
      case 'clear_behavior':
        return t('settings_behavior_clear_confirm')
      default:
        return ''
    }
  })

  const confirmDialogTone = computed<'default' | 'danger'>(() => {
    const action = confirmDialogAction.value
    return action === 'clear_local' ||
      action === 'clear_recall_adaptation' ||
      action === 'delete_cloud' ||
      action === 'delete_dual_thread_contributed' ||
      action === 'clear_behavior'
      ? 'danger'
      : 'default'
  })

  /** 按动作选 icon：删资产 delete；抹记录 eraser；非 danger 无 icon */
  const confirmDialogIcon = computed<AppIconName | null>(() => {
    switch (confirmDialogAction.value) {
      case 'clear_recall_adaptation':
      case 'clear_behavior':
        return 'eraser'
      case 'clear_local':
      case 'delete_cloud':
      case 'delete_dual_thread_contributed':
        return 'delete'
      default:
        return null
    }
  })

  const confirmDialogLoading = computed(() => {
    switch (confirmDialogAction.value) {
      case 'clear_local':
      case 'clear_recall_adaptation':
      case 'delete_cloud':
        return dataWorking.value
      case 'privacy_sync':
        // 确认后立即关弹窗；进度改走开关禁用 + 状态行 icon，不在弹窗内 loading
        return false
      case 'delete_dual_thread_contributed':
        return dualThreadDeleteWorking.value
      case 'clear_behavior':
        return behaviorClearBusy.value
      default:
        return false
    }
  })

  /** privacy_sync 未勾选同意时禁用确认按钮；其它确认弹窗不限制 */
  const confirmDialogConfirmDisabled = computed(
    () => confirmDialogAction.value === 'privacy_sync' && !privacySyncConsentChecked.value
  )

  function closeConfirmDialog() {
    if (confirmDialogLoading.value) {
      return
    }
    confirmDialogAction.value = null
    confirmDialogError.value = ''
    pendingSyncEnable.value = null
    privacySyncConsentChecked.value = false
    pendingSignOutAfterSyncEnable.value = false
  }

  async function executePrivacySyncEnable(): Promise<boolean> {
    const nextValue = pendingSyncEnable.value
    if (nextValue === null) {
      return false
    }
    const continueSignOut = pendingSignOutAfterSyncEnable.value
    // 回滚基准=弹窗打开时捕获值，避免确认瞬间被晚到 refresh 污染
    const previous = privacySyncEnablePrevious.value

    savingSync.value = true
    try {
      const ack = await ackPrivacyNotice()
      if (!ack.ok) {
        // 弹窗已关：失败改 toast，不依赖弹窗内 error
        showToastError(tAccountSyncError(ack.errorCode))
        return false
      }
      privacyNoticeAcked.value = true
      imagePrivacyNoticeAcked.value = true

      // 确认后才乐观翻转并执行开启
      bumpSyncEnabledWriteEpoch()
      syncEnabled.value = nextValue
      const response = await setSyncEnabled(nextValue)
      if (!response.ok) {
        if (response.error === 'generation_invalidated') {
          // 代际失效：静默中止（pending 在 finally 清，避免旧同意链误触发退登）
          void loadSyncContext()
          void loadSyncRuntime()
          return true
        }
        bumpSyncEnabledWriteEpoch()
        syncEnabled.value = previous
        showToastError(tAccountSyncError(response.errorCode))
        return false
      }
      syncEnabled.value = response.syncPrefs.enabled
      await refreshSyncStatus()
      if (continueSignOut) {
        // 同意并开启后继续同步 + 退出（异步，不挡关确认弹窗）
        void flushSyncThenClearForSignOut()
      }
      return true
    } catch {
      try {
        await refreshSyncStatus()
      } catch {
        bumpSyncEnabledWriteEpoch()
        syncEnabled.value = previous
      }
      showToastError(t('settings_error_sync_prefs'))
      return false
    } finally {
      savingSync.value = false
      // 弹窗已先关：此处清 pending，避免失败后残留可误续跑
      pendingSyncEnable.value = null
      pendingSignOutAfterSyncEnable.value = false
    }
  }

  /** 同步区：仅补图片隐私 v7 确认（基础 v6 已有）；确认后立即踢图片上下行队列。 */
  async function confirmImagePrivacySync(): Promise<void> {
    if (!signedIn.value || !syncEnabled.value || savingImagePrivacyAck.value) {
      return
    }
    savingImagePrivacyAck.value = true
    try {
      const ack = await ackPrivacyNotice()
      if (!ack.ok) {
        showToastError(tAccountSyncError(ack.errorCode))
        return
      }
      privacyNoticeAcked.value = true
      imagePrivacyNoticeAcked.value = true
      try {
        await refreshSyncStatus()
      } catch {
        // ack 已落盘：重确认面应收起；计数晚到 refresh 补救
        void refreshSyncStatus()
      }
    } catch {
      showToastError(t('settings_error_privacy_ack'))
    } finally {
      savingImagePrivacyAck.value = false
    }
  }

  async function runConfirmDialog() {
    if (!confirmDialogAction.value || confirmDialogLoading.value) {
      return
    }
    // 第二道守卫：未勾选同意不得走 privacy_sync 开启路径
    if (confirmDialogAction.value === 'privacy_sync' && !privacySyncConsentChecked.value) {
      return
    }

    confirmDialogError.value = ''
    let ok = false
    switch (confirmDialogAction.value) {
      case 'clear_local':
        ok = await executeClearLocalMemory()
        break
      case 'clear_recall_adaptation':
        ok = await executeClearLocalRecallAdaptation()
        break
      case 'delete_cloud':
        ok = await executeDeleteCloudMemory()
        break
      case 'privacy_sync': {
        // 确认框只确认：立即关弹窗；ack + 开同步在后台继续（保留 pending 供 execute 读）
        confirmDialogAction.value = null
        privacySyncConsentChecked.value = false
        await executePrivacySyncEnable()
        // 已关弹窗；不再走 closeConfirmDialog（避免 loading 守卫与重复清场）
        return
      }
      case 'delete_dual_thread_contributed':
        ok = await executeDeleteDualThreadContributedSketches()
        break
      case 'clear_behavior':
        ok = await executeClearBehaviorHistory()
        break
      default:
        break
    }

    if (ok) {
      closeConfirmDialog()
    }
  }

  return {
    handleDeleteCloudMemory,
    executeDeleteCloudMemory,
    openDeleteAccountDialog,
    closeDeleteAccountDialog,
    confirmDeleteAccount,
    confirmDialogOpen,
    confirmDialogTitle,
    confirmDialogBody,
    confirmDialogTone,
    confirmDialogIcon,
    confirmDialogLoading,
    confirmDialogConfirmDisabled,
    closeConfirmDialog,
    executePrivacySyncEnable,
    confirmImagePrivacySync,
    runConfirmDialog
  }
}
