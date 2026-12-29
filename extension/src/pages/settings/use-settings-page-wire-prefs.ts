/** 设置页域接线：commands / selection / voice / inventory / bookmark / AI / locale / quota / sync 视图（纯重构）。 */
import { computed, watch } from 'vue'
import { logger } from '@/infrastructure/logging/logger'
import { fetchUserSettings } from '@/infrastructure/messaging/background-client'
import { tSettingsError } from '@/infrastructure/i18n/background-error'
import { readContentExtractOwnerScanStatus } from '@/infrastructure/storage/content-extract-owner-scan-status-storage'
import { deriveSelectionToolbarEnabled } from '@/core/settings/selection-toolbar-actions'
import {
  advanceSyncProgressCountedLatch,
  isSyncIconSpinning,
  isSyncRuntimeRunningFresh,
  resolveSyncProgressPresentation,
  resolveSyncStatusView,
  type SyncProgressCountedLatch
} from '@/core/identity/sync-status-view'
import { formatLocalizedDateTime } from '@/infrastructure/i18n/format-vault-saved-at'
import { useSettingsPageSelection } from '@/pages/settings/use-settings-page-selection'
import { useSettingsPageVoice } from '@/pages/settings/use-settings-page-voice'
import { useSettingsPageLocale } from '@/pages/settings/use-settings-page-locale'
import { useSettingsPageAi } from '@/pages/settings/use-settings-page-ai'
import { useSettingsPageBookmark } from '@/pages/settings/use-settings-page-bookmark'
import { useSettingsPageInventory } from '@/pages/settings/use-settings-page-inventory'
import { useSettingsPageQuota } from '@/pages/settings/use-settings-page-quota'
import { useSettingsPageCommands } from '@/pages/settings/use-settings-page-commands'
import type { SettingsPageState } from '@/pages/settings/use-settings-page-state'

