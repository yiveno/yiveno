/** 设置页域：退出登录弹窗与三分支（纯重构，零行为变化）。 */
import type { Ref } from 'vue'
import type { SubscriptionSnapshot } from '@/core/identity/subscription-snapshot'
import type { SyncRuntime } from '@/core/identity/sync-runtime'
import {
  assembleSignOutPreservationZip,
  signOutPreservationZipFilename
} from '@/application/capture/assemble-sign-out-preservation-export'
import {
  authSignOut,
  runIncrementalMemorySync,
  setSyncEnabled
} from '@/infrastructure/messaging/background-client'
import { tAccountSyncError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import {
  acquireSaveFilePickerHandle,
  triggerBinaryDownload,
  writeBytesToSaveFileHandle
} from '@/infrastructure/browser/save-binary-file'

type SettingsLoadState = 'loading' | 'ready' | 'error'
type SignOutBusyAction = 'clear' | 'anyway' | 'sync' | 'export'
type SettingsConfirmAction =
  | 'clear_local'
  | 'clear_recall_adaptation'
  | 'delete_cloud'
  | 'privacy_sync'
  | 'delete_dual_thread_contributed'
  | 'clear_behavior'

export type UseSettingsPageSignOutDeps = {
  signedIn: Ref<boolean>
  accountEmail: Ref<string>
  accountDisplayName: Ref<string>
  accountId: Ref<string | null>
  preferredName: Ref<string>
  syncEnabled: Ref<boolean>
  chromeBookmarkSyncEnabled: Ref<boolean>
  syncLocalCount: Ref<number>
  syncAccountOwnerCount: Ref<number>
  syncLocalProfileOwnerCount: Ref<number>
  syncRemoteCount: Ref<number>
  pendingPushCount: Ref<number>
  localSyncableCount: Ref<number>
  localProfileSyncableCount: Ref<number>
  bookmarkNoteCount: Ref<number>
  localOnlyPreferenceCount: Ref<number>
  pendingPreferenceCount: Ref<number>
  pendingBookmarkNoteCount: Ref<number>
  localProfilePreferenceCount: Ref<number>
  localProfileBookmarkNoteCount: Ref<number>
  pendingImageCount: Ref<number>
  imagePrivacyBlockedImageCount: Ref<number>
  localProfileImageCount: Ref<number>
  unpreservableImageCount: Ref<number>
  imagePrivacyNoticeAcked: Ref<boolean>
  readyImageCount: Ref<number>
  assetPreferenceMergeBlocked: Ref<boolean>
  pushDeadLetterCount: Ref<number>
  pushDeadLetterSampleId: Ref<string>
  hasClearableLocalResidue: Ref<boolean>
  syncRuntime: Ref<SyncRuntime | null>
  syncRuntimeKnown: Ref<boolean>
  subscriptionIsPro: Ref<boolean>
  subscriptionSnapshot: Ref<SubscriptionSnapshot | null>
  subscriptionKnown: Ref<boolean>
  openingSignOut: Ref<boolean>
  signOutError: Ref<string>
  signOutProgressLabel: Ref<string>
  signOutBusyAction: Ref<SignOutBusyAction | null>
  signOutExportAwaitingSaveConfirm: Ref<boolean>
  pendingSignOutAfterSyncEnable: Ref<boolean>
  signingOut: Ref<boolean>
  signOutDialogBusy: Ref<boolean>
  signOutDialogOpen: Ref<boolean>
  syncStatusKnown: Ref<boolean>
  syncStatusState: Ref<SettingsLoadState>
  exportWorking: Ref<boolean>
  privacyNoticeAcked: Ref<boolean>
  pendingSyncEnable: Ref<boolean | null>
  privacySyncEnablePrevious: Ref<boolean>
  confirmDialogError: Ref<string>
  privacySyncConsentChecked: Ref<boolean>
  confirmDialogAction: Ref<SettingsConfirmAction | null>
  loadSyncContext: () => Promise<void>
  refreshSyncStatus: (options?: { includeRemote?: boolean; forceRemote?: boolean }) => Promise<void>
  loadSubscriptionStatus: (options?: {
    forceRefresh?: boolean
    forceReason?:
      | 'user_explicit_retry'
      | 'post_checkout_return'
      | 'billing_portal_return'
      | 'sensitive_gate_check'
      | 'auth_401_recovery'
      | 'mutation_reconcile'
    reconcile?: boolean
  }) => Promise<void>
  loadSyncRuntime: () => Promise<void>
}

export type UseSettingsPageSignOutApi = {
  applySignedOutUiState: () => void
  openSignOutDialog: () => Promise<void>
  closeSignOutDialog: () => void
  confirmSignOutClear: (options?: { retainBusyAction?: boolean }) => Promise<void>
  confirmSignOutAnyway: () => Promise<void>
  runSignOutSyncThenClear: () => Promise<void>
  flushSyncThenClearForSignOut: () => Promise<void>
  runSignOutExportThenClear: () => Promise<void>
  confirmSignOutExportSaved: () => Promise<void>
  dismissSignOutExportSaveConfirm: () => void
}

export function useSettingsPageSignOut(
  deps: UseSettingsPageSignOutDeps
): UseSettingsPageSignOutApi {
  const {
    signedIn,
    accountEmail,
    accountDisplayName,
    accountId,
    preferredName,
    syncEnabled,
    chromeBookmarkSyncEnabled,
    syncLocalCount,
    syncAccountOwnerCount,
    syncLocalProfileOwnerCount,
    syncRemoteCount,
    pendingPushCount,
    localSyncableCount,
    localProfileSyncableCount,
    bookmarkNoteCount,
    localOnlyPreferenceCount,
    pendingPreferenceCount,
    pendingBookmarkNoteCount,
    localProfilePreferenceCount,
    localProfileBookmarkNoteCount,
    pendingImageCount,
    imagePrivacyBlockedImageCount,
    localProfileImageCount,
    unpreservableImageCount,
    imagePrivacyNoticeAcked,
    readyImageCount,
    assetPreferenceMergeBlocked,
    pushDeadLetterCount,
    pushDeadLetterSampleId,
    hasClearableLocalResidue,
    syncRuntime,
    syncRuntimeKnown,
    subscriptionIsPro,
    subscriptionSnapshot,
    subscriptionKnown,
    openingSignOut,
    signOutError,
    signOutProgressLabel,
    signOutBusyAction,
    signOutExportAwaitingSaveConfirm,
    pendingSignOutAfterSyncEnable,
    signingOut,
    signOutDialogBusy,
    signOutDialogOpen,
    syncStatusKnown,
    syncStatusState,
    exportWorking,
    privacyNoticeAcked,
    pendingSyncEnable,
    privacySyncEnablePrevious,
    confirmDialogError,
    privacySyncConsentChecked,
    confirmDialogAction,
    loadSyncContext,
    refreshSyncStatus,
    loadSubscriptionStatus,
    loadSyncRuntime
  } = deps

  /**
   * 打开退出弹窗的世代号：关闭时递增，作废进行中的取数，避免关后 settle 又改 busy 态。
   */
  let signOutOpenGeneration = 0

  /** 退出成功后清 UI 身份残留（头像/邮箱等）。 */
  function applySignedOutUiState(): void {
    signedIn.value = false
    accountEmail.value = ''
    accountDisplayName.value = ''
    accountId.value = null
    preferredName.value = ''
    syncEnabled.value = false
    chromeBookmarkSyncEnabled.value = false
    syncLocalCount.value = 0
    syncAccountOwnerCount.value = 0
    syncLocalProfileOwnerCount.value = 0
    syncRemoteCount.value = 0
    pendingPushCount.value = 0
    localSyncableCount.value = 0
    localProfileSyncableCount.value = 0
    bookmarkNoteCount.value = 0
    localOnlyPreferenceCount.value = 0
    pendingPreferenceCount.value = 0
    pendingBookmarkNoteCount.value = 0
    localProfilePreferenceCount.value = 0
    localProfileBookmarkNoteCount.value = 0
    pendingImageCount.value = 0
    imagePrivacyBlockedImageCount.value = 0
    localProfileImageCount.value = 0
    unpreservableImageCount.value = 0
    imagePrivacyNoticeAcked.value = false
    readyImageCount.value = 0
    assetPreferenceMergeBlocked.value = false
    pushDeadLetterCount.value = 0
    pushDeadLetterSampleId.value = ''
    hasClearableLocalResidue.value = false
    syncRuntime.value = { state: 'idle' }
    syncRuntimeKnown.value = true
    subscriptionIsPro.value = false
    subscriptionSnapshot.value = null
    subscriptionKnown.value = true
  }

  /**
   * 弹窗已关且无进行中操作时：账号区退出按钮 label / disabled 回到初始态。
   * 取消 / Esc / backdrop / 会话失效关窗等关闭路径统一收敛于此（不逐路径打补丁）。
   */
  function resetSignOutEntryIdle(): void {
    openingSignOut.value = false
    signOutError.value = ''
    signOutProgressLabel.value = ''
    signOutBusyAction.value = null
    signOutExportAwaitingSaveConfirm.value = false
    pendingSignOutAfterSyncEnable.value = false
  }

  async function openSignOutDialog() {
    signOutError.value = ''
    signOutProgressLabel.value = ''
    signOutBusyAction.value = null
    pendingSignOutAfterSyncEnable.value = false
    if (!signedIn.value) {
      return
    }
    // 打开中或退出中：防重复（须在首个 await 之前）
    if (openingSignOut.value || signingOut.value || signOutDialogBusy.value) {
      return
    }
    const generation = ++signOutOpenGeneration
    openingSignOut.value = true
    // 先开弹窗（loading 分支），取数期间禁用主操作；绝不猜测已同步
    signOutDialogOpen.value = true
    syncStatusKnown.value = false
    syncStatusState.value = 'loading'
    try {
      await loadSyncContext()
      // 关弹窗后取数完成：不得再改弹窗/ busy 态
      if (generation !== signOutOpenGeneration) {
        return
      }
      // loadSyncContext 后若已未登录（会话失效）→ 关弹窗并复位入口
      if (!signedIn.value) {
        signOutDialogOpen.value = false
        resetSignOutEntryIdle()
        return
      }
      // 等同步状态 settle（loadSyncContext 并行拉 sync；再强制 refresh 一次）
      if (!syncStatusKnown.value) {
        await refreshSyncStatus()
      }
      if (generation !== signOutOpenGeneration) {
        return
      }
      if (!subscriptionKnown.value) {
        await loadSubscriptionStatus()
      }
    } finally {
      // 仅本代仍有效时清 opening；若已 close 递增世代，入口已在复位点清过
      if (generation === signOutOpenGeneration) {
        openingSignOut.value = false
      }
    }
  }

  function closeSignOutDialog() {
    if (signingOut.value || signOutDialogBusy.value || exportWorking.value) {
      return
    }
    // 作废进行中的 openSignOutDialog 取数，再关窗并复位入口态
    signOutOpenGeneration += 1
    signOutDialogOpen.value = false
    resetSignOutEntryIdle()
  }

  /**
   * 清空本机后断开 session（用户主动退出唯一路径；失败可重试、幂等）。
   * @param retainBusyAction 同步/导出/仍然退出链路续清时保留触发钮单点，不改成 clear。
   */
  async function confirmSignOutClear(options?: { retainBusyAction?: boolean }): Promise<void> {
    if (signingOut.value || signOutDialogBusy.value) {
      return
    }
    if (!options?.retainBusyAction || !signOutBusyAction.value) {
      signOutBusyAction.value = 'clear'
    }
    signingOut.value = true
    signOutError.value = ''
    signOutProgressLabel.value = t('settings_account_signing_out')
    try {
      const response = await authSignOut('clear_local')
      if (!response.ok) {
        // 清空失败：保持已登录；明示未完成，禁止宣称资料完好
        signOutError.value = t('settings_sign_out_clear_incomplete')
        return
      }
      signOutDialogOpen.value = false
      signOutExportAwaitingSaveConfirm.value = false
      applySignedOutUiState()
      await refreshSyncStatus()
    } catch {
      signOutError.value = t('settings_sign_out_clear_incomplete')
    } finally {
      signingOut.value = false
      signOutProgressLabel.value = ''
      signOutBusyAction.value = null
    }
  }

  /** 仍然退出：跳过同步/导出，直接清空；busy 落在「仍然退出」钮。 */
  async function confirmSignOutAnyway(): Promise<void> {
    if (signingOut.value || signOutDialogBusy.value) {
      return
    }
    signOutBusyAction.value = 'anyway'
    await confirmSignOutClear({ retainBusyAction: true })
  }

  /**
   * 同步后退出：未开同步时先走隐私同意；同步失败不清空。
   * 成功且复查未同步为零后自动 clear_local。
   */
  async function runSignOutSyncThenClear(): Promise<void> {
    if (signingOut.value || signOutDialogBusy.value || !signedIn.value) {
      return
    }
    if (!subscriptionIsPro.value) {
      signOutError.value = t('settings_error_sync_pro_required')
      return
    }

    // 同步未开 → 复用既有隐私同意弹窗，不绕过
    if (!syncEnabled.value) {
      if (!privacyNoticeAcked.value) {
        pendingSignOutAfterSyncEnable.value = true
        pendingSyncEnable.value = true
        privacySyncEnablePrevious.value = syncEnabled.value
        confirmDialogError.value = ''
        privacySyncConsentChecked.value = false
        confirmDialogAction.value = 'privacy_sync'
        return
      }
      signOutBusyAction.value = 'sync'
      signOutDialogBusy.value = true
      signOutProgressLabel.value = t('settings_sign_out_syncing')
      signOutError.value = ''
      let enableOk = false
      try {
        const enabled = await setSyncEnabled(true)
        if (!enabled.ok) {
          if (enabled.error === 'generation_invalidated') {
            void loadSyncContext()
            void loadSyncRuntime()
            return
          }
          signOutError.value = tAccountSyncError(enabled.errorCode)
          return
        }
        syncEnabled.value = enabled.syncPrefs.enabled
        enableOk = true
      } catch {
        signOutError.value = t('settings_error_sync_prefs')
        return
      } finally {
        signOutDialogBusy.value = false
        if (!enableOk) {
          signOutProgressLabel.value = ''
          signOutBusyAction.value = null
        }
      }
      if (!enableOk) {
        return
      }
    }

    await flushSyncThenClearForSignOut()
  }

  /** 已开同步（或刚开启）后：增量同步 → 复查五类计数全零 → clear。 */
  async function flushSyncThenClearForSignOut(): Promise<void> {
    if (signingOut.value || signOutDialogBusy.value) {
      return
    }
    signOutBusyAction.value = 'sync'
    signOutDialogBusy.value = true
    signOutProgressLabel.value = t('settings_sign_out_syncing')
    signOutError.value = ''
    let okToClear = false
    try {
      const response = await runIncrementalMemorySync({ flushMediaUploadForSignOut: true })
      if (!response.ok) {
        if (response.error === 'generation_invalidated') {
          void loadSyncContext()
          void loadSyncRuntime()
          return
        }
        if (response.error === 'media_timeout') {
          signOutError.value = t('settings_sync_media_timeout_background')
        } else if (response.error?.startsWith('media_')) {
          signOutError.value = t('settings_sync_media_incomplete')
        } else {
          signOutError.value = tAccountSyncError(response.errorCode)
        }
        return
      }
      // 复查必须成功取到本机计数；失败则停留弹窗
      syncStatusKnown.value = false
      await refreshSyncStatus()
      if (!syncStatusKnown.value || syncStatusState.value === 'error') {
        signOutError.value = t('settings_sign_out_recheck_failed')
        return
      }
      // 复查须含 asset pending；任一非零不得清数据
      const stillUnpreserved =
        pendingPushCount.value > 0 ||
        pendingPreferenceCount.value > 0 ||
        pendingBookmarkNoteCount.value > 0 ||
        localProfileSyncableCount.value > 0 ||
        localProfilePreferenceCount.value > 0 ||
        localProfileBookmarkNoteCount.value > 0 ||
        pendingImageCount.value > 0 ||
        imagePrivacyBlockedImageCount.value > 0 ||
        localProfileImageCount.value > 0 ||
        unpreservableImageCount.value > 0
      if (stillUnpreserved) {
        signOutError.value = t('settings_sign_out_sync_failed')
        return
      }
      okToClear = true
    } catch {
      signOutError.value = t('settings_sign_out_sync_failed')
      return
    } finally {
      signOutDialogBusy.value = false
      if (!okToClear) {
        signOutProgressLabel.value = ''
        signOutBusyAction.value = null
      }
    }
    if (okToClear) {
      await confirmSignOutClear({ retainBusyAction: true })
    }
  }

  /** 导出后退出：先取保存 handle（保 user activation），再组装 zip 写入；取消/失败不清空。 */
  async function runSignOutExportThenClear(): Promise<void> {
    if (
      signingOut.value ||
      signOutDialogBusy.value ||
      exportWorking.value ||
      signOutExportAwaitingSaveConfirm.value
    ) {
      return
    }
    signOutBusyAction.value = 'export'
    exportWorking.value = true
    signOutProgressLabel.value = t('settings_sign_out_exporting')
    signOutError.value = ''
    let okToClear = false
    let awaitingSaveConfirm = false
    try {
      // 须在点击手势内先取 handle；大库组装不得抢在 picker 之前
      const filename = signOutPreservationZipFilename()
      const acquired = await acquireSaveFilePickerHandle({
        filename,
        mimeType: 'application/zip'
      })
      if (acquired.kind === 'cancelled') {
        signOutError.value = t('settings_sign_out_export_cancelled')
        return
      }
      if (acquired.kind === 'failed') {
        signOutError.value = t('settings_sign_out_export_failed')
        return
      }

      const packed = await assembleSignOutPreservationZip()

      if (acquired.kind === 'unavailable') {
        const downloadResult = triggerBinaryDownload({
          filename: packed.filename,
          bytes: packed.zipBytes,
          mimeType: 'application/zip'
        })
        if (downloadResult.kind === 'failed') {
          signOutError.value = t('settings_sign_out_export_failed')
          return
        }
        // 触发下载 ≠ 导出成功；等用户确认已保存
        signOutExportAwaitingSaveConfirm.value = true
        awaitingSaveConfirm = true
        signOutProgressLabel.value = ''
        return
      }

      const writeResult = await writeBytesToSaveFileHandle(acquired.handle, packed.zipBytes)
      if (writeResult.kind === 'cancelled') {
        signOutError.value = t('settings_sign_out_export_cancelled')
        return
      }
      if (writeResult.kind === 'failed') {
        signOutError.value = t('settings_sign_out_export_failed')
        return
      }
      // saved_via_picker：写完才继续清空
      okToClear = true
    } catch {
      signOutError.value = t('settings_sign_out_export_failed')
      return
    } finally {
      exportWorking.value = false
      if (!okToClear) {
        if (!awaitingSaveConfirm) {
          signOutProgressLabel.value = ''
          signOutBusyAction.value = null
        } else {
          // 等待「确认已保存」：释放 export busy，交由 clear 钮单点
          signOutBusyAction.value = null
        }
      }
    }
    if (okToClear) {
      await confirmSignOutClear({ retainBusyAction: true })
    }
  }

  /** 下载回退：用户确认已保存后继续清空。 */
  async function confirmSignOutExportSaved(): Promise<void> {
    if (!signOutExportAwaitingSaveConfirm.value || signingOut.value) {
      return
    }
    signOutExportAwaitingSaveConfirm.value = false
    signOutBusyAction.value = 'clear'
    await confirmSignOutClear({ retainBusyAction: true })
  }

  /** 下载回退：用户表示未保存 / 取消确认 → 停留弹窗、不清空。 */
  function dismissSignOutExportSaveConfirm(): void {
    if (signingOut.value) {
      return
    }
    signOutExportAwaitingSaveConfirm.value = false
    signOutError.value = t('settings_sign_out_export_cancelled')
  }

  return {
    applySignedOutUiState,
    openSignOutDialog,
    closeSignOutDialog,
    confirmSignOutClear,
    confirmSignOutAnyway,
    runSignOutSyncThenClear,
    flushSyncThenClearForSignOut,
    runSignOutExportThenClear,
    confirmSignOutExportSaved,
    dismissSignOutExportSaveConfirm
  }
}
