/** 设置页域：sync status / context / visibility / stale heal（纯重构，零行为变化）。 */
import { watch, type Ref } from 'vue'
import type { SettingsSectionId } from '@/core/settings/settings-sections'
import type { SyncRuntime } from '@/core/identity/sync-runtime'
import type { SubscriptionSnapshot } from '@/core/identity/subscription-snapshot'
import { isSubscriptionSnapshotSoftFresh } from '@/core/identity/subscription-snapshot'
import { AUTH_REVALIDATE_MIN_INTERVAL_MS } from '@/infrastructure/auth/auth-validation-timestamp'
import {
  isSoftFreshWindowExpired,
  resolveWebsiteReturnSubscriptionRefresh,
  shouldRefreshSyncContextOnVisibility,
  shouldSkipVisibilitySyncRetry,
  type AwaitingWebsiteReturnKind
} from '@/pages/settings/settings-visibility-refresh'
import { sectionNeedsAuthContext } from '@/pages/settings/settings-section-load-gate'
import { planSettingsSectionDataLoad } from '@/pages/settings/settings-section-data-plan'
import { resolveSyncRemoteApply } from '@/pages/settings/settings-sync-status-apply'
import { fetchAuthState, fetchSyncStatus } from '@/infrastructure/messaging/background-client'
import { tAccountSyncError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import { clearUnderstandingLayoutHint } from '@/pages/settings/personalization-understanding-layout-hint'
import { readSyncStatusCount } from '@/pages/settings/use-settings-page-helpers'
import { SYNC_RUNTIME_STALE_RUNNING_MS } from '@/core/identity/sync-runtime'

type SettingsLoadState = 'loading' | 'ready' | 'error'

export type UseSettingsPageSyncStatusDeps = {
  activeSection: Ref<SettingsSectionId>
  signedIn: Ref<boolean>
  authStateKnown: Ref<boolean>
  accountEmail: Ref<string>
  accountDisplayName: Ref<string>
  accountId: Ref<string | null>
  hasInstallTrialToken: Ref<boolean>
  preferredName: Ref<string>
  syncEnabled: Ref<boolean>
  savingSync: Ref<boolean>
  syncStatusState: Ref<SettingsLoadState>
  syncStatusError: Ref<string>
  syncStatusKnown: Ref<boolean>
  syncLocalCount: Ref<number>
  syncAccountOwnerCount: Ref<number>
  syncLocalProfileOwnerCount: Ref<number>
  syncRemoteCount: Ref<number | null>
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
  readyImageCount: Ref<number>
  assetPreferenceMergeBlocked: Ref<boolean>
  pushDeadLetterCount: Ref<number>
  pushDeadLetterSampleId: Ref<string>
  hasClearableLocalResidue: Ref<boolean>
  privacyNoticeAcked: Ref<boolean>
  imagePrivacyNoticeAcked: Ref<boolean>
  accountSectionState: Ref<SettingsLoadState>
  accountDevices: Ref<unknown[]>
  accountDevicesState: Ref<SettingsLoadState>
  accountDevicesError: Ref<string>
  subscriptionSnapshot: Ref<SubscriptionSnapshot | null>
  awaitingWebsiteReturn: Ref<AwaitingWebsiteReturnKind | null>
  syncRuntime: Ref<SyncRuntime | null>
  syncRuntimeStaleTick: Ref<number>
  syncRuntimeStaleTimerCell: { value: ReturnType<typeof setTimeout> | null }
  syncStatusReadSeqCell: { value: number }
  authContextReadSeqCell: { value: number }
  lastRemoteSyncFetchedAtMsCell: { value: number | null }
  lastAuthContextFetchedAtMsCell: { value: number | null }
  lastVisibilitySyncAttemptAtMsCell: { value: number | null }
  syncEnabledWriteEpochCell: { value: number }
  showToastError: (message: string) => void
  loadAccountDevices: () => Promise<void>
  loadPreferredName: () => Promise<void>
  loadSubscriptionStatus: (options?: Record<string, unknown>) => Promise<void>
  loadHostedQuota: () => Promise<void>
  loadVaultInventoryCounts: () => Promise<void>
  loadChromeBookmarkImportStatus: () => Promise<void>
  refreshCommandsIfReturnedFromShortcuts: () => void
  loadSyncRuntime: () => Promise<void>
  refreshLoginMigrationGate: () => void | Promise<void>
}

export type UseSettingsPageSyncStatusApi = {
  scheduleSyncRuntimeStaleHeal: (runtime: SyncRuntime | null) => void
  refreshSyncStatus: (options?: { includeRemote?: boolean; forceRemote?: boolean }) => Promise<void>
  loadSyncContext: (options?: {
    forceSubscription?: boolean
    forceAuthContext?: boolean
    subscriptionForceReason?:
      'user_explicit_retry' | 'post_checkout_return' | 'billing_portal_return'
    subscriptionReconcile?: boolean
  }) => Promise<void>
  refreshSyncContextOnVisible: () => void
  handleDocumentVisibilityChange: () => void
}

export function useSettingsPageSyncStatus(
  deps: UseSettingsPageSyncStatusDeps
): UseSettingsPageSyncStatusApi {
  const {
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
    pushDeadLetterSampleId,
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
    loadSyncRuntime,
    refreshLoginMigrationGate
  } = deps

  /** running 时挂 timer；到 startedAt+5min 触发 tick；换 runtime / 卸载时清理。 */
  function scheduleSyncRuntimeStaleHeal(runtime: SyncRuntime | null): void {
    if (syncRuntimeStaleTimerCell.value != null) {
      clearTimeout(syncRuntimeStaleTimerCell.value)
      syncRuntimeStaleTimerCell.value = null
    }
    if (!runtime || runtime.state !== 'running' || !runtime.startedAt) {
      return
    }
    const startedMs = Date.parse(runtime.startedAt)
    if (!Number.isFinite(startedMs)) {
      return
    }
    const delay = Math.max(0, startedMs + SYNC_RUNTIME_STALE_RUNNING_MS - Date.now())
    syncRuntimeStaleTimerCell.value = setTimeout(() => {
      syncRuntimeStaleTimerCell.value = null
      syncRuntimeStaleTick.value += 1
    }, delay)
  }

  watch(
    syncRuntime,
    runtime => {
      scheduleSyncRuntimeStaleHeal(runtime)
    },
    { immediate: true }
  )

  async function refreshSyncStatus(options?: { includeRemote?: boolean; forceRemote?: boolean }) {
    const seq = ++syncStatusReadSeqCell.value
    const syncEpochAtStart = syncEnabledWriteEpochCell.value
    const plan = planSettingsSectionDataLoad({
      section: activeSection.value,
      remoteFetchedAtMs: lastRemoteSyncFetchedAtMsCell.value,
      forceSyncRemote: options?.forceRemote === true
    })
    const includeRemote =
      options?.includeRemote === true
        ? true
        : options?.includeRemote === false
          ? false
          : plan.syncRemoteStatus
    syncStatusError.value = ''
    if (syncStatusState.value !== 'ready') {
      syncStatusState.value = 'loading'
    }
    try {
      const response = await fetchSyncStatus(includeRemote ? undefined : { includeRemote: false })
      if (seq !== syncStatusReadSeqCell.value) {
        return
      }
      if (!response.ok) {
        const message = tAccountSyncError(response.errorCode)
        syncStatusError.value = message
        syncStatusState.value = 'error'
        showToastError(message)
        return
      }
      // savingSync / 用户刚切换 epoch 变了：只跳过 syncEnabled；计数字段照常
      if (!savingSync.value && syncEpochAtStart === syncEnabledWriteEpochCell.value) {
        syncEnabled.value = response.syncEnabled
      }
      syncLocalCount.value = response.localCount
      syncAccountOwnerCount.value = response.accountOwnerCount
      syncLocalProfileOwnerCount.value = response.localProfileOwnerCount
      // 退出相关计数：缺字段 = 未知，禁止 ?? 0 当已同步
      const nextPendingPush = readSyncStatusCount(response.pendingPushCount)
      const nextLocalSyncable = readSyncStatusCount(response.localSyncableCount)
      const nextLocalProfileSyncable = readSyncStatusCount(response.localProfileSyncableCount)
      const nextPendingPreference = readSyncStatusCount(response.pendingPreferenceCount)
      const nextPendingBookmarkNote = readSyncStatusCount(response.pendingBookmarkNoteCount)
      const nextLocalProfilePreference = readSyncStatusCount(response.localProfilePreferenceCount)
      const nextLocalProfileBookmarkNote = readSyncStatusCount(
        response.localProfileBookmarkNoteCount
      )
      const nextPendingImage = readSyncStatusCount(response.pendingImageCount)
      const nextImagePrivacyBlocked = readSyncStatusCount(response.imagePrivacyBlockedImageCount)
      const nextLocalProfileImage = readSyncStatusCount(response.localProfileImageCount)
      const nextUnpreservableImage = readSyncStatusCount(response.unpreservableImageCount)
      const nextReadyImage = readSyncStatusCount(response.readyImageCount)
      if (
        nextPendingPush == null ||
        nextLocalSyncable == null ||
        nextLocalProfileSyncable == null ||
        nextPendingPreference == null ||
        nextPendingBookmarkNote == null ||
        nextLocalProfilePreference == null ||
        nextLocalProfileBookmarkNote == null ||
        nextPendingImage == null ||
        nextImagePrivacyBlocked == null ||
        nextLocalProfileImage == null ||
        nextUnpreservableImage == null ||
        nextReadyImage == null
      ) {
        syncStatusError.value = t('settings_error_sync_status')
        syncStatusState.value = 'error'
        syncStatusKnown.value = false
        showToastError(t('settings_error_sync_status'))
        return
      }
      pendingPushCount.value = nextPendingPush
      localSyncableCount.value = nextLocalSyncable
      localProfileSyncableCount.value = nextLocalProfileSyncable
      pendingPreferenceCount.value = nextPendingPreference
      pendingBookmarkNoteCount.value = nextPendingBookmarkNote
      localProfilePreferenceCount.value = nextLocalProfilePreference
      localProfileBookmarkNoteCount.value = nextLocalProfileBookmarkNote
      pendingImageCount.value = nextPendingImage
      imagePrivacyBlockedImageCount.value = nextImagePrivacyBlocked
      localProfileImageCount.value = nextLocalProfileImage
      unpreservableImageCount.value = nextUnpreservableImage
      readyImageCount.value = nextReadyImage
      // deprecated 存在计数：仅展示；缺字段保持旧值不填 0
      const nextBookmarkNoteExistence = readSyncStatusCount(response.bookmarkNoteCount)
      if (nextBookmarkNoteExistence != null) {
        bookmarkNoteCount.value = nextBookmarkNoteExistence
      }
      const nextPreferenceExistence = readSyncStatusCount(response.localOnlyPreferenceCount)
      if (nextPreferenceExistence != null) {
        localOnlyPreferenceCount.value = nextPreferenceExistence
      }
      assetPreferenceMergeBlocked.value = response.assetPreferenceMergeBlocked === true
      pushDeadLetterCount.value =
        typeof response.pushDeadLetterCount === 'number' && response.pushDeadLetterCount > 0
          ? Math.floor(response.pushDeadLetterCount)
          : 0
      const sampleIds = Array.isArray(response.pushDeadLetterIds)
        ? response.pushDeadLetterIds.filter(
            (id): id is string => typeof id === 'string' && id.length > 0
          )
        : []
      pushDeadLetterSampleId.value = sampleIds[0] ?? ''
      hasClearableLocalResidue.value = response.hasClearableLocalResidue === true
      privacyNoticeAcked.value = response.privacyNoticeAcked
      imagePrivacyNoticeAcked.value = response.imagePrivacyNoticeAcked === true
      // 远端：跳过本轮则保留旧值；超 maxStale 则未知不猜；网络不确定不清登录
      const remoteApply = resolveSyncRemoteApply({
        remoteCount: response.remoteCount,
        lastRemoteFetchedAtMs: lastRemoteSyncFetchedAtMsCell.value,
        ...(response.remoteSkipped === true ? { remoteSkipped: true } : {}),
        ...(response.remoteStatusUnknown === true ? { remoteStatusUnknown: true } : {})
      })
      if (remoteApply.nextRemoteCount !== null) {
        syncRemoteCount.value = remoteApply.nextRemoteCount
      }
      if (remoteApply.nextFetchedAtMs !== undefined) {
        lastRemoteSyncFetchedAtMsCell.value = remoteApply.nextFetchedAtMs
      }
      syncStatusKnown.value = true
      syncStatusState.value = 'ready'
      void loadSyncRuntime()
    } catch {
      if (seq !== syncStatusReadSeqCell.value) {
        return
      }
      syncStatusError.value = t('settings_error_sync_status')
      syncStatusState.value = 'error'
      showToastError(t('settings_error_sync_status'))
    }
  }

  /**
   * 拉取账号区上下文。auth settle 后即 ready（不等远端）；
   * sync / subscription / hostedQuota / vaultInventory / devices 按当前分区门控并行。
   * 仅首轮 fetchAuthState 失败置 error。非首轮失败不回退状态。
   * auth 序号与 refreshSyncStatus 解耦，避免并行 refresh 误杀本轮 settle。
   * @param options.forceSubscription 外跳返回时强制刷新订阅快照（透传 loadSubscriptionStatus）
   * @param options.forceAuthContext 会话变更 / 外跳返回：即使当前非账户三栏也 settle 鉴权
   */
  async function loadSyncContext(options?: {
    forceSubscription?: boolean
    forceAuthContext?: boolean
    subscriptionForceReason?:
      'user_explicit_retry' | 'post_checkout_return' | 'billing_portal_return'
    subscriptionReconcile?: boolean
  }) {
    const seq = ++authContextReadSeqCell.value
    const syncEpochAtStart = syncEnabledWriteEpochCell.value
    const isFirstRound = accountSectionState.value !== 'ready'
    const forceSubscription = options?.forceSubscription === true
    // 本函数被调用 = 显式 settle 鉴权；并行远端面仍按当前分区门控（devices 仅 account）
    const plan = planSettingsSectionDataLoad({
      section: activeSection.value,
      remoteFetchedAtMs: lastRemoteSyncFetchedAtMsCell.value,
      forceAuthContext: true,
      forceSyncRemote: forceSubscription || options?.forceAuthContext === true
    })
    try {
      const response = await fetchAuthState()
      if (seq !== authContextReadSeqCell.value) {
        return
      }
      if (!response.ok) {
        showToastError(tAccountSyncError(response.errorCode))
        if (isFirstRound) {
          accountSectionState.value = 'error'
        }
        return
      }

      const nextAccountId = response.binding?.accountId?.trim() || null
      // 退登 / 换号：清了解卡布局提示，避免旧账号骨架串到新会话
      if (accountId.value !== nextAccountId || (!response.signedIn && signedIn.value)) {
        clearUnderstandingLayoutHint()
      }

      authStateKnown.value = true
      signedIn.value = response.signedIn
      accountEmail.value = response.email?.trim() ?? ''
      accountDisplayName.value = response.displayName?.trim() ?? ''
      hasInstallTrialToken.value = response.hasInstallTrialToken === true
      accountId.value = nextAccountId
      // savingSync / 用户刚切换：只跳过 syncEnabled；auth 字段与 ready 照常 settle
      if (!savingSync.value && syncEpochAtStart === syncEnabledWriteEpochCell.value) {
        syncEnabled.value = response.syncPrefs.enabled
      }
      // 称呼跟账号：登录态拉远端；未登录清空（本机旧值不覆盖账号）
      if (response.signedIn) {
        preferredName.value = response.preferredName?.trim() ?? preferredName.value
        // 称呼仅账户区需要远端补齐；其它栏用 auth 包内缓存即可
        if (activeSection.value === 'account') {
          void loadPreferredName()
        }
      } else {
        preferredName.value = ''
      }
      // auth 已 settle → 账号/使用情况/同步壳可独立填充，不再等远端瀑布
      if (isFirstRound) {
        accountSectionState.value = 'ready'
      }
      lastAuthContextFetchedAtMsCell.value = Date.now()

      const parallelTasks: Array<Promise<void>> = []
      if (plan.syncLocalCounts || plan.syncRemoteStatus) {
        parallelTasks.push(
          refreshSyncStatus({
            includeRemote: plan.syncRemoteStatus,
            forceRemote: forceSubscription
          })
        )
      }
      if (plan.subscription) {
        parallelTasks.push(
          loadSubscriptionStatus({
            forceRefresh: forceSubscription,
            ...(options?.subscriptionForceReason
              ? { forceReason: options.subscriptionForceReason }
              : {}),
            ...(options?.subscriptionReconcile ? { reconcile: true } : {})
          })
        )
      }
      if (plan.vaultInventory) {
        parallelTasks.push(loadVaultInventoryCounts())
      }
      if (response.signedIn) {
        parallelTasks.push(Promise.resolve(refreshLoginMigrationGate()))
        if (plan.hostedQuota) {
          parallelTasks.push(loadHostedQuota())
        }
        if (plan.accountDevices) {
          parallelTasks.push(loadAccountDevices())
        }
      } else {
        if (plan.hostedQuota) {
          parallelTasks.push(loadHostedQuota())
        }
        if (plan.accountDevices) {
          accountDevices.value = []
          accountDevicesState.value = 'ready'
          accountDevicesError.value = ''
        }
      }
      await Promise.all(parallelTasks)
    } catch {
      if (seq !== authContextReadSeqCell.value) {
        return
      }
      showToastError(t('settings_error_auth_state'))
      if (isFirstRound) {
        accountSectionState.value = 'error'
      }
    }
  }

  /** 从其它标签（如官网登录 / 结账 / portal）返回时刷新同步相关登录态。 */
  function refreshSyncContextOnVisible() {
    const snapshot = subscriptionSnapshot.value
    const subscriptionStale = !snapshot || !isSubscriptionSnapshotSoftFresh(snapshot)
    const authStale = isSoftFreshWindowExpired(
      lastAuthContextFetchedAtMsCell.value,
      AUTH_REVALIDATE_MIN_INTERVAL_MS
    )
    const awaitingReturn = awaitingWebsiteReturn.value
    // 普通切标签：仅当前账户相关分区且过期才刷；外跳返回强制
    const sectionAllows = Boolean(awaitingReturn) || sectionNeedsAuthContext(activeSection.value)
    const shouldRefresh =
      sectionAllows &&
      shouldRefreshSyncContextOnVisibility({
        documentVisible: document.visibilityState === 'visible',
        awaitingWebsiteReturn: awaitingReturn,
        authOrSubscriptionStale: authStale || subscriptionStale
      })
    if (!shouldRefresh) {
      return
    }
    if (
      shouldSkipVisibilitySyncRetry({
        awaitingWebsiteReturn: awaitingReturn,
        lastAttemptAtMs: lastVisibilitySyncAttemptAtMsCell.value
      })
    ) {
      return
    }
    const returnRefresh = resolveWebsiteReturnSubscriptionRefresh(awaitingReturn)
    awaitingWebsiteReturn.value = null
    lastVisibilitySyncAttemptAtMsCell.value = Date.now()
    // 外跳返回：透传 forceReason / reconcile；不再外加 then 二次 loadSubscriptionStatus
    void loadSyncContext({
      forceSubscription: returnRefresh.force,
      forceAuthContext: returnRefresh.force || sectionNeedsAuthContext(activeSection.value),
      ...(returnRefresh.forceReason ? { subscriptionForceReason: returnRefresh.forceReason } : {}),
      ...(returnRefresh.reconcile ? { subscriptionReconcile: true } : {})
    })
  }

  function handleDocumentVisibilityChange() {
    refreshCommandsIfReturnedFromShortcuts()
    refreshSyncContextOnVisible()
    if (document.visibilityState === 'visible' && activeSection.value === 'capture') {
      void loadChromeBookmarkImportStatus()
    }
  }

  return {
    scheduleSyncRuntimeStaleHeal,
    refreshSyncStatus,
    loadSyncContext,
    refreshSyncContextOnVisible,
    handleDocumentVisibilityChange
  }
}