export function useSettingsPageWirePrefs(
  deps: Pick<
    SettingsPageState,
    | 'accentPreference'
    | 'interfaceAnimationPreference'
    | 'activeSection'
    | 'aiFeaturesEnabled'
    | 'awaitingShortcutsReturn'
    | 'behaviorClearBusy'
    | 'behaviorClearDone'
    | 'behaviorClearDoneTimerCell'
    | 'behaviorHistoryEnabled'
    | 'behaviorHistoryIntent'
    | 'behaviorHistoryPermissionGranted'
    | 'behaviorHistoryStatsCount'
    | 'behaviorImportBusy'
    | 'behaviorImportListeningCell'
    | 'behaviorImportState'
    | 'bookmarkImportListeningCell'
    | 'bookmarkInventoryCount'
    | 'captureEchoEnabled'
    | 'chromeBookmarkImportErrorCode'
    | 'chromeBookmarkImportQueryFailed'
    | 'chromeBookmarkImportState'
    | 'chromeBookmarkSyncEnabled'
    | 'colorModePreference'
    | 'commands'
    | 'commandsError'
    | 'commandsState'
    | 'confirmDialogAction'
    | 'confirmDialogError'
    | 'contentExtractBeyondScanCapVisible'
    | 'contentExtractEnabled'
    | 'dataError'
    | 'dualThreadContributeAggregatesEnabled'
    | 'dualThreadDeleteError'
    | 'dualThreadDeleteWorking'
    | 'dualThreadLearningError'
    | 'dualThreadLearningLoading'
    | 'dualThreadLearningSketch'
    | 'dualThreadLocalLearningEnabled'
    | 'dualThreadUploadState'
    | 'excerptInventoryCount'
    | 'hasInstallTrialToken'
    | 'hostedQuotaDailyLimit'
    | 'hostedQuotaDailyUsed'
    | 'hostedQuotaError'
    | 'hostedQuotaLimit'
    | 'hostedQuotaLoading'
    | 'hostedQuotaResetsAt'
    | 'hostedQuotaState'
    | 'hostedQuotaText'
    | 'hostedQuotaUsed'
    | 'linkStatusSweepEnabled'
    | 'mcpReadOnlyEnabled'
    | 'openShortcutsError'
    | 'openingShortcuts'
    | 'recallOutcomePairSoftAdjustEnabled'
    | 'runningIncrementalSync'
    | 'savingAccent'
    | 'savingInterfaceAnimation'
    | 'savingAiFeatures'
    | 'savingBehaviorHistory'
    | 'savingCaptureEcho'
    | 'savingChromeBookmarkSync'
    | 'savingColorMode'
    | 'savingContentExtract'
    | 'savingDualThreadContribute'
    | 'savingDualThreadLocalLearning'
    | 'savingLinkStatusSweep'
    | 'savingMcpReadOnly'
    | 'savingRecallOutcomeSoftAdjust'
    | 'savingSelectionToolbar'
    | 'savingSelectionToolbarActions'
    | 'savingSelectionAutoTitle'
    | 'savingSync'
    | 'savingUiLocale'
    | 'savingVoiceRecallOpen'
    | 'savingVoiceResultNotification'
    | 'selectionToolbarActions'
    | 'selectionToolbarEnabled'
    | 'selectionAutoTitleEnabled'
    | 'settingsError'
    | 'settingsState'
    | 'signedIn'
    | 'syncEnabled'
    | 'syncRuntime'
    | 'syncRuntimeKnown'
    | 'syncRuntimeStaleTick'
    | 'trialEmbedLimit'
    | 'trialEmbedRemaining'
    | 'trialLlmLimit'
    | 'trialLlmRemaining'
    | 'trialLlmUsed'
    | 'uiLocalePreference'
    | 'vaultInventoryError'
    | 'vaultInventoryState'
    | 'voiceRecallOpenEnabled'
    | 'voiceResultNotificationEnabled'
  > & {
    showToastSuccess: (message: string) => void
    t: typeof import('@/infrastructure/i18n/t').t
  }
) {
  const {
    accentPreference,
    interfaceAnimationPreference,
    activeSection,
    aiFeaturesEnabled,
    awaitingShortcutsReturn,
    behaviorClearBusy,
    behaviorClearDone,
    behaviorClearDoneTimerCell,
    behaviorHistoryEnabled,
    behaviorHistoryIntent,
    behaviorHistoryPermissionGranted,
    behaviorHistoryStatsCount,
    behaviorImportBusy,
    behaviorImportListeningCell,
    behaviorImportState,
    bookmarkImportListeningCell,
    bookmarkInventoryCount,
    captureEchoEnabled,
    chromeBookmarkImportErrorCode,
    chromeBookmarkImportQueryFailed,
    chromeBookmarkImportState,
    chromeBookmarkSyncEnabled,
    colorModePreference,
    commands,
    commandsError,
    commandsState,
    confirmDialogAction,
    confirmDialogError,
    contentExtractBeyondScanCapVisible,
    contentExtractEnabled,
    dataError,
    dualThreadContributeAggregatesEnabled,
    dualThreadDeleteError,
    dualThreadDeleteWorking,
    dualThreadLearningError,
    dualThreadLearningLoading,
    dualThreadLearningSketch,
    dualThreadLocalLearningEnabled,
    dualThreadUploadState,
    excerptInventoryCount,
    hasInstallTrialToken,
    hostedQuotaDailyLimit,
    hostedQuotaDailyUsed,
    hostedQuotaError,
    hostedQuotaLimit,
    hostedQuotaLoading,
    hostedQuotaResetsAt,
    hostedQuotaState,
    hostedQuotaText,
    hostedQuotaUsed,
    linkStatusSweepEnabled,
    mcpReadOnlyEnabled,
    openShortcutsError,
    openingShortcuts,
    recallOutcomePairSoftAdjustEnabled,
    runningIncrementalSync,
    savingAccent,
    savingInterfaceAnimation,
    savingAiFeatures,
    savingBehaviorHistory,
    savingCaptureEcho,
    savingChromeBookmarkSync,
    savingColorMode,
    savingContentExtract,
    savingDualThreadContribute,
    savingDualThreadLocalLearning,
    savingLinkStatusSweep,
    savingMcpReadOnly,
    savingRecallOutcomeSoftAdjust,
    savingSelectionToolbar,
    savingSelectionToolbarActions,
    savingSelectionAutoTitle,
    savingSync,
    savingUiLocale,
    savingVoiceRecallOpen,
    savingVoiceResultNotification,
    selectionToolbarActions,
    selectionToolbarEnabled,
    selectionAutoTitleEnabled,
    settingsError,
    settingsState,
    showToastSuccess,
    signedIn,
    syncEnabled,
    syncRuntime,
    syncRuntimeKnown,
    syncRuntimeStaleTick,
    t,
    trialEmbedLimit,
    trialEmbedRemaining,
    trialLlmLimit,
    trialLlmRemaining,
    trialLlmUsed,
    uiLocalePreference,
    vaultInventoryError,
    vaultInventoryState,
    voiceRecallOpenEnabled,
    voiceResultNotificationEnabled
  } = deps

  const { loadCommands, refreshCommandsIfReturnedFromShortcuts, handleOpenShortcutsPage } =
    useSettingsPageCommands({
      commands,
      commandsState,
      commandsError,
      awaitingShortcutsReturn,
      openingShortcuts,
      openShortcutsError
    })

  const {
    copySelectionToolbarActionsFromResponse,
    selectionToolbarActionsDisabled,
    selectionAutoTitleToggleDisabled,
    handleSelectionToolbarActionVisibility,
    handleSelectionToolbarActionToggle,
    handleSelectionToolbarActionsReorder,
    handleSelectionAutoTitleToggle
  } = useSettingsPageSelection({
    selectionToolbarActions,
    selectionToolbarEnabled,
    selectionAutoTitleEnabled,
    savingSelectionToolbar,
    savingSelectionToolbarActions,
    savingSelectionAutoTitle,
    settingsState,
    settingsError
  })

  async function loadUserSettings() {
    settingsState.value = 'loading'
    settingsError.value = ''

    try {
      const response = await fetchUserSettings()
      if (!response.ok) {
        settingsState.value = 'error'
        // 分发层失败码非 Settings 码，不能走 tSettingsError（会得到 undefined）
        const code = response.errorCode as string
        if (
          code === 'MESSAGE_HANDLER_FAILED' ||
          code === 'MESSAGE_NO_RESPONSE' ||
          code === 'MESSAGE_SEND_FAILED' ||
          code === 'MESSAGE_DISPATCH_FAILED'
        ) {
          logger.warn('Settings', '读取设置消息分发失败', {
            error: 'error' in response ? response.error : undefined
          })
          settingsError.value = t('settings_error_load')
        } else {
          settingsError.value = tSettingsError(response.errorCode)
        }
        return
      }

      selectionToolbarActions.value = copySelectionToolbarActionsFromResponse(
        response.settings.selectionToolbarActions
      )
      selectionToolbarEnabled.value = deriveSelectionToolbarEnabled(selectionToolbarActions.value)
      selectionAutoTitleEnabled.value = response.settings.selectionAutoTitleEnabled
      voiceRecallOpenEnabled.value = response.settings.voiceRecallOpenEnabled
      captureEchoEnabled.value = response.settings.captureEchoEnabled
      voiceResultNotificationEnabled.value = response.settings.voiceResultNotificationEnabled
      chromeBookmarkSyncEnabled.value = response.settings.chromeBookmarkSyncEnabled
      aiFeaturesEnabled.value = response.settings.aiFeaturesEnabled
      contentExtractEnabled.value = response.settings.contentExtractEnabled
      linkStatusSweepEnabled.value = response.settings.linkStatusSweepEnabled
      mcpReadOnlyEnabled.value = response.settings.mcpReadOnlyEnabled
      recallOutcomePairSoftAdjustEnabled.value =
        response.settings.recallOutcomePairSoftAdjustEnabled
      dualThreadLocalLearningEnabled.value = response.settings.dualThreadLocalLearningEnabled
      dualThreadContributeAggregatesEnabled.value =
        response.settings.dualThreadContributeAggregatesEnabled
      uiLocalePreference.value = response.settings.uiLocalePreference
      colorModePreference.value = response.settings.colorModePreference
      accentPreference.value = response.settings.accentPreference
      interfaceAnimationPreference.value = response.settings.interfaceAnimationPreference
      settingsState.value = 'ready'
      void refreshBehaviorImportStatus()
      void refreshContentExtractOwnerScanStatus()
      if (activeSection.value === 'privacy') {
        void loadDualThreadLearningStatus()
      }
    } catch (error) {
      settingsState.value = 'error'
      logger.warn('Settings', '设置页加载抛错', {
        error: error instanceof Error ? error.message : String(error)
      })
      settingsError.value = t('settings_error_load')
    }
  }

  /** 读取内容提炼跨 5000 窗扫描状态（有则 Settings AI 区可见提示）。 */
  async function refreshContentExtractOwnerScanStatus(): Promise<void> {
    try {
      const status = await readContentExtractOwnerScanStatus()
      contentExtractBeyondScanCapVisible.value = status != null
    } catch {
      contentExtractBeyondScanCapVisible.value = false
    }
  }

  const {
    handleVoiceRecallOpenToggle,
    handleCaptureEchoToggle,
    handleVoiceResultNotificationToggle
  } = useSettingsPageVoice({
    voiceRecallOpenEnabled,
    savingVoiceRecallOpen,
    captureEchoEnabled,
    savingCaptureEcho,
    voiceResultNotificationEnabled,
    savingVoiceResultNotification,
    settingsError
  })

  const {
    loadVaultInventoryCounts,
    loadChromeBookmarkImportStatus,
    chromeBookmarkImportStatusKind,
    chromeBookmarkImportStatusCopy,
    chromeBookmarkImportProgressValue,
    startBookmarkImportListening,
    stopBookmarkImportListening
  } = useSettingsPageInventory({
    bookmarkInventoryCount,
    excerptInventoryCount,
    vaultInventoryState,
    vaultInventoryError,
    chromeBookmarkImportState,
    chromeBookmarkImportQueryFailed,
    chromeBookmarkImportErrorCode,
    bookmarkImportListeningCell
  })

  const {
    handleChromeBookmarkSyncToggle,
    stopBehaviorImportListening,
    refreshBehaviorImportStatus,
    behaviorImportStatusCopy,
    showBehaviorImportProgress,
    handleBehaviorHistoryToggle,
    handleClearBehaviorHistory,
    executeClearBehaviorHistory
  } = useSettingsPageBookmark({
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
  })

  /** 使用情况金库「上次同步」：与状态行同一 lastCompletedAt。 */
  const syncLastCompletedAtLabel = computed(() => {
    const raw = syncRuntime.value?.lastCompletedAt
    if (!raw) {
      return null
    }
    const label = formatLocalizedDateTime(raw)
    return label || null
  })

  const {
    handleAiFeaturesToggle,
    handleContentExtractToggle,
    handleLinkStatusSweepToggle,
    handleRecallOutcomePairSoftAdjustToggle,
    handleMcpReadOnlyToggle,
    loadDualThreadLearningStatus,
    handleDualThreadLocalLearningToggle,
    handleDualThreadContributeToggle,
    handleDeleteDualThreadContributedSketches,
    executeDeleteDualThreadContributedSketches,
    dualThreadContributeDisabled,
    dualThreadContributeGateText,
    dualThreadLastContributionText,
    dualThreadLearningHasAttributions
  } = useSettingsPageAi({
    aiFeaturesEnabled,
    savingAiFeatures,
    contentExtractEnabled,
    savingContentExtract,
    linkStatusSweepEnabled,
    savingLinkStatusSweep,
    recallOutcomePairSoftAdjustEnabled,
    savingRecallOutcomeSoftAdjust,
    mcpReadOnlyEnabled,
    savingMcpReadOnly,
    dualThreadLocalLearningEnabled,
    savingDualThreadLocalLearning,
    dualThreadContributeAggregatesEnabled,
    savingDualThreadContribute,
    dualThreadLearningLoading,
    dualThreadLearningError,
    dualThreadLearningSketch,
    dualThreadUploadState,
    dualThreadDeleteError,
    dualThreadDeleteWorking,
    signedIn,
    settingsState,
    settingsError,
    dataError,
    confirmDialogError,
    confirmDialogAction,
    showToastSuccess
  })

  const {
    handleUiLocalePreferenceChange,
    handleColorModePreferenceChange,
    handleAccentPreferenceChange,
    handleInterfaceAnimationToggle
  } = useSettingsPageLocale({
    uiLocalePreference,
    colorModePreference,
    accentPreference,
    interfaceAnimationPreference,
    savingUiLocale,
    savingColorMode,
    savingAccent,
    savingInterfaceAnimation,
    settingsError
  })

  const { loadHostedQuota } = useSettingsPageQuota({
    signedIn,
    hasInstallTrialToken,
    hostedQuotaError,
    hostedQuotaText,
    hostedQuotaState,
    hostedQuotaLoading,
    hostedQuotaUsed,
    hostedQuotaLimit,
    hostedQuotaDailyUsed,
    hostedQuotaDailyLimit,
    hostedQuotaResetsAt,
    trialLlmUsed,
    trialLlmRemaining,
    trialLlmLimit,
    trialEmbedRemaining,
    trialEmbedLimit
  })

  /** 状态行旋转：runtime running / 本地开启中 / 手动增量——任一为真。 */
  const syncIconSpinning = computed(() => {
    // 依赖 stale tick，到点后重算 isSyncRuntimeRunningFresh
    void syncRuntimeStaleTick.value
    return isSyncIconSpinning({
      runtimeRunningFresh: isSyncRuntimeRunningFresh(syncRuntime.value, Date.now()),
      enabling: savingSync.value && syncEnabled.value,
      runningIncrementalSync: runningIncrementalSync.value
    })
  })

  /** 状态行文案四态（含本地 spinning 优先）。 */
  const syncStatusView = computed(() => {
    void syncRuntimeStaleTick.value
    return resolveSyncStatusView({
      runtimeKnown: syncRuntimeKnown.value,
      runtime: syncRuntime.value,
      nowMs: Date.now(),
      localSpinning: syncIconSpinning.value
    })
  })

  /**
   * 落定空窗 / 同阶段单调：上一帧 counted latch。
   * 必须非响应式：若用 ref 且 computed 读取、watch(presentation) 写回 → Maximum recursive updates。
   * 只在 watch(输入) 回调里推进；computed 只读计算。
   */
  let syncProgressCountedLatch: SyncProgressCountedLatch | null = null

  /** 同步行进度：本阶段原始计数 / 未知段中间空槽 / 空闲收起。 */
  const syncProgressPresentation = computed(() => {
    void syncRuntimeStaleTick.value
    return resolveSyncProgressPresentation({
      runtime: syncRuntime.value,
      runningUi: syncIconSpinning.value,
      previousCounted: syncProgressCountedLatch
    })
  })

  watch(
    [syncRuntime, syncIconSpinning, syncRuntimeStaleTick, syncStatusView],
    () => {
      const presentation = resolveSyncProgressPresentation({
        runtime: syncRuntime.value,
        runningUi: syncIconSpinning.value,
        previousCounted: syncProgressCountedLatch
      })
      syncProgressCountedLatch = advanceSyncProgressCountedLatch({
        previous: syncProgressCountedLatch,
        presentation,
        runningUi: syncIconSpinning.value,
        statusKind: syncStatusView.value.kind
      })
    },
    { immediate: true }
  )

  return {
    loadCommands,
    refreshCommandsIfReturnedFromShortcuts,
    handleOpenShortcutsPage,
    copySelectionToolbarActionsFromResponse,
    selectionToolbarActionsDisabled,
    selectionAutoTitleToggleDisabled,
    handleSelectionToolbarActionVisibility,
    handleSelectionToolbarActionToggle,
    handleSelectionToolbarActionsReorder,
    handleSelectionAutoTitleToggle,
    loadUserSettings,
    refreshContentExtractOwnerScanStatus,
    handleVoiceRecallOpenToggle,
    handleCaptureEchoToggle,
    handleVoiceResultNotificationToggle,
    loadVaultInventoryCounts,
    loadChromeBookmarkImportStatus,
    chromeBookmarkImportStatusKind,
    chromeBookmarkImportStatusCopy,
    chromeBookmarkImportProgressValue,
    startBookmarkImportListening,
    stopBookmarkImportListening,
    handleChromeBookmarkSyncToggle,
    stopBehaviorImportListening,
    refreshBehaviorImportStatus,
    behaviorImportStatusCopy,
    showBehaviorImportProgress,
    handleBehaviorHistoryToggle,
    handleClearBehaviorHistory,
    executeClearBehaviorHistory,
    syncLastCompletedAtLabel,
    handleAiFeaturesToggle,
    handleContentExtractToggle,
    handleLinkStatusSweepToggle,
    handleRecallOutcomePairSoftAdjustToggle,
    handleMcpReadOnlyToggle,
    loadDualThreadLearningStatus,
    handleDualThreadLocalLearningToggle,
    handleDualThreadContributeToggle,
    handleDeleteDualThreadContributedSketches,
    executeDeleteDualThreadContributedSketches,
    dualThreadContributeDisabled,
    dualThreadContributeGateText,
    dualThreadLastContributionText,
    dualThreadLearningHasAttributions,
    handleUiLocalePreferenceChange,
    handleColorModePreferenceChange,
    handleAccentPreferenceChange,
    handleInterfaceAnimationToggle,
    loadHostedQuota,
    syncIconSpinning,
    syncStatusView,
    syncProgressPresentation
  }
}
