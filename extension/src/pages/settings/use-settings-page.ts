import { watch } from 'vue'
import { t } from '@/infrastructure/i18n/t'
import { useAppToast } from '@/ui/use-app-toast'
import { planSettingsSectionDataLoad } from '@/pages/settings/settings-section-data-plan'
import {
  shouldShowAccountSyncFacts,
  shouldShowAccountSyncProHint
} from '@/pages/settings/use-settings-page-helpers'
import { useSettingsPageState } from '@/pages/settings/use-settings-page-state'
import { useSettingsPageShell } from '@/pages/settings/use-settings-page-shell'
import { useSettingsPageWirePrefs } from '@/pages/settings/use-settings-page-wire-prefs'
import { useSettingsPageWireAccount } from '@/pages/settings/use-settings-page-wire-account'
import { useSettingsPageLifecycle } from '@/pages/settings/use-settings-page-lifecycle'
import { buildSettingsPageController } from '@/pages/settings/use-settings-page-controller'

export { shouldShowAccountSyncFacts, shouldShowAccountSyncProHint }

/** 设置页状态与动作（从 Settings.vue 拆出，供分区子组件复用）。 */
export function useSettingsPage() {
  const { success: showToastSuccess, error: showToastError } = useAppToast()
  const state = useSettingsPageState()
  const shell = useSettingsPageShell(state, showToastError)

  const prefs = useSettingsPageWirePrefs({
    ...state,
    showToastSuccess,
    t
  })

  const account = useSettingsPageWireAccount({
    ...state,
    showToastSuccess,
    showToastError,
    loadHostedQuota: prefs.loadHostedQuota,
    loadVaultInventoryCounts: prefs.loadVaultInventoryCounts,
    loadChromeBookmarkImportStatus: prefs.loadChromeBookmarkImportStatus,
    refreshCommandsIfReturnedFromShortcuts: prefs.refreshCommandsIfReturnedFromShortcuts,
    executeClearBehaviorHistory: prefs.executeClearBehaviorHistory,
    executeDeleteDualThreadContributedSketches: prefs.executeDeleteDualThreadContributedSketches,
    syncIconSpinning: prefs.syncIconSpinning
  })

  // 须在 bookmark/AI/sync-status 域接线之后：immediate watch 会同步调用其返回函数
  watch(
    state.activeSection,
    section => {
      state.settingsError.value = ''
      shell.syncActiveSectionToUrl(section)
      state.hasCompletedInitialSectionSync.value = true
      const plan = planSettingsSectionDataLoad({
        section,
        remoteFetchedAtMs: state.lastRemoteSyncFetchedAtMsCell.value
      })
      if (plan.authContext) {
        void account.loadSyncContext()
      } else if (plan.syncLocalCounts) {
        void account.refreshSyncStatus({ includeRemote: false })
      }
      if (plan.hostedQuota && !plan.authContext) {
        void prefs.loadHostedQuota()
      }
      if (plan.chromeBookmarkImport) {
        void prefs.loadChromeBookmarkImportStatus()
      } else {
        prefs.stopBookmarkImportListening()
      }
      if (plan.privacyLearning) {
        void prefs.loadDualThreadLearningStatus()
        void prefs.refreshBehaviorImportStatus()
      } else {
        prefs.stopBehaviorImportListening()
      }
      if (plan.memoryMediaUsage) {
        void account.loadMemoryMediaUsage()
      }
      if (plan.commands) {
        void prefs.loadCommands()
      }
    },
    { immediate: true }
  )

  const { onSettingsStorageChanged } = useSettingsPageLifecycle({
    ...state,
    loadUserSettings: prefs.loadUserSettings,
    loadCommands: prefs.loadCommands,
    loadSyncContext: account.loadSyncContext,
    loadSyncRuntime: account.loadSyncRuntime,
    refreshSyncStatus: account.refreshSyncStatus,
    loadChromeBookmarkImportStatus: prefs.loadChromeBookmarkImportStatus,
    refreshBehaviorImportStatus: prefs.refreshBehaviorImportStatus,
    stopBookmarkImportListening: prefs.stopBookmarkImportListening,
    stopBehaviorImportListening: prefs.stopBehaviorImportListening,
    handlePopState: shell.handlePopState,
    handleDocumentVisibilityChange: account.handleDocumentVisibilityChange
  })

  return buildSettingsPageController({
    state,
    shell,
    prefs,
    account,
    onSettingsStorageChanged,
    t
  })
}

export type SettingsPageController = ReturnType<typeof useSettingsPage>
