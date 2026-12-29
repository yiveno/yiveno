/** 设置页生命周期：水合 / storage / mount（纯重构，零行为变化）。 */
import { nextTick, onMounted, onUnmounted } from 'vue'
import type { Ref } from 'vue'
import {
  DEFAULT_SETTINGS_SECTION,
  SETTINGS_HASH_ACCOUNT_DEVICES,
  SETTINGS_HASH_BEHAVIOR_IMPORT,
  SETTINGS_HASH_CHROME_BOOKMARK_SYNC,
  type SettingsSectionId
} from '@/core/settings/settings-sections'
import {
  DEFAULT_SELECTION_TOOLBAR_ACTIONS,
  deriveSelectionToolbarEnabled,
  sanitizeSelectionToolbarActions
} from '@/core/settings/selection-toolbar-actions'
import { BEHAVIOR_HISTORY_IMPORT_STORAGE_KEY } from '@/core/behavior/behavior-history-import-state'
import { CHROME_BOOKMARK_IMPORT_STORAGE_KEY } from '@/core/memory/chrome-bookmark-import-state'
import { logger } from '@/infrastructure/logging/logger'
import { normalizePreferredName } from '@/core/identity/preferred-name'
import { watchAuthSessionStorage } from '@/infrastructure/auth/watch-auth-session-storage'
import { watchPreferredNameStorage } from '@/infrastructure/data-service/watch-preferred-name-storage'
import { clearUnderstandingLayoutHint } from '@/pages/settings/personalization-understanding-layout-hint'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { getPrivacyPrefs } from '@/infrastructure/identity/privacy-prefs-service'
import type {
  AccountContextData,
  AccountContextSubscription,
  PreferredNameSnapshot
} from '@/core/data-service/account-context'
import {
  readPageSnapshotEnvelope,
  resolvePageScopeKeyFromLocal
} from '@/infrastructure/data-service/page-snapshot-reader'
import { getSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import { watchSyncRuntimeStorage } from '@/infrastructure/identity/sync-runtime-service'
import { hasAckedBaseSyncPrivacy, hasAckedImageSyncPrivacy } from '@/core/identity/privacy-prefs'
import { getTrialTokenSession } from '@/infrastructure/identity/trial-token-session-service'
import { parseUserSettings, USER_SETTINGS_STORAGE_KEY } from '@/core/settings/user-settings'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'
import { resolveScrollBehavior } from '@/ui/prefers-reduced-motion'
import { sectionNeedsCommands } from '@/pages/settings/settings-section-load-gate'
import { planSettingsSectionDataLoad } from '@/pages/settings/settings-section-data-plan'
import { MEMORY_VAULT_REVISION_LOCAL_KEY } from '@/infrastructure/storage/memory-vault-revision-key'
import type { SubscriptionSnapshot } from '@/core/identity/subscription-snapshot'
import type { SelectionToolbarActionConfig } from '@/core/settings/selection-toolbar-actions'
import type { UiLocalePreference } from '@/core/i18n/ui-locale'
import type { ColorModePreference } from '@/core/settings/color-mode'
import type { AccentPreference } from '@/core/settings/accent-preference'
import type { InterfaceAnimationPreference } from '@/core/settings/interface-animation'
import type { ChromeBookmarkImportState } from '@/core/memory/chrome-bookmark-import-state'
import type { SettingsLoadState } from '@/pages/settings/use-settings-page-state-types'

export type UseSettingsPageLifecycleDeps = {
  activeSection: Ref<SettingsSectionId>
  signedIn: Ref<boolean>
  authStateKnown: Ref<boolean>
  accountId: Ref<string | null>
  accountEmail: Ref<string>
  accountDisplayName: Ref<string>
  preferredName: Ref<string>
  preferredNameEditing: Ref<boolean>
  savingPreferredName: Ref<boolean>
  hasInstallTrialToken: Ref<boolean>
  syncEnabled: Ref<boolean>
  privacyNoticeAcked: Ref<boolean>
  imagePrivacyNoticeAcked: Ref<boolean>
  subscriptionSnapshot: Ref<SubscriptionSnapshot | null>
  subscriptionIsPro: Ref<boolean>
  subscriptionKnown: Ref<boolean>
  subscriptionState: Ref<SettingsLoadState>
  accountSectionState: Ref<SettingsLoadState>
  selectionToolbarActions: Ref<SelectionToolbarActionConfig[]>
  selectionToolbarEnabled: Ref<boolean>
  selectionAutoTitleEnabled: Ref<boolean>
  voiceRecallOpenEnabled: Ref<boolean>
  captureEchoEnabled: Ref<boolean>
  voiceResultNotificationEnabled: Ref<boolean>
  chromeBookmarkSyncEnabled: Ref<boolean>
  aiFeaturesEnabled: Ref<boolean>
  contentExtractEnabled: Ref<boolean>
  linkStatusSweepEnabled: Ref<boolean>
  mcpReadOnlyEnabled: Ref<boolean>
  recallOutcomePairSoftAdjustEnabled: Ref<boolean>
  dualThreadLocalLearningEnabled: Ref<boolean>
  dualThreadContributeAggregatesEnabled: Ref<boolean>
  behaviorHistoryEnabled: Ref<boolean>
  uiLocalePreference: Ref<UiLocalePreference>
  colorModePreference: Ref<ColorModePreference>
  accentPreference: Ref<AccentPreference>
  interfaceAnimationPreference: Ref<InterfaceAnimationPreference>
  savingSelectionToolbar: Ref<boolean>
  savingSelectionToolbarActions: Ref<boolean>
  savingSelectionAutoTitle: Ref<boolean>
  savingVoiceRecallOpen: Ref<boolean>
  savingCaptureEcho: Ref<boolean>
  savingVoiceResultNotification: Ref<boolean>
  savingChromeBookmarkSync: Ref<boolean>
  savingAiFeatures: Ref<boolean>
  savingContentExtract: Ref<boolean>
  savingLinkStatusSweep: Ref<boolean>
  savingMcpReadOnly: Ref<boolean>
  savingRecallOutcomeSoftAdjust: Ref<boolean>
  savingDualThreadLocalLearning: Ref<boolean>
  savingDualThreadContribute: Ref<boolean>
  savingBehaviorHistory: Ref<boolean>
  savingUiLocale: Ref<boolean>
  savingColorMode: Ref<boolean>
  savingAccent: Ref<boolean>
  savingInterfaceAnimation: Ref<boolean>
  chromeBookmarkImportState: Ref<ChromeBookmarkImportState | null>
  bookmarkImportListeningCell: { value: boolean }
  behaviorImportListeningCell: { value: boolean }
  behaviorClearDoneTimerCell: { value: ReturnType<typeof setTimeout> | null }
  syncRuntimeStaleTimerCell: { value: ReturnType<typeof setTimeout> | null }
  lastRemoteSyncFetchedAtMsCell: { value: number | null }
  loadUserSettings: () => Promise<void>
  loadCommands: () => Promise<void>
  loadSyncContext: (options?: { forceAuthContext?: boolean }) => Promise<void>
  loadSyncRuntime: () => Promise<void>
  refreshSyncStatus: (options?: { includeRemote?: boolean }) => Promise<void>
  loadChromeBookmarkImportStatus: () => Promise<void>
  refreshBehaviorImportStatus: () => Promise<void>
  stopBookmarkImportListening: () => void
  stopBehaviorImportListening: () => void
  handlePopState: () => void
  handleDocumentVisibilityChange: () => void
}

export function useSettingsPageLifecycle(deps: UseSettingsPageLifecycleDeps): {
  onSettingsStorageChanged: (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string
  ) => void
} {
  const {
    activeSection,
    signedIn,
    authStateKnown,
    accountId,
    accountEmail,
    accountDisplayName,
    preferredName,
    preferredNameEditing,
    savingPreferredName,
    hasInstallTrialToken,
    syncEnabled,
    privacyNoticeAcked,
    imagePrivacyNoticeAcked,
    subscriptionSnapshot,
    subscriptionIsPro,
    subscriptionKnown,
    subscriptionState,
    accountSectionState,
    selectionToolbarActions,
    selectionToolbarEnabled,
    selectionAutoTitleEnabled,
    voiceRecallOpenEnabled,
    captureEchoEnabled,
    voiceResultNotificationEnabled,
    chromeBookmarkSyncEnabled,
    aiFeaturesEnabled,
    contentExtractEnabled,
    linkStatusSweepEnabled,
    mcpReadOnlyEnabled,
    recallOutcomePairSoftAdjustEnabled,
    dualThreadLocalLearningEnabled,
    dualThreadContributeAggregatesEnabled,
    behaviorHistoryEnabled,
    uiLocalePreference,
    colorModePreference,
    accentPreference,
    interfaceAnimationPreference,
    savingSelectionToolbar,
    savingSelectionToolbarActions,
    savingSelectionAutoTitle,
    savingVoiceRecallOpen,
    savingCaptureEcho,
    savingVoiceResultNotification,
    savingChromeBookmarkSync,
    savingAiFeatures,
    savingContentExtract,
    savingLinkStatusSweep,
    savingMcpReadOnly,
    savingRecallOutcomeSoftAdjust,
    savingDualThreadLocalLearning,
    savingDualThreadContribute,
    savingBehaviorHistory,
    savingUiLocale,
    savingColorMode,
    savingAccent,
    savingInterfaceAnimation,
    chromeBookmarkImportState,
    bookmarkImportListeningCell,
    behaviorImportListeningCell,
    behaviorClearDoneTimerCell,
    syncRuntimeStaleTimerCell,
    lastRemoteSyncFetchedAtMsCell,
    loadUserSettings,
    loadCommands,
    loadSyncContext,
    loadSyncRuntime,
    refreshSyncStatus,
    loadChromeBookmarkImportStatus,
    refreshBehaviorImportStatus,
    stopBookmarkImportListening,
    stopBehaviorImportListening,
    handlePopState,
    handleDocumentVisibilityChange
  } = deps

  let stopWatchAuthSession: (() => void) | null = null
  let stopWatchPreferredName: (() => void) | null = null
  let stopWatchSyncRuntime: (() => void) | null = null

  /**
   * 深链 hash：
   * `#chrome-bookmark-sync` → 保存与导入；`#behavior-history-import` → 隐私与学习；
   * `#account-devices` → 账户设备区。
   */
  function scrollToSettingsHashTarget(): void {
    const raw = window.location.hash.replace(/^#/, '').trim()
    if (!raw) {
      return
    }
    if (raw === SETTINGS_HASH_CHROME_BOOKMARK_SYNC && activeSection.value !== 'capture') {
      activeSection.value = DEFAULT_SETTINGS_SECTION
    }
    if (raw === SETTINGS_HASH_BEHAVIOR_IMPORT && activeSection.value !== 'privacy') {
      activeSection.value = 'privacy'
    }
    if (raw === SETTINGS_HASH_ACCOUNT_DEVICES && activeSection.value !== 'account') {
      activeSection.value = 'account'
    }
    requestAnimationFrame(() => {
      const el = document.getElementById(raw)
      if (!el) {
        return
      }
      el.scrollIntoView({ block: 'center', behavior: resolveScrollBehavior('smooth') })
    })
  }

  function handleHashChange(): void {
    scrollToSettingsHashTarget()
  }

  /**
   * 本机快照首帧定鉴权拓扑（signed_in / signed_out / trial 位）：
   * 拓扑可定、字段有快照才填；GET_AUTH_STATE 不一致时明确更正。
   * 禁止等 SW 往返才挂登录行 / 设备区导致整块推挤。
   */
  async function hydrateAuthTopologyFromLocalSnapshot(): Promise<void> {
    try {
      const [deviceSession, trialSession, syncPrefs, privacyPrefs] = await Promise.all([
        getDeviceSession(),
        getTrialTokenSession(),
        getSyncPrefs(),
        getPrivacyPrefs()
      ])
      // 纯只读 page-snapshot；禁止 import account-context-service（会触发迁移写）
      const scopeKey = await resolvePageScopeKeyFromLocal()

      if (deviceSession) {
        signedIn.value = true
        authStateKnown.value = true
        accountId.value = deviceSession.userId
        // 有快照才填；空串不冒充「未设置」——留给 ready 缺省符
        const email = deviceSession.email?.trim() ?? ''
        const displayName = deviceSession.displayName?.trim() ?? ''
        if (email) {
          accountEmail.value = email
        }
        if (displayName) {
          accountDisplayName.value = displayName
        }
        const preferredRead = await readPageSnapshotEnvelope<PreferredNameSnapshot>({
          resourceKey: 'account.preferred_name',
          scopeKey
        })
        if (preferredRead.status !== 'unknown') {
          preferredName.value = normalizePreferredName(preferredRead.envelope.data.preferredName)
        } else {
          const contextRead = await readPageSnapshotEnvelope<AccountContextData>({
            resourceKey: 'account.context',
            scopeKey
          })
          if (
            contextRead.status !== 'unknown' &&
            contextRead.envelope.data.preferredName !== null &&
            contextRead.envelope.data.preferredName !== undefined
          ) {
            preferredName.value = normalizePreferredName(contextRead.envelope.data.preferredName)
          }
        }
        hasInstallTrialToken.value = false
      } else {
        signedIn.value = false
        authStateKnown.value = true
        hasInstallTrialToken.value = Boolean(trialSession?.trialToken)
        accountId.value = null
        accountEmail.value = ''
        accountDisplayName.value = ''
        preferredName.value = ''
      }

      syncEnabled.value = syncPrefs.enabled
      // 隐私确认从本机快照水合，首读返回前不误弹隐私窗
      privacyNoticeAcked.value = hasAckedBaseSyncPrivacy(privacyPrefs)
      imagePrivacyNoticeAcked.value = hasAckedImageSyncPrivacy(privacyPrefs)
      // 订阅首帧：scoped 信封；不再直读无 scope 校验的兼容键
      const subscriptionRead = await readPageSnapshotEnvelope<AccountContextSubscription>({
        resourceKey: 'account.subscription',
        scopeKey
      })
      if (subscriptionRead.status === 'fresh' || subscriptionRead.status === 'stale_ok') {
        const sub = subscriptionRead.envelope.data
        const snapshot = {
          isPro: sub.isPro,
          tier: sub.tier,
          status: sub.status,
          currentPeriodEnd: sub.currentPeriodEnd,
          cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
          fetchedAt: new Date(subscriptionRead.envelope.fetchedAtMs).toISOString(),
          planId: sub.planId ?? null
        }
        subscriptionSnapshot.value = snapshot
        subscriptionIsPro.value = snapshot.isPro
        subscriptionKnown.value = true
        subscriptionState.value = 'ready'
      }
      // 本机拓扑已定 → 壳 ready，避免未进账户栏时一直 loading 挡档位
      if (authStateKnown.value && accountSectionState.value === 'loading') {
        accountSectionState.value = 'ready'
      }
    } catch {
      // 快照失败不挡主路径；仍等 loadSyncContext 更正
    }
  }

  /**
   * DEF-10：本机快照首帧定布尔拓扑（开关/折叠/提示段）。
   * 拓扑可定、不冒充远端；loadUserSettings 不一致时明确更正。
   * 禁止硬编码默认布尔导致提示段/折叠块异步插入推挤。
   */
  async function hydrateSettingsTogglesFromLocalSnapshot(): Promise<void> {
    try {
      const settings = await getUserSettings()
      selectionToolbarActions.value = sanitizeSelectionToolbarActions(
        settings.selectionToolbarActions ?? DEFAULT_SELECTION_TOOLBAR_ACTIONS
      ).actions
      selectionToolbarEnabled.value = deriveSelectionToolbarEnabled(selectionToolbarActions.value)
      selectionAutoTitleEnabled.value = settings.selectionAutoTitleEnabled
      voiceRecallOpenEnabled.value = settings.voiceRecallOpenEnabled
      captureEchoEnabled.value = settings.captureEchoEnabled
      voiceResultNotificationEnabled.value = settings.voiceResultNotificationEnabled
      chromeBookmarkSyncEnabled.value = settings.chromeBookmarkSyncEnabled
      aiFeaturesEnabled.value = settings.aiFeaturesEnabled
      contentExtractEnabled.value = settings.contentExtractEnabled
      linkStatusSweepEnabled.value = settings.linkStatusSweepEnabled
      mcpReadOnlyEnabled.value = settings.mcpReadOnlyEnabled
      recallOutcomePairSoftAdjustEnabled.value = settings.recallOutcomePairSoftAdjustEnabled
      dualThreadLocalLearningEnabled.value = settings.dualThreadLocalLearningEnabled
      dualThreadContributeAggregatesEnabled.value = settings.dualThreadContributeAggregatesEnabled
      behaviorHistoryEnabled.value = settings.behaviorHistoryEnabled
      logger.info('Settings', '设置布尔拓扑已本机定版', {
        chromeBookmarkSyncEnabled: chromeBookmarkSyncEnabled.value,
        aiFeaturesEnabled: aiFeaturesEnabled.value,
        dualThreadLocalLearningEnabled: dualThreadLocalLearningEnabled.value
      })
    } catch (error) {
      // 快照失败不挡主路径；仍等 loadUserSettings
      logger.warn('Settings', '设置布尔拓扑本机快照失败（保持默认）', { error })
    }
  }

  // 挂载前尽早读本机快照，缩短账户/同步拓扑空窗
  void hydrateAuthTopologyFromLocalSnapshot()
  void hydrateSettingsTogglesFromLocalSnapshot()

  /**
   * 他页 / SW 写入 `USER_SETTINGS_STORAGE_KEY` 时同步设置页开关与枚举。
   * 本页 saving 中不覆盖，避免与 in-flight 写盘竞态（与称呼草稿守卫同口径）。
   * 跨页可写入口：金库 / 新手书签 / clear_local 关同步等 — 见批次处置表。
   */
  function applyUserSettingsFromStorage(raw: unknown): void {
    let settings
    try {
      settings = parseUserSettings(raw)
    } catch {
      // 解析失败不改现值（与 Vault.handleUserSettingsStorageChanged 对齐）
      return
    }

    if (!savingSelectionToolbar.value && !savingSelectionToolbarActions.value) {
      selectionToolbarActions.value = sanitizeSelectionToolbarActions(
        settings.selectionToolbarActions
      ).actions
      selectionToolbarEnabled.value = deriveSelectionToolbarEnabled(selectionToolbarActions.value)
    }
    if (!savingSelectionAutoTitle.value) {
      selectionAutoTitleEnabled.value = settings.selectionAutoTitleEnabled
    }
    if (!savingVoiceRecallOpen.value) {
      voiceRecallOpenEnabled.value = settings.voiceRecallOpenEnabled
    }
    if (!savingCaptureEcho.value) {
      captureEchoEnabled.value = settings.captureEchoEnabled
    }
    if (!savingVoiceResultNotification.value) {
      voiceResultNotificationEnabled.value = settings.voiceResultNotificationEnabled
    }
    if (!savingChromeBookmarkSync.value) {
      const prevSync = chromeBookmarkSyncEnabled.value
      chromeBookmarkSyncEnabled.value = settings.chromeBookmarkSyncEnabled
      if (prevSync !== settings.chromeBookmarkSyncEnabled) {
        void loadChromeBookmarkImportStatus()
      }
    }
    if (!savingAiFeatures.value) {
      aiFeaturesEnabled.value = settings.aiFeaturesEnabled
    }
    if (!savingContentExtract.value) {
      contentExtractEnabled.value = settings.contentExtractEnabled
    }
    if (!savingLinkStatusSweep.value) {
      linkStatusSweepEnabled.value = settings.linkStatusSweepEnabled
    }
    if (!savingMcpReadOnly.value) {
      mcpReadOnlyEnabled.value = settings.mcpReadOnlyEnabled
    }
    if (!savingRecallOutcomeSoftAdjust.value) {
      recallOutcomePairSoftAdjustEnabled.value = settings.recallOutcomePairSoftAdjustEnabled
    }
    if (!savingDualThreadLocalLearning.value) {
      dualThreadLocalLearningEnabled.value = settings.dualThreadLocalLearningEnabled
    }
    if (!savingDualThreadContribute.value) {
      dualThreadContributeAggregatesEnabled.value = settings.dualThreadContributeAggregatesEnabled
    }
    if (!savingBehaviorHistory.value) {
      behaviorHistoryEnabled.value = settings.behaviorHistoryEnabled
    }
    if (!savingUiLocale.value) {
      uiLocalePreference.value = settings.uiLocalePreference
    }
    if (!savingColorMode.value) {
      colorModePreference.value = settings.colorModePreference
    }
    if (!savingAccent.value) {
      accentPreference.value = settings.accentPreference
    }
    if (!savingInterfaceAnimation.value) {
      interfaceAnimationPreference.value = settings.interfaceAnimationPreference
    }
  }

  /**
   * local storage 变更：vault revision 重读 sync 计数；
   * USER_SETTINGS 同步开关/枚举；书签/行为导入键推送进度（替代 setInterval 轮询）。
   */
  function onSettingsStorageChanged(
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string
  ): void {
    if (areaName !== 'local') {
      return
    }
    if (Object.prototype.hasOwnProperty.call(changes, USER_SETTINGS_STORAGE_KEY)) {
      applyUserSettingsFromStorage(changes[USER_SETTINGS_STORAGE_KEY]?.newValue)
    }
    if (MEMORY_VAULT_REVISION_LOCAL_KEY in changes) {
      const plan = planSettingsSectionDataLoad({
        section: activeSection.value,
        remoteFetchedAtMs: lastRemoteSyncFetchedAtMsCell.value
      })
      if (plan.syncLocalCounts) {
        void refreshSyncStatus({ includeRemote: false })
      }
    }
    if (bookmarkImportListeningCell.value && CHROME_BOOKMARK_IMPORT_STORAGE_KEY in changes) {
      const status = chromeBookmarkImportState.value?.status
      if (activeSection.value !== 'capture' || (status !== 'running' && status !== 'pending')) {
        stopBookmarkImportListening()
      }
      void loadChromeBookmarkImportStatus()
    }
    if (behaviorImportListeningCell.value && BEHAVIOR_HISTORY_IMPORT_STORAGE_KEY in changes) {
      void refreshBehaviorImportStatus()
    }
  }

  onMounted(() => {
    // 全局本机设置；分区远端由 activeSection watch（immediate）门控
    void loadUserSettings()
    if (sectionNeedsCommands(activeSection.value)) {
      void loadCommands()
    }
    // 官网 handoff / 扩展内登出：先本机水合；账户相关分区才 settle 远端
    stopWatchAuthSession = watchAuthSessionStorage(() => {
      clearUnderstandingLayoutHint()
      void hydrateAuthTopologyFromLocalSnapshot()
      void loadSyncContext({ forceAuthContext: true })
    })
    // 称呼信封变更：他页写入时同步展示；编辑中 / 保存中不抢草稿
    stopWatchPreferredName = watchPreferredNameStorage(name => {
      if (preferredNameEditing.value || savingPreferredName.value) {
        return
      }
      preferredName.value = name
    })
    stopWatchSyncRuntime = watchSyncRuntimeStorage(() => {
      void loadSyncRuntime().catch(error => {
        logger.warn('Settings', 'watchSyncRuntime → loadSyncRuntime 未处理失败', {
          errorName:
            error instanceof Error
              ? error.name
              : error && typeof error === 'object'
                ? 'Object'
                : typeof error
        })
      })
    })
    void loadSyncRuntime()
    chrome.storage.onChanged.addListener(onSettingsStorageChanged)
    window.addEventListener('popstate', handlePopState)
    window.addEventListener('hashchange', handleHashChange)
    document.addEventListener('visibilitychange', handleDocumentVisibilityChange)
    // 首屏：等面板挂上再滚（capture 默认已选）
    void nextTick().then(() => {
      scrollToSettingsHashTarget()
    })
  })

  onUnmounted(() => {
    stopWatchAuthSession?.()
    stopWatchAuthSession = null
    stopWatchPreferredName?.()
    stopWatchPreferredName = null
    stopWatchSyncRuntime?.()
    stopWatchSyncRuntime = null
    chrome.storage.onChanged.removeListener(onSettingsStorageChanged)
    if (syncRuntimeStaleTimerCell.value != null) {
      clearTimeout(syncRuntimeStaleTimerCell.value)
      syncRuntimeStaleTimerCell.value = null
    }
    stopBookmarkImportListening()
    stopBehaviorImportListening()
    if (behaviorClearDoneTimerCell.value !== null) {
      clearTimeout(behaviorClearDoneTimerCell.value)
      behaviorClearDoneTimerCell.value = null
    }
    window.removeEventListener('popstate', handlePopState)
    window.removeEventListener('hashchange', handleHashChange)
    document.removeEventListener('visibilitychange', handleDocumentVisibilityChange)
  })

  return { onSettingsStorageChanged }
}
