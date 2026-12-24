import type { SettingsPageState } from '@/pages/settings/use-settings-page-state'
/** 设置页域接线：account / sync / sign-out / data / confirm（纯重构）。 */
import { useSettingsPageAccount } from '@/pages/settings/use-settings-page-account'
import { useSettingsPageSignOut } from '@/pages/settings/use-settings-page-sign-out'
import { useSettingsPageData } from '@/pages/settings/use-settings-page-data'
import { useSettingsPageConfirm } from '@/pages/settings/use-settings-page-confirm'
import { useSettingsPageSyncStatus } from '@/pages/settings/use-settings-page-sync-status'
import { useSettingsPageSyncActions } from '@/pages/settings/use-settings-page-sync-actions'

export function useSettingsPageWireAccount(
  deps: Pick<
    SettingsPageState,
    | 'accountDeviceRenameDraft'
    | 'accountDeviceRenameError'
    | 'accountDeviceRenameId'
    | 'accountDevices'
    | 'accountDevicesBusyId'
    | 'accountDevicesError'
    | 'accountDevicesState'
    | 'accountDisplayName'
    | 'accountEmail'
    | 'accountId'
    | 'accountSectionState'
    | 'activeSection'
    | 'assetPreferenceMergeBlocked'
    | 'authContextReadSeqCell'
    | 'authStateKnown'
    | 'awaitingWebsiteReturn'
    | 'behaviorClearBusy'
    | 'bookmarkNoteCount'
    | 'bumpSyncEnabledWriteEpoch'
    | 'chromeBookmarkSyncEnabled'
    | 'confirmDialogAction'
    | 'confirmDialogError'
    | 'dataError'
    | 'dataWorking'
    | 'deleteAccountDialogOpen'
    | 'dualThreadDeleteWorking'
    | 'exportWorking'
    | 'hasClearableLocalResidue'
    | 'hasInstallTrialToken'
    | 'imagePrivacyBlockedImageCount'
    | 'imagePrivacyNoticeAcked'
    | 'lastAuthContextFetchedAtMsCell'
    | 'lastRemoteSyncFetchedAtMsCell'
    | 'lastVisibilitySyncAttemptAtMsCell'
    | 'localOnlyPreferenceCount'
    | 'localProfileBookmarkNoteCount'
    | 'localProfileImageCount'
    | 'localProfilePreferenceCount'
    | 'localProfileSyncableCount'
    | 'localSyncableCount'
    | 'managePlanBusy'
    | 'managePlanError'
    | 'markAwaitingWebsiteReturn'
    | 'mediaUsageBlobCount'
    | 'mediaUsageClearWorking'
    | 'mediaUsageOverSoftQuota'
    | 'mediaUsageSoftQuotaBytes'
    | 'mediaUsageState'
    | 'mediaUsageTotalBytes'
    | 'openingSignOut'
    | 'pendingBookmarkNoteCount'
    | 'pendingImageCount'
    | 'pendingPreferenceCount'
    | 'pendingPushCount'
    | 'pendingRevokeDevice'
    | 'pendingSignOutAfterSyncEnable'
    | 'pendingSyncEnable'
    | 'preferredName'
    | 'preferredNameDraft'
    | 'preferredNameEditing'
    | 'preferredNameError'
    | 'preferredNameInputRef'
    | 'privacyNoticeAcked'
    | 'privacySyncConsentChecked'
    | 'privacySyncEnablePrevious'
    | 'pushDeadLetterCount'
    | 'readyImageCount'
    | 'refreshLoginMigrationGate'
    | 'restoreFileInputRef'
    | 'restoreWorking'
    | 'revokeDeviceDialogOpen'
    | 'runningIncrementalSync'
    | 'savingImagePrivacyAck'
    | 'savingPreferredName'
    | 'savingSync'
    | 'signOutBusyAction'
    | 'signOutDialogBusy'
    | 'signOutDialogOpen'
    | 'signOutError'
    | 'signOutExportAwaitingSaveConfirm'
    | 'signOutProgressLabel'
    | 'signedIn'
    | 'signingOut'
    | 'subscriptionIsPro'
    | 'subscriptionKnown'
    | 'subscriptionSnapshot'
    | 'subscriptionState'
    | 'syncAccountOwnerCount'
    | 'syncEnabled'
    | 'syncEnabledWriteEpochCell'
    | 'syncLocalCount'
    | 'syncLocalProfileOwnerCount'
    | 'syncRemoteCount'
    | 'syncRuntime'
    | 'syncRuntimeKnown'
    | 'syncRuntimeReadSeqCell'
    | 'syncRuntimeStaleTick'
    | 'syncRuntimeStaleTimerCell'
    | 'syncStatusError'
    | 'syncStatusKnown'
    | 'syncStatusReadSeqCell'
    | 'syncStatusState'
    | 'unpreservableImageCount'
  > & {
    executeClearBehaviorHistory: () => Promise<boolean>
    executeDeleteDualThreadContributedSketches: () => Promise<boolean>
    loadChromeBookmarkImportStatus: () => Promise<void>
    loadHostedQuota: () => Promise<void>
    loadVaultInventoryCounts: () => Promise<void>
    refreshCommandsIfReturnedFromShortcuts: () => void
    showToastError: (message: string) => void
    showToastSuccess: (message: string) => void
    syncIconSpinning: import('vue').ComputedRef<boolean>
  }
) {
  const {
    accountDeviceRenameDraft,
    accountDeviceRenameError,
    accountDeviceRenameId,
    accountDevices,
    accountDevicesBusyId,
    accountDevicesError,
    accountDevicesState,
    accountDisplayName,
    accountEmail,
    accountId,
    accountSectionState,
    activeSection,
    assetPreferenceMergeBlocked,
    authContextReadSeqCell,
    authStateKnown,
    awaitingWebsiteReturn,
    behaviorClearBusy,
    bookmarkNoteCount,
    bumpSyncEnabledWriteEpoch,
    chromeBookmarkSyncEnabled,
    confirmDialogAction,
    confirmDialogError,
    dataError,
    dataWorking,
    deleteAccountDialogOpen,
    dualThreadDeleteWorking,
    executeClearBehaviorHistory,
    executeDeleteDualThreadContributedSketches,
    exportWorking,
    hasClearableLocalResidue,
    hasInstallTrialToken,
    imagePrivacyBlockedImageCount,
    imagePrivacyNoticeAcked,
    lastAuthContextFetchedAtMsCell,
    lastRemoteSyncFetchedAtMsCell,
    lastVisibilitySyncAttemptAtMsCell,
    loadChromeBookmarkImportStatus,
    loadHostedQuota,
    loadVaultInventoryCounts,
    localOnlyPreferenceCount,
    localProfileBookmarkNoteCount,
    localProfileImageCount,
    localProfilePreferenceCount,
    localProfileSyncableCount,
    localSyncableCount,
    managePlanBusy,
    managePlanError,
    markAwaitingWebsiteReturn,
    mediaUsageBlobCount,
    mediaUsageClearWorking,
    mediaUsageOverSoftQuota,
    mediaUsageSoftQuotaBytes,
    mediaUsageState,
    mediaUsageTotalBytes,
    openingSignOut,
    pendingBookmarkNoteCount,
    pendingImageCount,
    pendingPreferenceCount,
    pendingPushCount,
    pendingRevokeDevice,
    pendingSignOutAfterSyncEnable,
    pendingSyncEnable,
    preferredName,
    preferredNameDraft,
    preferredNameEditing,
    preferredNameError,
    preferredNameInputRef,
    privacyNoticeAcked,
    privacySyncConsentChecked,
    privacySyncEnablePrevious,
    pushDeadLetterCount,
    readyImageCount,
    refreshCommandsIfReturnedFromShortcuts,
    refreshLoginMigrationGate,
    restoreFileInputRef,
    restoreWorking,
    revokeDeviceDialogOpen,
    runningIncrementalSync,
    savingImagePrivacyAck,
    savingPreferredName,
    savingSync,
    showToastError,
    showToastSuccess,
    signOutBusyAction,
    signOutDialogBusy,
    signOutDialogOpen,
    signOutError,
    signOutExportAwaitingSaveConfirm,
    signOutProgressLabel,
    signedIn,
    signingOut,
    subscriptionIsPro,
    subscriptionKnown,
    subscriptionSnapshot,
    subscriptionState,
    syncAccountOwnerCount,
    syncEnabled,
    syncEnabledWriteEpochCell,
    syncIconSpinning,
    syncLocalCount,
    syncLocalProfileOwnerCount,
    syncRemoteCount,
    syncRuntime,
    syncRuntimeKnown,
    syncRuntimeReadSeqCell,
    syncRuntimeStaleTick,
    syncRuntimeStaleTimerCell,
    syncStatusError,
    syncStatusKnown,
    syncStatusReadSeqCell,
    syncStatusState,
    unpreservableImageCount
  } = deps

  const loadSyncContextCell: {
    value: (options?: {
      forceSubscription?: boolean
      forceAuthContext?: boolean
      subscriptionForceReason?:
        'user_explicit_retry' | 'post_checkout_return' | 'billing_portal_return'
      subscriptionReconcile?: boolean
    }) => Promise<void>
  } = { value: async () => {} }

  const {
    loadAccountDevices,
    startRenameAccountDevice,
    cancelRenameAccountDevice,
    preferredNameEditable,
    loadPreferredName,
    startEditPreferredName,
    cancelEditPreferredName,
    savePreferredName,
    onPreferredNameBlur,
    onPreferredNameKeydown,
    onPreferredNameDraftInput,
    saveRenameAccountDevice,
    openRevokeDeviceDialog,
    closeRevokeDeviceDialog,
    confirmRevokeAccountDevice,
    openManagePlanPortal,
    loadSubscriptionStatus
  } = useSettingsPageAccount({
    activeSection,
    signedIn,
    accountDevices,
    accountDevicesState,
    accountDevicesError,
    accountDevicesBusyId,
    accountDeviceRenameId,
    accountDeviceRenameDraft,
    accountDeviceRenameError,
    pendingRevokeDevice,
    revokeDeviceDialogOpen,
    preferredName,
    preferredNameDraft,
    preferredNameError,
    preferredNameEditing,
    savingPreferredName,
    preferredNameInputRef,
    managePlanBusy,
    managePlanError,
    subscriptionState,
    subscriptionSnapshot,
    subscriptionIsPro,
    subscriptionKnown,
    showToastError,
    markAwaitingWebsiteReturn,
    loadSyncContext: () => loadSyncContextCell.value()
  })

  const loadSyncRuntimeCell: { value: () => Promise<void> } = {
    value: async () => {}
  }

  const {
    refreshSyncStatus,
    loadSyncContext,
    refreshSyncContextOnVisible,
    handleDocumentVisibilityChange
  } = useSettingsPageSyncStatus({
    activeSection,
    signedIn,
    authStateKnown,
    accountEmail,
    accountDisplayName,
    accountId,
    hasInstallTrialToken,
    preferredName,
    syncEnabled,
    savingSync,
    syncStatusState,
    syncStatusError,
    syncStatusKnown,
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
    readyImageCount,
    assetPreferenceMergeBlocked,
    pushDeadLetterCount,
    hasClearableLocalResidue,
    privacyNoticeAcked,
    imagePrivacyNoticeAcked,
    accountSectionState,
    accountDevices,
    accountDevicesState,
    accountDevicesError,
    subscriptionSnapshot,
    awaitingWebsiteReturn,
    syncRuntime,
    syncRuntimeStaleTick,
    syncRuntimeStaleTimerCell,
    syncStatusReadSeqCell,
    authContextReadSeqCell,
    lastRemoteSyncFetchedAtMsCell,
    lastAuthContextFetchedAtMsCell,
    lastVisibilitySyncAttemptAtMsCell,
    syncEnabledWriteEpochCell,
    showToastError,
    loadAccountDevices,
    loadPreferredName,
    loadSubscriptionStatus,
    loadHostedQuota,
    loadVaultInventoryCounts,
    loadChromeBookmarkImportStatus,
    refreshCommandsIfReturnedFromShortcuts,
    loadSyncRuntime: () => loadSyncRuntimeCell.value(),
    refreshLoginMigrationGate
  })
  loadSyncContextCell.value = loadSyncContext

  const {
    handleSyncToggle,
    handleRunIncrementalSync,
    handleSyncStatusRefreshClick,
    loadSyncRuntime
  } = useSettingsPageSyncActions({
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
  })
  loadSyncRuntimeCell.value = loadSyncRuntime

  const {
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
  } = useSettingsPageSignOut({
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
  })

  const {
    handleExportLocalMemory,
    loadMemoryMediaUsage,
    handleClearPagePreviewCache,
    handlePickRestoreBackupFile,
    handleRestoreBackupFileSelected,
    handleClearLocalMemory,
    handleClearLocalRecallAdaptation,
    executeClearLocalMemory,
    executeClearLocalRecallAdaptation
  } = useSettingsPageData({
    signedIn,
    signingOut,
    dataWorking,
    syncEnabled,
    chromeBookmarkSyncEnabled,
    confirmDialogAction,
    confirmDialogError,
    exportWorking,
    restoreWorking,
    mediaUsageTotalBytes,
    mediaUsageBlobCount,
    mediaUsageSoftQuotaBytes,
    mediaUsageOverSoftQuota,
    mediaUsageState,
    mediaUsageClearWorking,
    restoreFileInputRef,
    showToastSuccess,
    showToastError,
    refreshSyncStatus,
    applySignedOutUiState
  })

  const {
    handleDeleteCloudMemory,
    executeDeleteCloudMemory,
    openDeleteAccountDialog,
    closeDeleteAccountDialog,
    confirmDeleteAccount,
    confirmDialogOpen,
    confirmDialogTitle,
    confirmDialogBody,
    confirmDialogTone,
    confirmDialogLoading,
    confirmDialogConfirmDisabled,
    closeConfirmDialog,
    executePrivacySyncEnable,
    confirmImagePrivacySync,
    runConfirmDialog
  } = useSettingsPageConfirm({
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
  })

  /** 取消登录态 / 官网 UI 桥 / 称呼信封 storage 订阅。 */

  return {
    loadAccountDevices,
    startRenameAccountDevice,
    cancelRenameAccountDevice,
    preferredNameEditable,
    loadPreferredName,
    startEditPreferredName,
    cancelEditPreferredName,
    savePreferredName,
    onPreferredNameBlur,
    onPreferredNameKeydown,
    onPreferredNameDraftInput,
    saveRenameAccountDevice,
    openRevokeDeviceDialog,
    closeRevokeDeviceDialog,
    confirmRevokeAccountDevice,
    openManagePlanPortal,
    loadSubscriptionStatus,
    refreshSyncStatus,
    loadSyncContext,
    refreshSyncContextOnVisible,
    handleDocumentVisibilityChange,
    handleSyncToggle,
    handleRunIncrementalSync,
    handleSyncStatusRefreshClick,
    loadSyncRuntime,
    applySignedOutUiState,
    openSignOutDialog,
    closeSignOutDialog,
    confirmSignOutClear,
    confirmSignOutAnyway,
    runSignOutSyncThenClear,
    flushSyncThenClearForSignOut,
    runSignOutExportThenClear,
    confirmSignOutExportSaved,
    dismissSignOutExportSaveConfirm,
    handleExportLocalMemory,
    loadMemoryMediaUsage,
    handleClearPagePreviewCache,
    handlePickRestoreBackupFile,
    handleRestoreBackupFileSelected,
    handleClearLocalMemory,
    handleClearLocalRecallAdaptation,
    executeClearLocalMemory,
    executeClearLocalRecallAdaptation,
    handleDeleteCloudMemory,
    executeDeleteCloudMemory,
    openDeleteAccountDialog,
    closeDeleteAccountDialog,
    confirmDeleteAccount,
    confirmDialogOpen,
    confirmDialogTitle,
    confirmDialogBody,
    confirmDialogTone,
    confirmDialogLoading,
    confirmDialogConfirmDisabled,
    closeConfirmDialog,
    executePrivacySyncEnable,
    confirmImagePrivacySync,
    runConfirmDialog
  }
}
