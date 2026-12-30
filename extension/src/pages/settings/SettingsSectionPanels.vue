<script setup lang="ts">
import { computed, inject, type ComponentPublicInstance } from 'vue'
import { resolveInterfaceAnimationEnabled } from '@/core/settings/interface-animation'
import { prefersReducedMotion } from '@/ui/prefers-reduced-motion'
import {
  SETTINGS_HASH_ACCOUNT_DEVICES,
  SETTINGS_HASH_BEHAVIOR_IMPORT,
  SETTINGS_HASH_CHROME_BOOKMARK_SYNC
} from '@/core/settings/settings-sections'
import { PREFERRED_NAME_MAX_LENGTH } from '@/core/identity/preferred-name'
import AppInput from '@/ui/AppInput.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppAccountIdentityChip from '@/ui/AppAccountIdentityChip.vue'
import { resolveUiLocale, type UiLocalePreference } from '@/core/i18n/ui-locale'
import { formatLocalizedDateTime } from '@/infrastructure/i18n/format-vault-saved-at'
import { getUILanguage } from '@/infrastructure/i18n/t'
import AppButton from '@/ui/AppButton.vue'
import AppButtonGroup from '@/ui/AppButtonGroup.vue'
import AppFieldRow from '@/ui/AppFieldRow.vue'
import AppOutlinedGroupLabel from '@/ui/AppOutlinedGroupLabel.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import AppMicroConfirm from '@/ui/AppMicroConfirm.vue'
import AppLinearProgress from '@/ui/AppLinearProgress.vue'
import AppSpinner from '@/ui/AppSpinner.vue'
import AppRadioGroup from '@/ui/AppRadioGroup.vue'
import AppSwitch from '@/ui/AppSwitch.vue'
import { formatRemainingQuotaPercentLabel, resolveQuotaMeterState } from '@/ui/quota-meter-state'
import SelectionToolbarActionsEditor from '@/pages/settings/SelectionToolbarActionsEditor.vue'
import SettingsAccentPicker from '@/pages/settings/SettingsAccentPicker.vue'
import SettingsColorModePicker from '@/pages/settings/SettingsColorModePicker.vue'
import SettingsPersonalizationPanel from '@/pages/settings/SettingsPersonalizationPanel.vue'
import {
  formatDualThreadLearningTimingMs,
  resolveDualThreadLearningLabel
} from '@/pages/settings/dual-thread-learning-label'
import {
  shouldShowAccountSyncProHint,
  type SettingsPageController
} from '@/pages/settings/use-settings-page'
import type { AccountDeviceListItem } from '@/core/messaging/account-sync-messages'

defineOptions({ name: 'SettingsSectionPanels' })

const page = inject<SettingsPageController>('settingsPage')!

/** 模板 ref 绑定：controller 内为 Ref，须写 .value。 */
function bindRestoreFileInput(el: Element | ComponentPublicInstance | null): void {
  page.restoreFileInputRef.value = el as HTMLInputElement | null
}

/** 称呼输入框实例（聚焦全选）。 */
function bindPreferredNameInput(el: Element | ComponentPublicInstance | null): void {
  page.preferredNameInputRef.value = el as {
    focus: () => void
    inputEl?: HTMLInputElement | null
  } | null
}

const {
  accountDisplayName,
  preferredName,
  preferredNameEditable,
  preferredNameEditing,
  preferredNameDraft,
  preferredNameError,
  savingPreferredName,
  startEditPreferredName,
  cancelEditPreferredName,
  savePreferredName,
  onPreferredNameBlur,
  onPreferredNameKeydown,
  onPreferredNameDraftInput,
  accountEmail,
  accountSectionState,
  accountDevices,
  accountDevicesState,
  accountDevicesError,
  accountDevicesBusyId,
  accountDeviceRenameId,
  accountDeviceRenameDraft,
  accountDeviceRenameError,
  loadAccountDevices,
  startRenameAccountDevice,
  cancelRenameAccountDevice,
  saveRenameAccountDevice,
  openRevokeDeviceDialog,
  managePlanBusy,
  managePlanError,
  openManagePlanPortal,
  markAwaitingWebsiteReturn,
  activeSection,
  openSettingsSection,
  bookmarkInventoryCount,
  excerptInventoryCount,
  aiFeaturesEnabled,
  contentExtractEnabled,
  contentExtractBeyondScanCapVisible,
  linkStatusSweepEnabled,
  chromeBookmarkImportStatusCopy,
  chromeBookmarkImportStatusKind,
  chromeBookmarkImportProgressValue,
  chromeBookmarkSyncEnabled,
  commandRows,
  commandsError,
  commandsState,
  dataWorking,
  exportWorking,
  handleAiFeaturesToggle,
  handleContentExtractToggle,
  handleLinkStatusSweepToggle,
  handleChromeBookmarkSyncToggle,
  handleBehaviorHistoryToggle,
  handleClearBehaviorHistory,
  handleSignIn,
  trialEmbedLimit,
  trialEmbedRemaining,
  trialLlmUsed,
  trialLlmLimit,
  handleClearLocalMemory,
  handleClearLocalRecallAdaptation,
  handleRecallOutcomePairSoftAdjustToggle,
  handleDeleteCloudMemory,
  handleExportLocalMemory,
  mediaUsageTotalBytes,
  mediaUsageBlobCount,
  mediaUsageSoftQuotaBytes,
  mediaUsageOverSoftQuota,
  mediaUsageState,
  mediaUsageClearWorking,
  handleClearPagePreviewCache,
  handleMcpReadOnlyToggle,
  handleDualThreadLocalLearningToggle,
  handleDualThreadContributeToggle,
  handleDeleteDualThreadContributedSketches,
  handleOpenShortcutsPage,
  handlePickRestoreBackupFile,
  handleRestoreBackupFileSelected,
  pendingRestoreFile,
  restoreError,
  handleSelectionToolbarActionToggle,
  handleSelectionToolbarActionsReorder,
  handleVoiceRecallOpenToggle,
  handleCaptureEchoToggle,
  handleVoiceResultNotificationToggle,
  handleSyncToggle,
  handleUiLocalePreferenceChange,
  handleColorModePreferenceChange,
  handleAccentPreferenceChange,
  hostedQuotaError,
  hostedQuotaUsed,
  hostedQuotaLimit,
  hostedQuotaDailyUsed,
  hostedQuotaDailyLimit,
  loadHostedQuota,
  loadVaultInventoryCounts,
  vaultInventoryError,
  identityState,
  authStateKnown,
  mcpReadOnlyEnabled,
  recallOutcomePairSoftAdjustEnabled,
  dualThreadLocalLearningEnabled,
  dualThreadContributeAggregatesEnabled,
  dualThreadLearningSketch,
  dualThreadLearningLoading,
  dualThreadLearningError,
  loadDualThreadLearningStatus,
  dualThreadDeleteWorking,
  dualThreadDeleteError,
  dualThreadContributeDisabled,
  dualThreadContributeGateText,
  dualThreadLastContributionText,
  dualThreadLearningHasAttributions,
  openDeleteAccountDialog,
  openShortcutsError,
  openSignOutDialog,
  openingSignOut,
  openingShortcuts,
  faqUrl,
  pricingUrl,
  privacyPolicyUrl,
  restoreWorking,
  supportUrl,
  savingAiFeatures,
  savingContentExtract,
  savingLinkStatusSweep,
  savingChromeBookmarkSync,
  loadCommands,
  loadSyncContext,
  loadUserSettings,
  behaviorHistoryEnabled,
  savingBehaviorHistory,
  behaviorClearBusy,
  behaviorClearDone,
  behaviorImportStatusCopy,
  showBehaviorImportProgress,
  syncStatusView,
  syncProgressPresentation,
  syncIconSpinning,
  syncRuntime,
  syncRuntimeKnown,
  handleSyncStatusRefreshClick,
  savingMcpReadOnly,
  savingRecallOutcomeSoftAdjust,
  savingDualThreadLocalLearning,
  savingDualThreadContribute,
  savingSync,
  syncToggleDisabled,
  savingUiLocale,
  savingColorMode,
  savingAccent,
  savingInterfaceAnimation,
  selectionToolbarActions,
  selectionToolbarActionsDisabled,
  selectionAutoTitleEnabled,
  savingSelectionAutoTitle,
  selectionAutoTitleToggleDisabled,
  handleSelectionAutoTitleToggle,
  voiceRecallOpenEnabled,
  savingVoiceRecallOpen,
  captureEchoEnabled,
  savingCaptureEcho,
  voiceResultNotificationEnabled,
  savingVoiceResultNotification,
  uiLocalePreference,
  colorModePreference,
  accentPreference,
  interfaceAnimationPreference,
  handleInterfaceAnimationToggle,
  settingsError,
  settingsState,
  signedIn,
  signingIn,
  signingOut,
  subscriptionIsPro,
  subscriptionKnown,
  subscriptionState,
  subscriptionSnapshot,
  syncEnabled,
  syncLastCompletedAtLabel,
  syncLocalCount,
  syncRemoteCount,
  syncStatusKnown,
  syncStatusError,
  refreshSyncStatus,
  hasClearableLocalResidue,
  assetPreferenceMergeBlocked,
  pushDeadLetterCount,
  pushDeadLetterSampleId,
  showImagePrivacyReconfirm,
  confirmImagePrivacySync,
  savingImagePrivacyAck,
  t,
  termsOfServiceUrl
} = page

/** AppRadioGroup 发出 string；收窄为 UiLocalePreference 再写入设置。 */
function onUiLocaleRadioChange(value: string): void {
  void handleUiLocalePreferenceChange(value as UiLocalePreference)
}

/** 开关显示有效态：system + 系统减动效 → 关；其余按偏好。 */
const interfaceAnimationSwitchValue = computed(() =>
  resolveInterfaceAnimationEnabled(interfaceAnimationPreference.value, prefersReducedMotion())
)

/** 非匿名账号月额度条态（数据未到则为 null）。 */
const accountQuotaMeter = computed(() => {
  if (hostedQuotaUsed.value === null || hostedQuotaLimit.value === null) {
    return null
  }
  return resolveQuotaMeterState({
    used: hostedQuotaUsed.value,
    limit: hostedQuotaLimit.value,
    dailyUsed: hostedQuotaDailyUsed.value ?? 0,
    dailyLimit: hostedQuotaDailyLimit.value ?? 0,
    lifetime: false
  })
})

/** 媒体字节 → 可读 MB（一位小数）。 */
function formatMediaBytes(bytes: number): string {
  const mb = bytes / (1024 * 1024)
  if (mb < 0.1 && bytes > 0) {
    return '<0.1'
  }
  return mb.toFixed(1)
}

/** 媒体用量相对 500MB 软线的 0–1 进度（可超过 1，条截到 1）。 */
const mediaUsageMeterRatio = computed(() => {
  if (
    mediaUsageTotalBytes.value == null ||
    mediaUsageSoftQuotaBytes.value == null ||
    mediaUsageSoftQuotaBytes.value <= 0
  ) {
    return null
  }
  return Math.min(1, mediaUsageTotalBytes.value / mediaUsageSoftQuotaBytes.value)
})

/** 月额度文案全文（已用 / 上限；剩余占比改进行内）。 */
const accountQuotaMonthText = computed(() => {
  if (hostedQuotaUsed.value === null || hostedQuotaLimit.value === null) {
    return ''
  }
  return t('settings_quota_meter_month', [
    String(hostedQuotaUsed.value),
    String(hostedQuotaLimit.value)
  ])
})

/** 月额度剩余占比百分比（与进度条同口径）；limit≤0 不显示。 */
const accountQuotaRemainingPctLabel = computed(() => {
  if (hostedQuotaUsed.value === null || hostedQuotaLimit.value === null) {
    return null
  }
  return formatRemainingQuotaPercentLabel(hostedQuotaUsed.value, hostedQuotaLimit.value)
})

/** 月额度进度条 aria-valuetext：完整可读句（含剩余占比）。 */
const accountQuotaAriaValueText = computed(() => {
  const base = accountQuotaMonthText.value
  const pct = accountQuotaRemainingPctLabel.value
  if (!base) {
    return ''
  }
  return pct ? `${base} · ${pct}` : base
})

/** 试用终身额度条态。 */
const trialQuotaMeter = computed(() => {
  if (trialLlmUsed.value === null || trialLlmLimit.value === null) {
    return null
  }
  return resolveQuotaMeterState({
    used: trialLlmUsed.value,
    limit: trialLlmLimit.value,
    dailyUsed: hostedQuotaDailyUsed.value ?? 0,
    dailyLimit: hostedQuotaDailyLimit.value ?? 0,
    lifetime: true
  })
})

/** 试用额度文案全文（已用 / 上限；剩余占比改进行内）。 */
const trialQuotaText = computed(() => {
  if (trialLlmUsed.value === null || trialLlmLimit.value === null) {
    return ''
  }
  return t('settings_quota_meter_trial', [String(trialLlmUsed.value), String(trialLlmLimit.value)])
})

/** 试用额度剩余占比百分比（与进度条同口径）；limit≤0 不显示。 */
const trialQuotaRemainingPctLabel = computed(() => {
  if (trialLlmUsed.value === null || trialLlmLimit.value === null) {
    return null
  }
  return formatRemainingQuotaPercentLabel(trialLlmUsed.value, trialLlmLimit.value)
})

/** 试用额度进度条 aria-valuetext：完整可读句（含剩余占比）。 */
const trialQuotaAriaValueText = computed(() => {
  const base = trialQuotaText.value
  const pct = trialQuotaRemainingPctLabel.value
  if (!base) {
    return ''
  }
  return pct ? `${base} · ${pct}` : base
})

/** 同步区：是否渲染「云同步需要 Pro」提示。 */
const showAccountSyncProHint = computed(() =>
  shouldShowAccountSyncProHint({
    subscriptionKnown: subscriptionKnown.value,
    signedIn: signedIn.value,
    subscriptionIsPro: subscriptionIsPro.value
  })
)

/** 使用情况：套餐周期日文案（续订 / 到期）。 */
const subscriptionPeriodEndLabel = computed(() => {
  const end = subscriptionSnapshot.value?.currentPeriodEnd
  if (!end) {
    return ''
  }
  return formatLocalizedDateTime(end)
})

/**
 * 套餐档位读屏名（与账户身份签同词；UI 用 AppAccountIdentityChip）。
 * unknown / 未就绪：空串，禁止用 trial 等档位文案冒充。
 */
const planTierLabel = computed(() => {
  switch (identityState.value) {
    case 'pro':
      return t('settings_subscription_tier_pro')
    case 'free':
      return t('settings_subscription_tier_free')
    case 'trial':
      return t('account_identity_trial')
    default:
      return ''
  }
})

/**
 * 套餐行仍在飞：subscriptionKnown 时直出档位（含本机快照）；
 * 未知才 pending。禁止仅因 accountSectionState loading 盖住已有档位。
 */
const planTierPending = computed(() => {
  if (subscriptionKnown.value) {
    return false
  }
  if (!authStateKnown.value || accountSectionState.value === 'loading') {
    return true
  }
  if (signedIn.value && subscriptionState.value === 'loading') {
    return true
  }
  return false
})

/** Pro 周期行文案（续订 / 到期）；无日则空。 */
const subscriptionPeriodHintText = computed(() => {
  if (!subscriptionPeriodEndLabel.value) {
    return ''
  }
  return subscriptionSnapshot.value?.cancelAtPeriodEnd
    ? t('settings_usage_plan_ends', [subscriptionPeriodEndLabel.value])
    : t('settings_usage_plan_renews', [subscriptionPeriodEndLabel.value])
})

/**
 * 当前套餐 hint 槽：Pro 不占 hint（签与 CTA 同行对齐）；
 * free / trial / 未登录提示才定高。
 */
const showPlanHintSlot = computed(() => {
  if (planTierPending.value) {
    return false
  }
  if (!signedIn.value || identityState.value === 'unknown') {
    return true
  }
  return identityState.value === 'free' || identityState.value === 'trial'
})

/** 用量限额底：Pro 续订/到期日行（无日且非加载不挂）。 */
const showSubscriptionPeriodFooter = computed(() => {
  if (identityState.value !== 'pro') {
    return false
  }
  if (subscriptionPeriodHintText.value) {
    return true
  }
  return planTierPending.value || (!subscriptionKnown.value && signedIn.value)
})

/**
 * 账户字段：loading 但本机快照已有非空值 → 直出；无快照/未知 → 骨架。
 * ready 后空值走缺省符，禁止猜测。
 */
function showAccountSnapshotField(value: string): boolean {
  return authStateKnown.value && signedIn.value && value.trim().length > 0
}

const showPreferredNameSkeleton = computed(
  () => accountSectionState.value !== 'ready' && !showAccountSnapshotField(preferredName.value)
)

const showAccountDisplayNameSkeleton = computed(
  () => accountSectionState.value !== 'ready' && !showAccountSnapshotField(accountDisplayName.value)
)

const showAccountEmailSkeleton = computed(
  () => accountSectionState.value !== 'ready' && !showAccountSnapshotField(accountEmail.value)
)

/** 称呼编辑：ready 前禁用/隐藏，防对旧快照值编辑 */
const showPreferredNameEdit = computed(
  () => preferredNameEditable.value && accountSectionState.value === 'ready'
)

/** 套餐跳转读屏：有档位才带档位名；pending/unknown 只用分区名。 */
const planTierNavAria = computed(() => {
  if (planTierLabel.value) {
    return t('settings_account_plan_nav_aria', [planTierLabel.value])
  }
  return t('settings_tab_plan_usage')
})

/** 阶段分组 → 用户面文案（说结果不说机制）。 */
function syncPhaseGroupLabel(
  group: 'align' | 'pull' | 'push' | 'asset' | 'media' | null | undefined
): string {
  switch (group) {
    case 'align':
      return t('settings_sync_phase_align')
    case 'pull':
      return t('settings_sync_phase_pull')
    case 'push':
      return t('settings_sync_phase_push')
    case 'asset':
      return t('settings_sync_phase_asset')
    case 'media':
      return t('settings_sync_phase_media')
    default:
      return t('settings_sync_now_working')
  }
}

/**
 * 状态行文案：四态 + 空槽。
 * running：counted = 阶段名 + 原始 processed/total；
 * unknown（含满条收起 / 无计数段）= 当前阶段文案（现有 phase i18n）；无 phase 则通用「正在同步…」。
 */
const syncStatusText = computed(() => {
  const view = syncStatusView.value
  const progress = syncProgressPresentation.value
  switch (view.kind) {
    case 'running': {
      if (progress.mode === 'counted') {
        if (progress.phaseGroup === 'media') {
          const remaining = Math.max(0, progress.total - progress.processed)
          return t('settings_sync_media_progress_counts', [
            syncPhaseGroupLabel('media'),
            String(remaining),
            String(progress.total)
          ])
        }
        return t('settings_sync_progress_phase_counts', [
          syncPhaseGroupLabel(progress.phaseGroup),
          String(progress.processed),
          String(progress.total)
        ])
      }
      if (progress.mode === 'unknown') {
        return syncPhaseGroupLabel(progress.phaseGroup)
      }
      return t('settings_sync_now_working')
    }
    case 'error': {
      // 失败明示：有可映射 lastErrorCode 时说结果；否则通用「失败+点图标重试」
      const code = syncRuntime.value?.lastErrorCode?.trim()
      if (code === 'SYNC_INCREMENTAL_OFFLINE') {
        return t('settings_error_sync_incremental_offline')
      }
      if (code === 'SYNC_INCREMENTAL_FAILED') {
        return t('settings_error_sync_incremental')
      }
      if (code === 'SYNC_PULL_LIMIT_EXCEEDED') {
        return t('settings_error_sync_pull_limit_exceeded')
      }
      if (code === 'SYNC_PULL_COUNT_MISMATCH') {
        return t('settings_error_sync_pull_count_mismatch')
      }
      return t('settings_sync_status_failed')
    }
    case 'last': {
      const time = view.lastCompletedAt ? formatLocalizedDateTime(view.lastCompletedAt) : ''
      return time ? t('settings_sync_last_pulled', [time]) : t('settings_sync_never')
    }
    case 'never':
      return t('settings_sync_never')
    case 'empty':
    default:
      return ''
  }
})

/** counted 段进度条；未知段中间槽空置（加载由右侧按钮旋转表达）；空闲收起。 */
const syncProgressBar = computed(() => {
  const view = syncStatusView.value
  const progress = syncProgressPresentation.value
  if (view.kind === 'running' && progress.mode === 'counted') {
    return { value: progress.ratio, sheen: true }
  }
  if (view.kind === 'error' && progress.mode === 'counted') {
    return { value: progress.ratio, sheen: false }
  }
  return null
})

/** 设备行副文案：平台 · 浏览器 · 最近活跃（空段过滤）。 */
function formatAccountDeviceMeta(device: AccountDeviceListItem): string {
  return [
    device.platform,
    device.browserVersion,
    `${t('settings_account_devices_last_seen')} ${formatLocalizedDateTime(device.lastSeenAt)}`
  ]
    .filter(Boolean)
    .join(' · ')
}
</script>

<template>
  <template v-if="activeSection === 'capture'">
    <section class="settings-block" aria-labelledby="settings-capture-heading">
      <div class="settings-section-head">
        <h2 id="settings-capture-heading" class="settings-section-title">
          {{ t('settings_tab_capture_import') }}
        </h2>
      </div>

      <div
        class="settings-section-error-slot"
        data-testid="settings-section-error-slot"
        aria-live="polite"
      >
        <div
          v-if="settingsState === 'error'"
          class="settings-card-stack settings-section-error-slot__body"
        >
          <p class="settings-error" role="alert">
            {{ settingsError }}
          </p>
          <AppButton
            type="button"
            variant="outlined"
            class="settings-retry-btn"
            :title="t('action_retry')"
            :aria-label="t('action_retry')"
            @click="loadUserSettings"
          >
            <AppIcon name="refresh" size="18px" />
            <span>{{ t('action_retry') }}</span>
          </AppButton>
        </div>
      </div>

      <div class="settings-card-stack">
        <section
          class="settings-group app-outlined-group"
          :aria-label="t('settings_capture_group_save')"
        >
          <AppOutlinedGroupLabel>{{ t('settings_capture_group_save') }}</AppOutlinedGroupLabel>
          <div class="settings-group__card">
            <AppFieldRow
              :label="t('settings_toggle_selection_toolbar')"
              :info-tip="t('settings_toggle_selection_toolbar_tip')"
              :info-tip-aria-label="t('app_info_tip_more')"
            >
              <template #value>
                <SelectionToolbarActionsEditor
                  :actions="selectionToolbarActions"
                  :disabled="selectionToolbarActionsDisabled"
                  @toggle="handleSelectionToolbarActionToggle"
                  @reorder="handleSelectionToolbarActionsReorder"
                />
              </template>
            </AppFieldRow>
            <AppFieldRow
              :label="t('settings_toggle_selection_auto_title')"
              :hint="t('settings_toggle_selection_auto_title_hint')"
              :info-tip="t('settings_toggle_selection_auto_title_tip')"
              :info-tip-aria-label="t('app_info_tip_more')"
            >
              <template #value>
                <AppSwitch
                  :aria-label="t('settings_toggle_selection_auto_title')"
                  :model-value="selectionAutoTitleEnabled"
                  :busy="savingSelectionAutoTitle"
                  :disabled="selectionAutoTitleToggleDisabled"
                  confirm-channel="settings:switch:selection-auto-title"
                  @update:model-value="handleSelectionAutoTitleToggle"
                />
              </template>
            </AppFieldRow>
          </div>
        </section>

        <section
          class="settings-group app-outlined-group"
          :aria-label="t('settings_capture_group_chrome_bookmarks')"
        >
          <AppOutlinedGroupLabel>{{
            t('settings_capture_group_chrome_bookmarks')
          }}</AppOutlinedGroupLabel>
          <div class="settings-group__card">
            <AppFieldRow
              :id="SETTINGS_HASH_CHROME_BOOKMARK_SYNC"
              :label="t('settings_toggle_chrome_bookmark_sync')"
              :hint="t('settings_chrome_bookmark_sync_intro')"
              :info-tip="t('settings_chrome_bookmark_sync_tip')"
              :info-tip-aria-label="t('app_info_tip_more')"
            >
              <template #value>
                <AppSwitch
                  :aria-label="t('settings_toggle_chrome_bookmark_sync')"
                  :model-value="chromeBookmarkSyncEnabled"
                  :busy="savingChromeBookmarkSync"
                  :disabled="settingsState !== 'ready'"
                  confirm-channel="settings:switch:chrome-bookmark-sync"
                  @update:model-value="handleChromeBookmarkSyncToggle"
                />
              </template>
            </AppFieldRow>
            <p
              v-if="chromeBookmarkImportStatusKind !== 'none'"
              :class="[
                chromeBookmarkImportStatusKind === 'query_failed' ||
                chromeBookmarkImportStatusKind === 'failed'
                  ? 'settings-error'
                  : 'settings-section-copy',
                'settings-group__status'
              ]"
              :role="
                chromeBookmarkImportStatusKind === 'query_failed' ||
                chromeBookmarkImportStatusKind === 'failed'
                  ? 'alert'
                  : 'status'
              "
            >
              {{ chromeBookmarkImportStatusCopy }}
            </p>
            <AppLinearProgress
              v-if="chromeBookmarkImportProgressValue !== null"
              class="settings-long-running-progress"
              :value="chromeBookmarkImportProgressValue"
              :sheen="true"
              :aria-label="chromeBookmarkImportStatusCopy"
            />
            <AppSpinner
              v-else-if="chromeBookmarkImportStatusKind === 'running'"
              class="settings-long-running-progress settings-long-running-spinner"
              size="var(--text-body)"
              :aria-label="chromeBookmarkImportStatusCopy"
            />
          </div>
        </section>
      </div>
      <p v-if="settingsState === 'ready' && settingsError" class="settings-error" role="alert">
        {{ settingsError }}
      </p>
    </section>
  </template>

  <template v-else-if="activeSection === 'shortcuts'">
    <section class="settings-block" aria-labelledby="settings-shortcuts-heading">
      <div class="settings-section-head">
        <h2 id="settings-shortcuts-heading" class="settings-section-title">
          {{ t('settings_tab_shortcuts') }}
        </h2>
      </div>

      <template v-if="commandsState === 'error'">
        <div class="settings-card-stack">
          <p class="settings-error" role="alert">
            {{ commandsError }}
          </p>
          <AppButton
            type="button"
            variant="outlined"
            class="settings-retry-btn"
            :title="t('action_retry')"
            :aria-label="t('action_retry')"
            @click="loadCommands"
          >
            <AppIcon name="refresh" size="18px" />
            <span>{{ t('action_retry') }}</span>
          </AppButton>
        </div>
      </template>

      <div class="settings-card-stack">
        <section class="settings-group" :aria-label="t('settings_tab_shortcuts')">
          <div class="settings-group__card">
            <ul class="settings-command-list">
              <li v-for="row in commandRows" :key="row.name" class="settings-command-row">
                <div class="settings-command-meta">
                  <p class="settings-command-title">{{ row.title }}</p>
                </div>
                <p
                  class="settings-command-shortcut"
                  :class="{ 'settings-command-shortcut--unbound': row.unbound }"
                >
                  {{ row.shortcutLabel }}
                </p>
              </li>
            </ul>

            <AppFieldRow
              :label="t('settings_voice_recall_open_title')"
              :hint="t('settings_voice_recall_open_hint')"
              :info-tip="t('settings_voice_recall_open_tip')"
              :info-tip-aria-label="t('app_info_tip_more')"
            >
              <template #value>
                <AppSwitch
                  :aria-label="t('settings_voice_recall_open_title')"
                  :model-value="voiceRecallOpenEnabled"
                  :busy="savingVoiceRecallOpen"
                  :disabled="settingsState !== 'ready'"
                  confirm-channel="settings:switch:voice-recall-open"
                  @update:model-value="handleVoiceRecallOpenToggle"
                />
              </template>
            </AppFieldRow>

            <!-- 无左栏 label：右对齐外跳钮，icon + 文案自明 -->
            <div class="settings-shortcuts-open-row">
              <AppButton
                type="button"
                variant="outlined"
                :disabled="openingShortcuts"
                :aria-busy="openingShortcuts ? 'true' : undefined"
                :title="
                  openingShortcuts
                    ? t('settings_opening_shortcuts')
                    : t('settings_open_shortcuts_action')
                "
                :aria-label="
                  openingShortcuts
                    ? t('settings_opening_shortcuts')
                    : t('settings_open_shortcuts_action')
                "
                @click="handleOpenShortcutsPage"
              >
                <AppIcon name="open_in_new" size="18px" />
                <span>{{
                  openingShortcuts
                    ? t('settings_opening_shortcuts')
                    : t('settings_open_shortcuts_action')
                }}</span>
              </AppButton>
            </div>
          </div>
        </section>
      </div>
      <p v-if="openShortcutsError" class="settings-error" role="alert">
        {{ openShortcutsError }}
      </p>
    </section>
  </template>

  <template v-else-if="activeSection === 'account'">
    <section class="settings-block" aria-labelledby="settings-account-heading">
      <div class="settings-section-head">
        <h2 id="settings-account-heading" class="settings-section-title">
          {{ t('settings_tab_account') }}
        </h2>
        <!-- 动作槽恒在：身份未定不渲染按钮但锁行高；标题对齐不依赖按钮存在（§5.6 规则 7） -->
        <div
          class="settings-section-head__action-slot"
          :aria-hidden="!(accountSectionState === 'ready' && signedIn) ? 'true' : undefined"
        >
          <AppButton
            v-if="accountSectionState === 'ready' && signedIn"
            type="button"
            variant="outlined"
            class="settings-section-head__action"
            :title="
              openingSignOut || signingOut
                ? t('settings_account_signing_out')
                : t('settings_account_sign_out')
            "
            :aria-label="
              openingSignOut || signingOut
                ? t('settings_account_signing_out')
                : t('settings_account_sign_out')
            "
            :disabled="savingSync || openingSignOut || signingOut"
            :aria-busy="openingSignOut || signingOut ? 'true' : undefined"
            @click="openSignOutDialog"
          >
            <AppIcon name="logout" size="18px" />
            <span>{{
              openingSignOut || signingOut
                ? t('settings_account_signing_out')
                : t('settings_account_sign_out')
            }}</span>
          </AppButton>
        </div>
      </div>

      <template v-if="accountSectionState === 'error'">
        <div class="settings-card-stack">
          <p class="settings-error" role="alert">{{ t('settings_error_auth_state') }}</p>
          <AppButton
            type="button"
            variant="outlined"
            class="settings-retry-btn"
            :title="t('action_retry')"
            :aria-label="t('action_retry')"
            @click="loadSyncContext"
          >
            <AppIcon name="refresh" size="18px" />
            <span>{{ t('action_retry') }}</span>
          </AppButton>
        </div>
      </template>

      <div class="settings-card-stack">
        <!--
            登录 CTA 槽（仅 signed_out 挂 DOM；拓扑由本机快照首帧定）：
            · signed_in：不渲染
            · signed_out：登录提示 + 登录按钮；详细信息整块不渲染（无空壳）
            · pending（!authStateKnown）：不挂槽；详细信息仍挂骨架槽，signed_in 只填充
          -->
        <div
          v-if="authStateKnown && !signedIn"
          class="settings-sign-in-row"
          data-testid="settings-sign-in-slot"
          data-account-auth="signed_out"
        >
          <p class="settings-section-copy">{{ t('settings_account_sign_in_hint') }}</p>
          <AppButton
            type="button"
            variant="tonal"
            :busy="signingIn"
            :busy-label="t('settings_account_signing_in')"
            @click="handleSignIn"
          >
            <AppIcon name="account_circle" size="18px" />
            <span>{{ t('nav_sign_in') }}</span>
          </AppButton>
        </div>

        <!-- 详细信息：pending 或已登录才挂；未登录确认后整块不渲染（称呼/名/邮箱/套餐） -->
        <section
          v-if="signedIn || !authStateKnown"
          class="settings-group app-outlined-group"
          data-testid="settings-account-details"
          :aria-label="t('settings_account_details_heading')"
        >
          <AppOutlinedGroupLabel>{{ t('settings_account_details_heading') }}</AppOutlinedGroupLabel>
          <div class="settings-group__card">
            <!-- 称呼：账号资料；行内编辑；与 displayName 解耦、无兜底 -->
            <AppFieldRow :label="t('settings_account_preferred_name')">
              <template #value>
                <!-- 无快照：骨架；有快照：loading 直出；ready 后可编辑 -->
                <div
                  v-if="showPreferredNameSkeleton"
                  class="settings-preferred-name-value"
                  aria-hidden="true"
                  data-testid="settings-preferred-name-skeleton"
                >
                  <span class="settings-value-slot__line settings-value-slot__line--mid" />
                </div>
                <div
                  v-else-if="preferredNameEditing && accountSectionState === 'ready'"
                  class="settings-preferred-name-value settings-preferred-name-value--editing"
                >
                  <AppInput
                    :ref="bindPreferredNameInput"
                    class="settings-preferred-name-input"
                    :model-value="preferredNameDraft"
                    :aria-label="t('settings_account_preferred_name')"
                    :placeholder="t('settings_account_preferred_name_placeholder')"
                    :maxlength="PREFERRED_NAME_MAX_LENGTH"
                    :disabled="savingPreferredName"
                    :invalid="Boolean(preferredNameError)"
                    @update:model-value="onPreferredNameDraftInput"
                    @blur="onPreferredNameBlur"
                    @keydown="onPreferredNameKeydown"
                  />
                  <AppButtonGroup
                    class="settings-preferred-name-actions"
                    justify="end"
                    :wrap="false"
                  >
                    <span
                      v-if="preferredNameError"
                      class="settings-preferred-name-error"
                      role="alert"
                      >{{ preferredNameError }}</span
                    >
                    <AppIconButton
                      type="button"
                      :disabled="savingPreferredName"
                      :aria-busy="savingPreferredName ? 'true' : undefined"
                      :title="
                        preferredNameError
                          ? t('action_retry')
                          : t('settings_account_devices_rename_save')
                      "
                      :aria-label="
                        preferredNameError
                          ? t('action_retry')
                          : t('settings_account_devices_rename_save')
                      "
                      data-testid="settings-preferred-name-save"
                      @click="savePreferredName"
                    >
                      <AppMicroConfirm channel="settings:rename-preferred-name-save" size="18px">
                        <AppIcon :name="preferredNameError ? 'refresh' : 'check'" size="18px" />
                      </AppMicroConfirm>
                    </AppIconButton>
                    <AppIconButton
                      type="button"
                      :disabled="savingPreferredName"
                      :title="t('settings_account_devices_rename_cancel')"
                      :aria-label="t('settings_account_devices_rename_cancel')"
                      data-testid="settings-preferred-name-cancel"
                      @click="cancelEditPreferredName"
                    >
                      <AppIcon name="close" size="18px" />
                    </AppIconButton>
                  </AppButtonGroup>
                </div>
                <div
                  v-else
                  class="settings-preferred-name-value"
                  data-testid="settings-preferred-name-value"
                >
                  <span
                    class="settings-preferred-name-text"
                    :class="{
                      'settings-preferred-name-text--empty': !preferredName
                    }"
                  >
                    {{ preferredName || t('settings_account_preferred_name_placeholder') }}
                  </span>
                  <AppIconButton
                    v-if="showPreferredNameEdit"
                    type="button"
                    :title="t('settings_account_preferred_name_edit')"
                    :aria-label="t('settings_account_preferred_name_edit')"
                    :disabled="savingPreferredName"
                    @click="startEditPreferredName"
                  >
                    <AppMicroConfirm channel="settings:rename-preferred-name" size="18px">
                      <AppIcon name="edit_note" size="18px" />
                    </AppMicroConfirm>
                  </AppIconButton>
                </div>
              </template>
            </AppFieldRow>

            <AppFieldRow :label="t('settings_account_name')">
              <template #value>
                <template v-if="showAccountDisplayNameSkeleton">
                  <span
                    class="settings-value-slot__line settings-value-slot__line--mid"
                    aria-hidden="true"
                    data-testid="settings-account-name-skeleton"
                  />
                </template>
                <template v-else-if="signedIn && accountDisplayName">{{
                  accountDisplayName
                }}</template>
                <span v-else class="settings-value-empty" aria-hidden="true">—</span>
              </template>
            </AppFieldRow>

            <AppFieldRow :label="t('settings_account_email')">
              <template #value>
                <template v-if="showAccountEmailSkeleton">
                  <span
                    class="settings-value-slot__line settings-value-slot__line--mid"
                    aria-hidden="true"
                    data-testid="settings-account-email-skeleton"
                  />
                </template>
                <template v-else-if="signedIn && accountEmail">{{ accountEmail }}</template>
                <span v-else class="settings-value-empty" aria-hidden="true">—</span>
              </template>
            </AppFieldRow>

            <AppFieldRow
              variant="nav"
              :label="t('settings_account_plan')"
              :title="t('settings_tab_plan_usage')"
              :aria-label="planTierNavAria"
              @click="openSettingsSection('plan_usage')"
            >
              <template #value>
                <span
                  class="settings-plan-tier-label"
                  :aria-busy="planTierPending ? 'true' : undefined"
                >
                  <!-- 始终用 chip 几何：pending 槽 → 确认后只填档位，禁空胶囊跳变 -->
                  <AppAccountIdentityChip
                    :state="identityState"
                    :pending="planTierPending"
                    variant="pill"
                  />
                </span>
              </template>
            </AppFieldRow>
          </div>
        </section>

        <section
          v-if="signedIn"
          :id="SETTINGS_HASH_ACCOUNT_DEVICES"
          class="settings-group app-outlined-group"
          :aria-label="t('settings_account_devices_heading')"
        >
          <AppOutlinedGroupLabel>{{ t('settings_account_devices_heading') }}</AppOutlinedGroupLabel>
          <div class="settings-group__card">
            <div class="settings-devices-body">
              <template v-if="accountDevicesState === 'error'">
                <div class="settings-field-retry" role="alert">
                  <p class="settings-error">
                    {{ accountDevicesError || t('settings_account_devices_load_failed') }}
                  </p>
                  <AppButton
                    type="button"
                    variant="outlined"
                    class="settings-retry-btn"
                    :title="t('action_retry')"
                    :aria-label="t('action_retry')"
                    @click="loadAccountDevices"
                  >
                    <AppIcon name="refresh" size="18px" />
                    <span>{{ t('action_retry') }}</span>
                  </AppButton>
                </div>
              </template>
              <template v-else-if="accountDevicesState === 'loading'">
                <div class="settings-field-row" aria-hidden="true">
                  <div class="settings-field-row__copy">
                    <span class="settings-value-slot__line settings-value-slot__line--mid" />
                    <span class="settings-value-slot__line settings-value-slot__line--short" />
                  </div>
                </div>
              </template>
              <template v-else-if="accountDevices.length === 0">
                <p class="settings-section-copy">{{ t('settings_account_devices_empty') }}</p>
              </template>
              <template v-else>
                <div
                  v-for="device in accountDevices"
                  :key="device.deviceId"
                  class="settings-field-row settings-device-row"
                  :class="{
                    'settings-device-row--editing': accountDeviceRenameId === device.deviceId
                  }"
                >
                  <div class="settings-field-row__copy">
                    <template v-if="accountDeviceRenameId === device.deviceId">
                      <AppInput
                        v-model="accountDeviceRenameDraft"
                        :aria-label="t('settings_account_devices_rename')"
                        :maxlength="64"
                        :invalid="Boolean(accountDeviceRenameError)"
                        :error="accountDeviceRenameError || ''"
                      />
                    </template>
                    <template v-else>
                      <p class="settings-field-row__label settings-device-row__name">
                        <span
                          class="settings-device-row__name-text ui-ellipsis"
                          :title="device.name"
                          >{{ device.name }}</span
                        >
                        <span v-if="device.isCurrent" class="settings-device-row__badge">
                          {{ t('settings_account_devices_current') }}
                        </span>
                      </p>
                      <p
                        class="settings-field-row__hint settings-device-row__meta"
                        :title="formatAccountDeviceMeta(device)"
                      >
                        {{ formatAccountDeviceMeta(device) }}
                      </p>
                    </template>
                  </div>
                  <template v-if="accountDeviceRenameId === device.deviceId">
                    <AppButtonGroup
                      class="settings-device-row__actions"
                      justify="end"
                      :wrap="false"
                    >
                      <AppIconButton
                        type="button"
                        :disabled="accountDevicesBusyId === device.deviceId"
                        :aria-busy="accountDevicesBusyId === device.deviceId ? 'true' : undefined"
                        :title="t('settings_account_devices_rename_save')"
                        :aria-label="t('settings_account_devices_rename_save')"
                        @click="saveRenameAccountDevice"
                      >
                        <AppMicroConfirm
                          :channel="`settings:rename-device-save:${device.deviceId}`"
                          size="18px"
                        >
                          <AppIcon name="check" size="18px" />
                        </AppMicroConfirm>
                      </AppIconButton>
                      <AppIconButton
                        type="button"
                        :disabled="accountDevicesBusyId === device.deviceId"
                        :title="t('settings_account_devices_rename_cancel')"
                        :aria-label="t('settings_account_devices_rename_cancel')"
                        @click="cancelRenameAccountDevice"
                      >
                        <AppIcon name="close" size="18px" />
                      </AppIconButton>
                    </AppButtonGroup>
                  </template>
                  <template v-else>
                    <AppButtonGroup
                      class="settings-device-row__actions"
                      justify="end"
                      :wrap="false"
                    >
                      <AppIconButton
                        type="button"
                        :disabled="Boolean(accountDevicesBusyId)"
                        :title="t('settings_account_devices_rename')"
                        :aria-label="t('settings_account_devices_rename')"
                        @click="startRenameAccountDevice(device)"
                      >
                        <AppMicroConfirm
                          :channel="`settings:rename-device:${device.deviceId}`"
                          size="18px"
                        >
                          <AppIcon name="edit_note" size="18px" />
                        </AppMicroConfirm>
                      </AppIconButton>
                      <AppButton
                        v-if="!device.isCurrent"
                        type="button"
                        variant="outlined"
                        tone="danger"
                        :disabled="Boolean(accountDevicesBusyId)"
                        :title="t('settings_account_devices_revoke')"
                        :aria-label="t('settings_account_devices_revoke')"
                        @click="openRevokeDeviceDialog(device)"
                      >
                        <AppIcon name="logout" size="18px" />
                        <span>{{ t('settings_account_devices_revoke') }}</span>
                      </AppButton>
                    </AppButtonGroup>
                  </template>
                </div>
              </template>
            </div>
          </div>
        </section>

        <section
          v-if="signedIn"
          class="settings-group"
          :aria-label="t('settings_privacy_delete_account')"
        >
          <div class="settings-group__card settings-group__card--danger">
            <AppFieldRow
              tone="danger"
              :label="t('settings_privacy_delete_account')"
              :hint="t('settings_privacy_delete_account_hint')"
            >
              <template #value>
                <AppButton
                  type="button"
                  variant="outlined"
                  tone="danger"
                  :title="
                    dataWorking
                      ? t('settings_privacy_working')
                      : t('settings_privacy_delete_account')
                  "
                  :aria-label="
                    dataWorking
                      ? t('settings_privacy_working')
                      : t('settings_privacy_delete_account')
                  "
                  :disabled="dataWorking || signingOut || savingSync"
                  :aria-busy="dataWorking ? 'true' : undefined"
                  @click="openDeleteAccountDialog"
                >
                  <AppIcon name="delete" size="18px" />
                  <span>{{
                    dataWorking
                      ? t('settings_privacy_working')
                      : t('settings_privacy_delete_account')
                  }}</span>
                </AppButton>
              </template>
            </AppFieldRow>
          </div>
        </section>
      </div>
    </section>
  </template>

  <template v-else-if="activeSection === 'plan_usage'">
    <section class="settings-block" aria-labelledby="settings-plan-usage-heading">
      <div class="settings-section-head">
        <h2 id="settings-plan-usage-heading" class="settings-section-title">
          {{ t('settings_tab_plan_usage') }}
        </h2>
      </div>

      <template v-if="accountSectionState === 'error'">
        <div class="settings-card-stack">
          <p class="settings-error" role="alert">{{ t('settings_error_auth_state') }}</p>
          <AppButton
            type="button"
            variant="outlined"
            class="settings-retry-btn"
            :title="t('action_retry')"
            :aria-label="t('action_retry')"
            @click="loadSyncContext"
          >
            <AppIcon name="refresh" size="18px" />
            <span>{{ t('action_retry') }}</span>
          </AppButton>
        </div>
      </template>

      <div class="settings-card-stack">
        <section
          class="settings-group app-outlined-group"
          :aria-label="t('settings_usage_current_plan')"
        >
          <AppOutlinedGroupLabel>{{ t('settings_usage_current_plan') }}</AppOutlinedGroupLabel>
          <div class="settings-group__card">
            <div class="settings-field-row">
              <div class="settings-field-row__copy">
                <p
                  class="settings-field-row__label settings-plan-tier-label"
                  :aria-busy="planTierPending ? 'true' : undefined"
                >
                  <!-- 与账户栏同构：身份签几何；pending 槽 → 确认后只填档位 -->
                  <AppAccountIdentityChip
                    :state="identityState"
                    :pending="planTierPending"
                    variant="pill"
                  />
                </p>
                <!-- Pro 不占 hint（签与 CTA 同行对齐）；free/trial/未登录才定高 -->
                <div
                  v-if="showPlanHintSlot"
                  class="settings-plan-hint-slot"
                  data-testid="settings-plan-hint-slot"
                >
                  <template v-if="!signedIn || identityState === 'unknown'">
                    <p class="settings-field-row__hint">
                      {{ t('settings_account_sign_in_hint') }}
                    </p>
                  </template>
                  <template v-else-if="identityState === 'free'">
                    <p class="settings-field-row__hint">
                      {{ t('settings_usage_plan_free_price') }}
                    </p>
                  </template>
                  <template v-else-if="identityState === 'trial'">
                    <p class="settings-field-row__hint">
                      {{
                        signedIn
                          ? t('settings_trial_account_hint')
                          : t('settings_trial_install_hint')
                      }}
                    </p>
                  </template>
                </div>
              </div>
              <!-- CTA 右侧 40px 槽恒在；pending 不猜档位、不挂幽灵钮文案 -->
              <div
                class="settings-field-row__value settings-plan-cta-slot"
                data-testid="settings-plan-cta-slot"
                :aria-hidden="planTierPending ? 'true' : undefined"
              >
                <AppButton
                  v-if="!planTierPending && identityState === 'pro'"
                  type="button"
                  variant="outlined"
                  :title="t('settings_usage_manage_plan')"
                  :busy="managePlanBusy"
                  :busy-label="t('settings_usage_manage_plan_opening')"
                  @click="openManagePlanPortal"
                >
                  {{ t('settings_usage_manage_plan') }}
                  <AppIcon name="open_in_new" size="14px" aria-hidden="true" />
                </AppButton>
                <AppButton
                  v-else-if="
                    !planTierPending &&
                    (identityState === 'free' || (!signedIn && identityState !== 'trial'))
                  "
                  type="button"
                  variant="outlined"
                  :title="t('settings_usage_view_plans')"
                  :href="pricingUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  @click="markAwaitingWebsiteReturn('upgrade')"
                >
                  {{ t('settings_usage_view_plans') }}
                  <AppIcon name="open_in_new" size="14px" aria-hidden="true" />
                </AppButton>
                <AppButton
                  v-else-if="!planTierPending && identityState === 'trial'"
                  type="button"
                  variant="filled"
                  :title="t('nav_sign_in')"
                  @click="handleSignIn"
                >
                  <AppIcon name="account_circle" size="18px" />
                  <span>{{ t('nav_sign_in') }}</span>
                </AppButton>
              </div>
            </div>
            <div v-if="managePlanError" class="settings-field-retry" role="alert">
              <p class="settings-error">{{ managePlanError }}</p>
              <AppButton
                type="button"
                variant="outlined"
                class="settings-retry-btn"
                :title="t('action_retry')"
                :aria-label="t('action_retry')"
                @click="openManagePlanPortal"
              >
                <AppIcon name="refresh" size="18px" />
                <span>{{ t('action_retry') }}</span>
              </AppButton>
            </div>
          </div>
        </section>

        <section class="settings-group app-outlined-group" :aria-label="t('settings_usage_limits')">
          <AppOutlinedGroupLabel>{{ t('settings_usage_limits') }}</AppOutlinedGroupLabel>
          <div class="settings-group__card">
            <p class="settings-quota-meter__scope">
              {{ t('settings_usage_quota_scope') }}
            </p>

            <!-- 身份未定：配额进 meter 同结构（条+主文案同行 + 副文案槽） -->
            <template v-if="!authStateKnown">
              <div class="settings-quota-meter" aria-hidden="true" data-quota-auth="pending">
                <div class="settings-quota-meter__row">
                  <span class="settings-value-slot__bar settings-quota-meter__bar" />
                </div>
                <div class="settings-quota-meter__stats">
                  <span class="settings-value-slot__line settings-value-slot__line--wide" />
                  <span class="settings-value-slot__line settings-value-slot__line--narrow" />
                </div>
              </div>
            </template>

            <template v-else-if="!signedIn && identityState === 'trial'">
              <div class="settings-quota-meter" role="status">
                <template v-if="trialQuotaMeter && trialLlmUsed !== null && trialLlmLimit !== null">
                  <div class="settings-quota-meter__row">
                    <AppLinearProgress
                      class="settings-quota-meter__bar"
                      :value="trialQuotaMeter.ratio"
                      :aria-label="t('settings_quota_meter_label')"
                      :aria-value-text="trialQuotaAriaValueText"
                      :info-label="trialQuotaRemainingPctLabel ?? undefined"
                      :tone="trialQuotaMeter.tone"
                      spectrum="battery"
                    />
                  </div>
                  <div class="settings-quota-meter__stats">
                    <p class="settings-quota-meter__primary">{{ trialQuotaText }}</p>
                  </div>
                  <p
                    v-if="trialQuotaMeter.exhaustedBy === 'trial'"
                    class="settings-quota-meter__alert"
                  >
                    {{ t('settings_quota_exhausted_trial') }}
                  </p>
                </template>
                <div v-else aria-hidden="true">
                  <div class="settings-quota-meter__row">
                    <span class="settings-value-slot__bar settings-quota-meter__bar" />
                  </div>
                  <div class="settings-quota-meter__stats">
                    <span class="settings-value-slot__line settings-value-slot__line--wide" />
                  </div>
                </div>
              </div>
              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p
                    v-if="trialEmbedRemaining !== null && trialEmbedLimit !== null"
                    class="settings-field-row__hint"
                  >
                    {{
                      t('settings_trial_quota_embed', [
                        String(trialEmbedRemaining),
                        String(trialEmbedLimit)
                      ])
                    }}
                  </p>
                  <span
                    v-else
                    class="settings-value-slot__line settings-value-slot__line--mid"
                    aria-hidden="true"
                  />
                </div>
              </div>
            </template>

            <template v-else-if="signedIn">
              <div class="settings-quota-meter" role="status">
                <template
                  v-if="accountQuotaMeter && hostedQuotaUsed !== null && hostedQuotaLimit !== null"
                >
                  <div class="settings-quota-meter__row">
                    <AppLinearProgress
                      class="settings-quota-meter__bar"
                      :value="accountQuotaMeter.ratio"
                      :aria-label="t('settings_quota_meter_label')"
                      :aria-value-text="accountQuotaAriaValueText"
                      :info-label="accountQuotaRemainingPctLabel ?? undefined"
                      :tone="accountQuotaMeter.tone"
                      spectrum="battery"
                    />
                  </div>
                  <div class="settings-quota-meter__stats">
                    <p class="settings-quota-meter__primary">{{ accountQuotaMonthText }}</p>
                    <p class="settings-quota-meter__secondary">
                      {{
                        t('settings_quota_meter_today', [
                          String(hostedQuotaDailyUsed ?? 0),
                          String(hostedQuotaDailyLimit ?? 0)
                        ])
                      }}
                    </p>
                  </div>
                  <p
                    v-if="accountQuotaMeter.exhaustedBy === 'monthly'"
                    class="settings-quota-meter__alert"
                  >
                    {{ t('settings_quota_exhausted_month') }}
                  </p>
                  <p
                    v-else-if="accountQuotaMeter.exhaustedBy === 'daily'"
                    class="settings-quota-meter__alert"
                  >
                    {{ t('settings_quota_exhausted_today') }}
                  </p>
                </template>
                <div v-else aria-hidden="true">
                  <div class="settings-quota-meter__row">
                    <span class="settings-value-slot__bar settings-quota-meter__bar" />
                  </div>
                  <div class="settings-quota-meter__stats">
                    <span class="settings-value-slot__line settings-value-slot__line--wide" />
                    <span class="settings-value-slot__line settings-value-slot__line--narrow" />
                  </div>
                </div>
              </div>
              <div
                v-if="showSubscriptionPeriodFooter"
                class="settings-field-row settings-field-row--plan-period"
                data-testid="settings-plan-period-footer"
              >
                <div class="settings-field-row__copy">
                  <p v-if="subscriptionPeriodHintText" class="settings-field-row__label">
                    {{ subscriptionPeriodHintText }}
                  </p>
                  <span
                    v-else
                    class="settings-value-slot__line settings-value-slot__line--mid"
                    aria-hidden="true"
                  />
                </div>
              </div>
            </template>

            <template v-else>
              <p class="settings-quota-meter__scope">{{ t('settings_ai_quota_sign_in') }}</p>
            </template>

            <div v-if="hostedQuotaError" class="settings-field-retry" role="alert">
              <p class="settings-error">{{ hostedQuotaError }}</p>
              <AppButton
                type="button"
                variant="outlined"
                class="settings-retry-btn"
                :title="t('action_retry')"
                :aria-label="t('action_retry')"
                @click="loadHostedQuota"
              >
                <AppIcon name="refresh" size="18px" />
                <span>{{ t('action_retry') }}</span>
              </AppButton>
            </div>
          </div>
        </section>

        <section class="settings-group app-outlined-group" :aria-label="t('settings_usage_vault')">
          <AppOutlinedGroupLabel>{{ t('settings_usage_vault') }}</AppOutlinedGroupLabel>
          <div class="settings-group__card">
            <div class="settings-field-row">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">
                  {{ t('settings_usage_vault_bookmarks') }}
                </p>
              </div>
              <p class="settings-field-row__value">
                <template v-if="bookmarkInventoryCount !== null">{{
                  bookmarkInventoryCount
                }}</template>
                <span v-else class="settings-value-slot__num" aria-hidden="true" />
              </p>
            </div>
            <div class="settings-field-row">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">
                  {{ t('settings_usage_vault_excerpts') }}
                </p>
              </div>
              <p class="settings-field-row__value">
                <template v-if="excerptInventoryCount !== null">{{
                  excerptInventoryCount
                }}</template>
                <span v-else class="settings-value-slot__num" aria-hidden="true" />
              </p>
            </div>
            <div class="settings-field-row">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">{{ t('settings_usage_vault_cloud') }}</p>
              </div>
              <p class="settings-field-row__value">
                <template v-if="syncStatusKnown">{{ syncRemoteCount }}</template>
                <span v-else class="settings-value-slot__num" aria-hidden="true" />
              </p>
            </div>
            <div class="settings-field-row">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">
                  {{ t('settings_usage_vault_last_sync') }}
                </p>
              </div>
              <p class="settings-field-row__value">
                <template v-if="!syncEnabled">
                  <template v-if="syncStatusKnown">{{
                    t('settings_usage_vault_sync_off')
                  }}</template>
                  <span
                    v-else
                    class="settings-value-slot__line settings-value-slot__line--mid"
                    aria-hidden="true"
                  />
                </template>
                <template v-else-if="syncLastCompletedAtLabel">{{
                  syncLastCompletedAtLabel
                }}</template>
                <template v-else-if="syncRuntimeKnown">{{ t('settings_sync_never') }}</template>
                <span
                  v-else
                  class="settings-value-slot__line settings-value-slot__line--mid"
                  aria-hidden="true"
                />
              </p>
            </div>
            <div
              v-if="vaultInventoryError || syncStatusError"
              class="settings-field-retry"
              role="alert"
            >
              <p class="settings-error">{{ vaultInventoryError || syncStatusError }}</p>
              <AppButton
                type="button"
                variant="outlined"
                class="settings-retry-btn"
                :title="t('action_retry')"
                :aria-label="t('action_retry')"
                @click="
                  () => {
                    if (vaultInventoryError) void loadVaultInventoryCounts()
                    if (syncStatusError) void refreshSyncStatus()
                  }
                "
              >
                <AppIcon name="refresh" size="18px" />
                <span>{{ t('action_retry') }}</span>
              </AppButton>
            </div>
          </div>
        </section>
      </div>
    </section>
  </template>

  <template v-else-if="activeSection === 'sync'">
    <section class="settings-block" aria-labelledby="settings-sync-heading">
      <div class="settings-section-head">
        <h2 id="settings-sync-heading" class="settings-section-title">
          {{ t('settings_tab_sync') }}
        </h2>
      </div>

      <template v-if="accountSectionState === 'error'">
        <div class="settings-card-stack">
          <p class="settings-error" role="alert">{{ t('settings_error_auth_state') }}</p>
          <AppButton
            type="button"
            variant="outlined"
            class="settings-retry-btn"
            :title="t('action_retry')"
            :aria-label="t('action_retry')"
            @click="loadSyncContext"
          >
            <AppIcon name="refresh" size="18px" />
            <span>{{ t('action_retry') }}</span>
          </AppButton>
        </div>
      </template>

      <div class="settings-card-stack">
        <section class="settings-group" :aria-label="t('settings_tab_sync')">
          <div class="settings-group__card">
            <div class="settings-toggle">
              <div class="settings-toggle-copy">
                <span class="settings-toggle-title">{{ t('settings_sync_toggle') }}</span>
              </div>
              <!-- disabled 时按钮自身 title 常不触发悬停，包一层承载 Pro 提示 tooltip -->
              <span
                class="settings-sync-switch-wrap"
                :title="showAccountSyncProHint ? t('settings_sync_pro_required_hint') : undefined"
              >
                <AppSwitch
                  :aria-label="
                    showAccountSyncProHint
                      ? `${t('settings_sync_toggle')}. ${t('settings_sync_pro_required_hint')}`
                      : t('settings_sync_toggle')
                  "
                  :model-value="syncEnabled"
                  :busy="savingSync"
                  :disabled="syncToggleDisabled"
                  confirm-channel="settings:switch:sync"
                  @update:model-value="handleSyncToggle"
                />
              </span>
            </div>
            <div
              v-if="signedIn && syncEnabled"
              class="settings-group__status settings-sync-status-row"
              data-testid="settings-sync-status-row"
            >
              <div class="settings-sync-status-row__start">
                <p class="settings-sync-status-row__text" aria-live="polite">
                  <template v-if="syncStatusText">{{ syncStatusText }}</template>
                  <span
                    v-else
                    class="settings-value-slot__line settings-value-slot__line--mid"
                    aria-hidden="true"
                  />
                </p>
              </div>
              <div class="settings-sync-status-row__meter" data-testid="settings-sync-meter">
                <AppLinearProgress
                  v-if="syncProgressBar !== null"
                  class="settings-sync-status-row__progress"
                  data-testid="settings-sync-progress"
                  :value="syncProgressBar.value"
                  :sheen="syncProgressBar.sheen"
                  :aria-label="syncStatusText"
                />
              </div>
              <div class="settings-sync-status-row__end">
                <AppIconButton
                  type="button"
                  class="settings-sync-status-row__refresh"
                  :class="{ 'settings-sync-status-row__refresh--spinning': syncIconSpinning }"
                  :title="t('settings_sync_now')"
                  :aria-label="t('settings_sync_now')"
                  :aria-disabled="syncIconSpinning ? 'true' : undefined"
                  @click="handleSyncStatusRefreshClick"
                >
                  <AppIcon name="refresh" size="18px" />
                </AppIconButton>
              </div>
            </div>
            <p
              v-if="signedIn && syncEnabled && assetPreferenceMergeBlocked"
              class="settings-error"
              role="status"
              data-testid="settings-sync-asset-preference-merge-blocked"
            >
              {{ t('settings_sync_asset_preference_merge_blocked') }}
            </p>
            <p
              v-if="signedIn && syncEnabled && pushDeadLetterCount > 0"
              class="settings-error"
              role="status"
              data-testid="settings-sync-push-dead-letter"
            >
              {{
                t('settings_sync_push_dead_letter', [
                  String(pushDeadLetterCount),
                  pushDeadLetterSampleId || '—'
                ])
              }}
            </p>
            <span
              v-if="showImagePrivacyReconfirm"
              class="settings-sync-image-privacy-ack"
              data-testid="settings-sync-image-privacy-ack"
              role="region"
              :aria-label="t('settings_sync_image_privacy_region')"
            >
              <p class="settings-section-copy settings-sync-image-privacy-ack__copy">
                {{ t('settings_sync_image_privacy_body') }}
                <a
                  class="settings-link"
                  :href="privacyPolicyUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                  :title="t('settings_privacy_open_policy')"
                >
                  {{ t('settings_privacy_open_policy') }}
                </a>
              </p>
              <AppButton
                type="button"
                variant="filled"
                :busy="savingImagePrivacyAck"
                :busy-label="t('settings_privacy_working')"
                :disabled="savingImagePrivacyAck"
                data-testid="settings-sync-image-privacy-confirm"
                @click="confirmImagePrivacySync"
              >
                {{ t('settings_sync_image_privacy_confirm') }}
              </AppButton>
            </span>
          </div>
        </section>
      </div>
    </section>
  </template>

  <template v-else-if="activeSection === 'ai'">
    <section class="settings-block" aria-labelledby="settings-ai-heading">
      <div class="settings-section-head">
        <h2 id="settings-ai-heading" class="settings-section-title">
          {{ t('settings_tab_ai') }}
        </h2>
      </div>

      <div
        class="settings-section-error-slot"
        data-testid="settings-section-error-slot"
        aria-live="polite"
      >
        <div
          v-if="settingsState === 'error'"
          class="settings-card-stack settings-section-error-slot__body"
        >
          <p class="settings-error" role="alert">
            {{ settingsError }}
          </p>
          <AppButton
            type="button"
            variant="outlined"
            class="settings-retry-btn"
            :title="t('action_retry')"
            :aria-label="t('action_retry')"
            @click="loadUserSettings"
          >
            <AppIcon name="refresh" size="18px" />
            <span>{{ t('action_retry') }}</span>
          </AppButton>
        </div>
      </div>
      <div class="settings-card-stack">
        <section class="settings-group" :aria-label="t('settings_tab_ai')">
          <div class="settings-group__card">
            <p class="settings-field-row__hint settings-field-row__hint--block" role="note">
              {{ t('settings_ai_cloud_disclosure') }}
            </p>
            <AppFieldRow :label="t('settings_ai_toggle')" :hint="t('settings_ai_toggle_hint')">
              <template #value>
                <AppSwitch
                  :model-value="aiFeaturesEnabled"
                  :busy="savingAiFeatures"
                  :disabled="settingsState !== 'ready'"
                  :aria-label="t('settings_ai_toggle')"
                  confirm-channel="settings:switch:ai-features"
                  @update:model-value="handleAiFeaturesToggle"
                />
              </template>
            </AppFieldRow>

            <AppFieldRow
              :label="t('settings_content_extract_toggle')"
              :hint="t('settings_content_extract_toggle_hint')"
              :info-tip="t('settings_content_extract_toggle_tip')"
              :info-tip-aria-label="t('app_info_tip_more')"
            >
              <template #extra-hint>
                <p v-if="!aiFeaturesEnabled" class="settings-field-row__hint" role="status">
                  {{ t('settings_content_extract_ai_required_hint') }}
                </p>
                <p
                  v-if="contentExtractBeyondScanCapVisible"
                  class="settings-field-row__hint"
                  role="status"
                >
                  {{ t('settings_content_extract_beyond_scan_cap_status') }}
                </p>
              </template>
              <template #value>
                <AppSwitch
                  :model-value="contentExtractEnabled"
                  :busy="savingContentExtract"
                  :disabled="!aiFeaturesEnabled || savingAiFeatures || settingsState !== 'ready'"
                  :aria-label="t('settings_content_extract_toggle')"
                  confirm-channel="settings:switch:content-extract"
                  @update:model-value="handleContentExtractToggle"
                />
              </template>
            </AppFieldRow>

            <AppFieldRow
              :label="t('settings_link_sweep_toggle')"
              :hint="t('settings_link_sweep_toggle_hint')"
              :info-tip="t('settings_link_sweep_toggle_tip')"
              :info-tip-aria-label="t('app_info_tip_more')"
            >
              <template #value>
                <AppSwitch
                  :model-value="linkStatusSweepEnabled"
                  :busy="savingLinkStatusSweep"
                  :disabled="settingsState !== 'ready'"
                  :aria-label="t('settings_link_sweep_toggle')"
                  confirm-channel="settings:switch:link-sweep"
                  @update:model-value="handleLinkStatusSweepToggle"
                />
              </template>
            </AppFieldRow>

            <details class="settings-details">
              <summary class="settings-details__summary ui-focus-ring--radius-sm">
                <span class="settings-details__summary-label ui-focus-ring--radius-sm">
                  {{ t('settings_ai_details_summary') }}
                </span>
                <AppIcon
                  class="settings-details__chevron ui-dual-toggle-chevron"
                  name="expand_more"
                  size="18px"
                  aria-hidden="true"
                />
              </summary>
              <p class="settings-details__lead">{{ t('settings_ai_model_note') }}</p>
              <ul class="settings-details__list">
                <li>{{ t('settings_ai_bullet_clue') }}</li>
                <li>{{ t('settings_ai_bullet_enrichment') }}</li>
                <li>{{ t('settings_ai_bullet_boundary') }}</li>
              </ul>
            </details>
          </div>
        </section>

        <!-- 配额摘要改为跳转使用情况栏（数字只在 plan_usage 展示） -->
        <AppFieldRow
          variant="nav"
          :label="t('settings_ai_quota_link')"
          :title="t('settings_ai_quota_link')"
          :aria-label="t('settings_ai_quota_link')"
          @click="openSettingsSection('plan_usage')"
        />

        <p v-if="settingsError" class="settings-error" role="alert">{{ settingsError }}</p>
      </div>
    </section>
  </template>

  <template v-else-if="activeSection === 'personalization'">
    <SettingsPersonalizationPanel
      :t="t"
      :locale="resolveUiLocale(uiLocalePreference, getUILanguage())"
      :dual-thread-local-learning-enabled="
        settingsState === 'ready' ? dualThreadLocalLearningEnabled : null
      "
      :behavior-history-enabled="settingsState === 'ready' ? behaviorHistoryEnabled : null"
      :ai-features-enabled="settingsState === 'ready' ? aiFeaturesEnabled : null"
    />
  </template>

  <template v-else-if="activeSection === 'privacy'">
    <section class="settings-block" aria-labelledby="settings-privacy-heading">
      <div class="settings-section-head">
        <h2 id="settings-privacy-heading" class="settings-section-title">
          {{ t('settings_tab_privacy_learning') }}
        </h2>
      </div>

      <div
        class="settings-section-error-slot"
        data-testid="settings-section-error-slot"
        aria-live="polite"
      >
        <div
          v-if="settingsState === 'error'"
          class="settings-card-stack settings-section-error-slot__body"
        >
          <p class="settings-error" role="alert">
            {{ settingsError }}
          </p>
          <AppButton
            type="button"
            variant="outlined"
            class="settings-retry-btn"
            :title="t('action_retry')"
            :aria-label="t('action_retry')"
            @click="loadUserSettings"
          >
            <AppIcon name="refresh" size="18px" />
            <span>{{ t('action_retry') }}</span>
          </AppButton>
        </div>
      </div>
      <div class="settings-card-stack">
        <!-- 隐私说明卡置顶；完整披露正文在官网 /privacy -->
        <aside class="settings-privacy-banner" aria-labelledby="settings-privacy-banner-title">
          <AppIcon class="settings-privacy-banner__icon" name="shield_user" size="28px" />
          <div class="settings-privacy-banner__copy">
            <p id="settings-privacy-banner-title" class="settings-privacy-banner__title">
              {{ t('settings_privacy_banner_title') }}
            </p>
            <a
              class="settings-privacy-banner__link ui-focus-ring--radius-2px"
              :href="privacyPolicyUrl"
              :title="t('settings_privacy_open_policy')"
              target="_blank"
              rel="noopener noreferrer"
            >
              {{ t('settings_privacy_banner_learn_more') }}
              <AppIcon name="open_in_new" size="14px" aria-hidden="true" />
            </a>
          </div>
        </aside>

        <section class="settings-group" :aria-label="t('settings_mcp_toggle')">
          <div class="settings-group__card">
            <AppFieldRow :label="t('settings_mcp_toggle')" :hint="t('settings_mcp_toggle_hint')">
              <template #value>
                <AppSwitch
                  :model-value="mcpReadOnlyEnabled"
                  :busy="savingMcpReadOnly"
                  :disabled="settingsState !== 'ready'"
                  :aria-label="t('settings_mcp_toggle')"
                  confirm-channel="settings:switch:mcp-read-only"
                  @update:model-value="handleMcpReadOnlyToggle"
                />
              </template>
            </AppFieldRow>
          </div>
        </section>

        <p v-if="settingsError" class="settings-error" role="alert">{{ settingsError }}</p>

        <section
          class="settings-group app-outlined-group"
          :aria-label="t('settings_data_group_adaptation')"
        >
          <AppOutlinedGroupLabel>{{ t('settings_data_group_adaptation') }}</AppOutlinedGroupLabel>
          <div class="settings-group__card">
            <AppFieldRow
              :label="t('settings_data_outcome_soft_adjust_toggle')"
              :hint="t('settings_data_outcome_soft_adjust_hint')"
            >
              <template #value>
                <AppSwitch
                  :model-value="recallOutcomePairSoftAdjustEnabled"
                  :busy="savingRecallOutcomeSoftAdjust"
                  :disabled="dataWorking || settingsState !== 'ready'"
                  :aria-label="t('settings_data_outcome_soft_adjust_toggle')"
                  confirm-channel="settings:switch:outcome-soft-adjust"
                  @update:model-value="handleRecallOutcomePairSoftAdjustToggle"
                />
              </template>
            </AppFieldRow>

            <!-- 暗线·本地学习（ADR-027） -->
            <div class="settings-dual-thread-block">
              <AppFieldRow
                :label="t('settings_dual_thread_local_learning_toggle')"
                :hint="t('settings_dual_thread_local_learning_hint')"
                :info-tip="t('settings_dual_thread_local_learning_tip')"
                :info-tip-aria-label="t('app_info_tip_more')"
              >
                <template #value>
                  <AppSwitch
                    :model-value="dualThreadLocalLearningEnabled"
                    :busy="savingDualThreadLocalLearning"
                    :disabled="dataWorking || settingsState !== 'ready'"
                    :aria-label="t('settings_dual_thread_local_learning_toggle')"
                    confirm-channel="settings:switch:dual-thread-local"
                    @update:model-value="handleDualThreadLocalLearningToggle"
                  />
                </template>
              </AppFieldRow>
              <details v-if="dualThreadLocalLearningEnabled" class="settings-details">
                <summary class="settings-details__summary ui-focus-ring--radius-sm">
                  <span class="settings-details__summary-label ui-focus-ring--radius-sm">
                    {{ t('settings_dual_thread_learning_heading') }}
                  </span>
                  <AppIcon
                    class="settings-details__chevron ui-dual-toggle-chevron"
                    name="expand_more"
                    size="18px"
                    aria-hidden="true"
                  />
                </summary>
                <div class="settings-dual-thread-learning" aria-live="polite">
                  <template v-if="dualThreadLearningLoading">
                    <p class="settings-visually-hidden ui-visually-hidden" role="status">
                      {{ t('settings_privacy_working') }}
                    </p>
                    <div class="settings-dual-thread-learning__busy" aria-hidden="true">
                      <span class="settings-value-slot__line settings-value-slot__line--wide" />
                    </div>
                  </template>
                  <div
                    v-else-if="dualThreadLearningError"
                    class="settings-field-retry"
                    role="alert"
                  >
                    <p class="settings-error">{{ dualThreadLearningError }}</p>
                    <AppButton
                      type="button"
                      variant="outlined"
                      class="settings-retry-btn"
                      :title="t('action_retry')"
                      :aria-label="t('action_retry')"
                      @click="loadDualThreadLearningStatus"
                    >
                      <AppIcon name="refresh" size="18px" />
                      <span>{{ t('action_retry') }}</span>
                    </AppButton>
                  </div>
                  <template v-else-if="dualThreadLearningSketch">
                    <p class="settings-field-row__hint">
                      {{
                        t('settings_dual_thread_learning_event_count', [
                          String(dualThreadLearningSketch.telemetryEventCount)
                        ])
                      }}
                    </p>
                    <p class="settings-dual-thread-learning__label">
                      {{ t('settings_dual_thread_learning_outcomes') }}
                    </p>
                    <ul class="settings-dual-thread-counts">
                      <li
                        v-for="(count, key) in dualThreadLearningSketch.resultOutcomeCounts"
                        :key="`outcome-${key}`"
                      >
                        {{ resolveDualThreadLearningLabel('outcome', String(key), t) }}:
                        {{ count }}
                      </li>
                    </ul>
                    <p class="settings-dual-thread-learning__label">
                      {{ t('settings_dual_thread_learning_confirms') }}
                    </p>
                    <ul class="settings-dual-thread-counts">
                      <li
                        v-for="(count, key) in dualThreadLearningSketch.confirmLabelCounts"
                        :key="`confirm-${key}`"
                      >
                        {{ resolveDualThreadLearningLabel('confirm', String(key), t) }}:
                        {{ count }}
                      </li>
                    </ul>
                    <p class="settings-dual-thread-learning__label">
                      {{ t('settings_dual_thread_learning_timing') }}
                    </p>
                    <ul class="settings-dual-thread-counts">
                      <li>
                        {{
                          t('settings_dual_thread_learning_timing_samples', [
                            String(dualThreadLearningSketch.timingTotalMs?.n ?? 0)
                          ])
                        }}
                      </li>
                      <li>
                        {{
                          t('settings_dual_thread_learning_timing_typical', [
                            formatDualThreadLearningTimingMs(
                              dualThreadLearningSketch.timingTotalMs?.p50
                            )
                          ])
                        }}
                      </li>
                      <li>
                        {{
                          t('settings_dual_thread_learning_timing_most', [
                            formatDualThreadLearningTimingMs(
                              dualThreadLearningSketch.timingTotalMs?.p90
                            )
                          ])
                        }}
                      </li>
                    </ul>
                    <p class="settings-dual-thread-learning__label">
                      {{ t('settings_dual_thread_learning_failures') }}
                    </p>
                    <p v-if="!dualThreadLearningHasAttributions" class="settings-field-row__hint">
                      {{ t('settings_dual_thread_learning_no_attributions') }}
                    </p>
                    <ul v-else class="settings-dual-thread-counts">
                      <li
                        v-for="(count, key) in dualThreadLearningSketch.failureStageCounts"
                        :key="`fail-${key}`"
                      >
                        {{ resolveDualThreadLearningLabel('stage', String(key), t) }}:
                        {{ count }}
                      </li>
                    </ul>
                  </template>
                </div>
              </details>
            </div>

            <!-- 暗线·贡献匿名汇总（ADR-027） -->
            <div class="settings-dual-thread-block">
              <AppFieldRow
                :label="t('settings_dual_thread_contribute_toggle')"
                :hint="t('settings_dual_thread_contribute_hint')"
                :info-tip="t('settings_dual_thread_contribute_tip')"
                :info-tip-aria-label="t('app_info_tip_more')"
              >
                <template #value>
                  <AppSwitch
                    :model-value="dualThreadContributeAggregatesEnabled"
                    :busy="savingDualThreadContribute"
                    :disabled="dualThreadContributeDisabled"
                    :aria-label="t('settings_dual_thread_contribute_toggle')"
                    confirm-channel="settings:switch:dual-thread-contribute"
                    @update:model-value="handleDualThreadContributeToggle"
                  />
                </template>
                <template #extra-hint>
                  <p
                    v-if="dualThreadContributeGateText"
                    class="settings-field-row__hint"
                    role="status"
                  >
                    {{ dualThreadContributeGateText }}
                  </p>
                  <p v-else class="settings-field-row__hint" role="status">
                    {{ dualThreadLastContributionText }}
                  </p>
                </template>
              </AppFieldRow>
              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">
                    {{ t('settings_dual_thread_delete_contributed') }}
                  </p>
                </div>
                <div class="settings-field-row__value">
                  <AppButton
                    type="button"
                    variant="outlined"
                    tone="danger"
                    :disabled="
                      !signedIn ||
                      dataWorking ||
                      signingOut ||
                      settingsState !== 'ready' ||
                      dualThreadDeleteWorking
                    "
                    :aria-busy="dualThreadDeleteWorking ? 'true' : undefined"
                    :title="
                      dualThreadDeleteWorking
                        ? t('settings_privacy_working')
                        : t('settings_dual_thread_delete_contributed')
                    "
                    :aria-label="
                      dualThreadDeleteWorking
                        ? t('settings_privacy_working')
                        : t('settings_dual_thread_delete_contributed')
                    "
                    @click="handleDeleteDualThreadContributedSketches"
                  >
                    <AppIcon name="delete" size="18px" />
                    <span>{{
                      dualThreadDeleteWorking
                        ? t('settings_privacy_working')
                        : t('settings_login_migration_delete')
                    }}</span>
                  </AppButton>
                </div>
              </div>
              <p v-if="dualThreadDeleteError" class="settings-error" role="alert">
                {{ dualThreadDeleteError }}
              </p>
            </div>

            <div class="settings-field-row">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">
                  {{ t('settings_data_clear_recall_adaptation') }}
                </p>
                <!-- DEF-11：空库判定门控 syncStatusKnown；禁初值 0 猜空库 -->
                <p v-if="syncStatusKnown && syncLocalCount === 0" class="settings-field-row__hint">
                  {{ t('settings_data_clear_disabled_vault_empty') }}
                </p>
              </div>
              <div class="settings-field-row__value">
                <AppButton
                  type="button"
                  variant="outlined"
                  tone="danger"
                  data-testid="settings-clear-recall-adaptation"
                  :disabled="
                    !syncStatusKnown ||
                    syncLocalCount === 0 ||
                    dataWorking ||
                    exportWorking ||
                    restoreWorking ||
                    signingOut
                  "
                  :aria-busy="dataWorking ? 'true' : undefined"
                  :title="
                    dataWorking
                      ? t('settings_privacy_working')
                      : syncStatusKnown && syncLocalCount === 0
                        ? t('settings_data_clear_disabled_vault_empty')
                        : t('settings_data_clear_recall_adaptation')
                  "
                  :aria-label="
                    dataWorking
                      ? t('settings_privacy_working')
                      : t('settings_data_clear_recall_adaptation')
                  "
                  @click="handleClearLocalRecallAdaptation"
                >
                  <AppIcon name="eraser" size="18px" />
                  <span>{{
                    dataWorking
                      ? t('settings_privacy_working')
                      : t('settings_personalization_clear_all_btn')
                  }}</span>
                </AppButton>
              </div>
            </div>
          </div>
        </section>

        <section
          class="settings-group app-outlined-group"
          :aria-label="t('settings_behavior_group_label')"
        >
          <AppOutlinedGroupLabel>{{ t('settings_behavior_group_label') }}</AppOutlinedGroupLabel>
          <div class="settings-group__card">
            <AppFieldRow
              :id="SETTINGS_HASH_BEHAVIOR_IMPORT"
              :label="t('settings_behavior_toggle_title')"
              :hint="t('settings_behavior_toggle_hint')"
              :info-tip="t('settings_behavior_toggle_tip')"
              :info-tip-aria-label="t('app_info_tip_more')"
            >
              <template #extra-hint>
                <p v-if="behaviorImportStatusCopy" class="settings-field-row__hint" role="status">
                  {{ behaviorImportStatusCopy }}
                </p>
              </template>
              <template #value>
                <AppSwitch
                  :aria-label="t('settings_behavior_toggle_title')"
                  :model-value="behaviorHistoryEnabled"
                  :busy="savingBehaviorHistory"
                  :disabled="settingsState !== 'ready'"
                  confirm-channel="settings:switch:behavior-history"
                  @update:model-value="handleBehaviorHistoryToggle"
                />
              </template>
            </AppFieldRow>
            <AppSpinner
              v-if="showBehaviorImportProgress"
              class="settings-long-running-progress settings-long-running-spinner"
              size="var(--text-body)"
              :aria-label="
                behaviorImportStatusCopy || t('settings_behavior_import_progress', ['0'])
              "
            />
            <AppFieldRow
              :label="t('settings_behavior_clear_title')"
              :hint="t('settings_behavior_clear_hint')"
            >
              <template #extra-hint>
                <p v-if="behaviorClearDone" class="settings-field-row__hint" role="status">
                  {{ t('settings_behavior_clear_done') }}
                </p>
              </template>
              <template #value>
                <AppButton
                  type="button"
                  variant="outlined"
                  tone="danger"
                  :disabled="behaviorClearBusy"
                  :aria-busy="behaviorClearBusy ? 'true' : undefined"
                  :title="
                    behaviorClearBusy
                      ? t('settings_privacy_working')
                      : t('settings_behavior_clear_title')
                  "
                  :aria-label="
                    behaviorClearBusy
                      ? t('settings_privacy_working')
                      : t('settings_behavior_clear_title')
                  "
                  @click="handleClearBehaviorHistory"
                >
                  <AppIcon name="eraser" size="18px" />
                  <span>{{
                    behaviorClearBusy
                      ? t('settings_privacy_working')
                      : t('settings_personalization_clear_all_btn')
                  }}</span>
                </AppButton>
              </template>
            </AppFieldRow>
          </div>
        </section>
      </div>
    </section>
  </template>

  <template v-else-if="activeSection === 'data_management'">
    <section class="settings-block" aria-labelledby="settings-data-management-heading">
      <div class="settings-section-head">
        <h2 id="settings-data-management-heading" class="settings-section-title">
          {{ t('settings_tab_data_management') }}
        </h2>
      </div>

      <div
        class="settings-section-error-slot"
        data-testid="settings-section-error-slot"
        aria-live="polite"
      >
        <div
          v-if="settingsState === 'error'"
          class="settings-card-stack settings-section-error-slot__body"
        >
          <p class="settings-error" role="alert">
            {{ settingsError }}
          </p>
          <AppButton
            type="button"
            variant="outlined"
            class="settings-retry-btn"
            :title="t('action_retry')"
            :aria-label="t('action_retry')"
            @click="loadUserSettings"
          >
            <AppIcon name="refresh" size="18px" />
            <span>{{ t('action_retry') }}</span>
          </AppButton>
        </div>
      </div>
      <div class="settings-card-stack">
        <section
          class="settings-group app-outlined-group"
          :aria-label="t('settings_data_group_media')"
        >
          <AppOutlinedGroupLabel>{{ t('settings_data_group_media') }}</AppOutlinedGroupLabel>
          <div class="settings-group__card">
            <div class="settings-field-row">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">{{ t('settings_media_usage_label') }}</p>
                <p
                  class="settings-field-row__hint"
                  data-testid="settings-media-usage-hint"
                  :aria-hidden="mediaUsageState === 'loading' ? 'true' : undefined"
                  :role="mediaUsageState === 'error' ? 'status' : undefined"
                >
                  <template v-if="mediaUsageState === 'ready' && mediaUsageTotalBytes != null">
                    {{
                      t('settings_media_usage_detail', [
                        formatMediaBytes(mediaUsageTotalBytes),
                        String(mediaUsageBlobCount ?? 0),
                        formatMediaBytes(mediaUsageSoftQuotaBytes ?? 0)
                      ])
                    }}
                  </template>
                  <template v-else-if="mediaUsageState === 'error'">
                    {{ t('settings_media_usage_unavailable') }}
                  </template>
                  <template v-else>—</template>
                </p>
                <p
                  v-if="mediaUsageState === 'ready' && mediaUsageOverSoftQuota"
                  class="settings-field-row__hint settings-field-row__hint--warn"
                  role="status"
                  data-testid="settings-media-soft-quota-warn"
                >
                  {{ t('settings_media_soft_quota_warn') }}
                </p>
              </div>
              <div class="settings-field-row__value">
                <div
                  v-if="mediaUsageState === 'ready' && mediaUsageMeterRatio != null"
                  class="settings-quota-meter"
                  role="status"
                >
                  <div class="settings-quota-meter__row">
                    <AppLinearProgress
                      class="settings-quota-meter__bar"
                      :value="mediaUsageMeterRatio"
                      :aria-label="t('settings_media_usage_meter_aria')"
                      spectrum="battery"
                    />
                  </div>
                </div>
              </div>
            </div>
            <AppFieldRow
              :label="t('settings_media_clear_previews')"
              :hint="t('settings_media_clear_previews_hint')"
            >
              <template #value>
                <AppButton
                  type="button"
                  variant="outlined"
                  data-testid="settings-clear-page-previews"
                  :disabled="
                    mediaUsageClearWorking || dataWorking || exportWorking || restoreWorking
                  "
                  :aria-busy="mediaUsageClearWorking ? 'true' : undefined"
                  :title="
                    mediaUsageClearWorking
                      ? t('settings_privacy_working')
                      : t('settings_media_clear_previews')
                  "
                  :aria-label="
                    mediaUsageClearWorking
                      ? t('settings_privacy_working')
                      : t('settings_media_clear_previews')
                  "
                  @click="handleClearPagePreviewCache"
                >
                  <AppIcon name="brush_cleaning" size="18px" />
                  <span>{{
                    mediaUsageClearWorking
                      ? t('settings_privacy_working')
                      : t('settings_media_clear_previews_action')
                  }}</span>
                </AppButton>
              </template>
            </AppFieldRow>
          </div>
        </section>

        <section
          class="settings-group app-outlined-group"
          :aria-label="t('settings_data_group_backup')"
        >
          <AppOutlinedGroupLabel>{{ t('settings_data_group_backup') }}</AppOutlinedGroupLabel>
          <div class="settings-group__card">
            <AppFieldRow
              :label="t('settings_privacy_export')"
              :hint="t('settings_privacy_export_media_note')"
            >
              <template #value>
                <AppButton
                  type="button"
                  variant="outlined"
                  :disabled="exportWorking || restoreWorking || dataWorking || signingOut"
                  :aria-busy="exportWorking ? 'true' : undefined"
                  :title="
                    exportWorking ? t('settings_privacy_working') : t('settings_privacy_export')
                  "
                  :aria-label="
                    exportWorking ? t('settings_privacy_working') : t('settings_privacy_export')
                  "
                  @click="handleExportLocalMemory"
                >
                  <AppIcon name="download" size="18px" />
                  <span>{{
                    exportWorking
                      ? t('settings_privacy_working')
                      : t('settings_login_migration_export')
                  }}</span>
                </AppButton>
              </template>
            </AppFieldRow>
            <div class="settings-field-row">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">{{ t('settings_privacy_restore') }}</p>
              </div>
              <div class="settings-field-row__value">
                <input
                  :ref="bindRestoreFileInput"
                  type="file"
                  class="settings-file-input ui-visually-hidden"
                  accept=".json,.zip,application/json,application/zip"
                  tabindex="-1"
                  aria-hidden="true"
                  :aria-label="t('settings_privacy_restore')"
                  @change="handleRestoreBackupFileSelected"
                />
                <AppButtonGroup justify="end" :wrap="false">
                  <span v-if="restoreError" class="settings-preferred-name-error" role="alert">{{
                    restoreError
                  }}</span>
                  <AppButton
                    type="button"
                    variant="outlined"
                    :disabled="restoreWorking || exportWorking || dataWorking || signingOut"
                    :aria-busy="restoreWorking ? 'true' : undefined"
                    :title="
                      restoreWorking
                        ? t('settings_privacy_working')
                        : restoreError && pendingRestoreFile
                          ? t('action_retry')
                          : t('settings_privacy_restore')
                    "
                    :aria-label="
                      restoreWorking
                        ? t('settings_privacy_working')
                        : restoreError && pendingRestoreFile
                          ? t('action_retry')
                          : t('settings_privacy_restore')
                    "
                    data-testid="settings-restore-backup"
                    @click="handlePickRestoreBackupFile"
                  >
                    <AppIcon
                      :name="restoreError && pendingRestoreFile ? 'refresh' : 'upload'"
                      size="18px"
                    />
                    <span>{{
                      restoreWorking
                        ? t('settings_privacy_working')
                        : restoreError && pendingRestoreFile
                          ? t('action_retry')
                          : t('settings_privacy_restore')
                    }}</span>
                  </AppButton>
                </AppButtonGroup>
              </div>
            </div>
          </div>
        </section>

        <section
          class="settings-group app-outlined-group"
          :aria-label="t('settings_data_group_remove')"
        >
          <AppOutlinedGroupLabel>{{ t('settings_data_group_remove') }}</AppOutlinedGroupLabel>
          <div class="settings-group__card settings-group__card--danger">
            <div class="settings-field-row settings-field-row--danger">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">{{ t('settings_data_clear_device') }}</p>
                <!-- DEF-11：空库判定门控 syncStatusKnown；偏好/孤儿残留仍可清 -->
                <p
                  v-if="syncStatusKnown && syncLocalCount === 0 && !hasClearableLocalResidue"
                  class="settings-field-row__hint"
                >
                  {{ t('settings_data_clear_disabled_vault_empty') }}
                </p>
              </div>
              <div class="settings-field-row__value">
                <AppButton
                  type="button"
                  variant="outlined"
                  tone="danger"
                  data-testid="settings-clear-local-memory"
                  :disabled="
                    !syncStatusKnown ||
                    (syncLocalCount === 0 && !hasClearableLocalResidue) ||
                    dataWorking ||
                    exportWorking ||
                    restoreWorking ||
                    signingOut
                  "
                  :aria-busy="dataWorking || signingOut ? 'true' : undefined"
                  :title="
                    dataWorking || signingOut
                      ? t('settings_privacy_working')
                      : syncStatusKnown && syncLocalCount === 0 && !hasClearableLocalResidue
                        ? t('settings_data_clear_disabled_vault_empty')
                        : t('settings_data_clear_device')
                  "
                  :aria-label="
                    dataWorking || signingOut
                      ? t('settings_privacy_working')
                      : t('settings_data_clear_device')
                  "
                  @click="handleClearLocalMemory"
                >
                  <AppIcon name="delete" size="18px" />
                  <span>{{
                    dataWorking || signingOut
                      ? t('settings_privacy_working')
                      : t('settings_data_clear_device_action')
                  }}</span>
                </AppButton>
              </div>
            </div>
            <div v-if="signedIn" class="settings-field-row settings-field-row--danger">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">
                  {{ t('settings_privacy_delete_cloud') }}
                </p>
              </div>
              <div class="settings-field-row__value">
                <AppButton
                  type="button"
                  variant="outlined"
                  tone="danger"
                  :disabled="dataWorking || signingOut || savingSync"
                  :aria-busy="dataWorking ? 'true' : undefined"
                  :title="
                    dataWorking ? t('settings_privacy_working') : t('settings_privacy_delete_cloud')
                  "
                  :aria-label="
                    dataWorking ? t('settings_privacy_working') : t('settings_privacy_delete_cloud')
                  "
                  @click="handleDeleteCloudMemory"
                >
                  <AppIcon name="delete" size="18px" />
                  <span>{{
                    dataWorking ? t('settings_privacy_working') : t('settings_privacy_delete_cloud')
                  }}</span>
                </AppButton>
              </div>
            </div>
          </div>
        </section>
      </div>
    </section>
  </template>

  <template v-else-if="activeSection === 'help_legal'">
    <section class="settings-block" aria-labelledby="settings-help-legal-heading">
      <div class="settings-section-head">
        <h2 id="settings-help-legal-heading" class="settings-section-title">
          {{ t('settings_tab_help_legal') }}
        </h2>
      </div>
      <p class="settings-section-copy" role="note">{{ t('settings_help_region_note') }}</p>

      <div class="settings-card-stack">
        <section class="settings-group app-outlined-group" :aria-label="t('settings_tab_help')">
          <AppOutlinedGroupLabel>{{ t('settings_tab_help') }}</AppOutlinedGroupLabel>
          <div class="settings-group__card">
            <a
              class="settings-field-row settings-field-row--link"
              :href="faqUrl"
              :title="t('settings_help_link_faq')"
              :aria-label="t('settings_help_link_faq')"
              target="_blank"
              rel="noopener noreferrer"
            >
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">{{ t('settings_help_link_faq') }}</p>
              </div>
              <AppIcon name="arrow_up_right" size="18px" />
            </a>
            <a
              class="settings-field-row settings-field-row--link"
              :href="supportUrl"
              :title="t('settings_help_link_support')"
              :aria-label="t('settings_help_link_support')"
              target="_blank"
              rel="noopener noreferrer"
            >
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">{{ t('settings_help_link_support') }}</p>
              </div>
              <AppIcon name="arrow_up_right" size="18px" />
            </a>
          </div>
        </section>

        <section class="settings-group app-outlined-group" :aria-label="t('settings_tab_legal')">
          <AppOutlinedGroupLabel>{{ t('settings_tab_legal') }}</AppOutlinedGroupLabel>
          <div class="settings-group__card">
            <a
              class="settings-field-row settings-field-row--link"
              :href="pricingUrl"
              :title="t('settings_legal_link_pricing')"
              :aria-label="t('settings_legal_link_pricing')"
              target="_blank"
              rel="noopener noreferrer"
              @click="markAwaitingWebsiteReturn('upgrade')"
            >
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">{{ t('settings_legal_link_pricing') }}</p>
              </div>
              <AppIcon name="arrow_up_right" size="18px" />
            </a>
            <a
              class="settings-field-row settings-field-row--link"
              :href="privacyPolicyUrl"
              :title="t('settings_legal_link_privacy')"
              :aria-label="t('settings_legal_link_privacy')"
              target="_blank"
              rel="noopener noreferrer"
            >
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">{{ t('settings_legal_link_privacy') }}</p>
              </div>
              <AppIcon name="arrow_up_right" size="18px" />
            </a>
            <a
              class="settings-field-row settings-field-row--link"
              :href="termsOfServiceUrl"
              :title="t('settings_legal_link_terms')"
              :aria-label="t('settings_legal_link_terms')"
              target="_blank"
              rel="noopener noreferrer"
            >
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">{{ t('settings_legal_link_terms') }}</p>
              </div>
              <AppIcon name="arrow_up_right" size="18px" />
            </a>
          </div>
        </section>
      </div>
    </section>
  </template>

  <template v-else-if="activeSection === 'appearance'">
    <!--
      appearance：关 content-visibility 以免 paint contain 干扰锚；
      卡 overflow:visible 作 popover 顶层之外的祖先裁切兜底。
    -->
    <section
      class="settings-block settings-block--appearance"
      aria-labelledby="settings-appearance-heading"
    >
      <div class="settings-section-head">
        <h2 id="settings-appearance-heading" class="settings-section-title">
          {{ t('settings_tab_appearance') }}
        </h2>
      </div>

      <div
        class="settings-section-error-slot"
        data-testid="settings-section-error-slot"
        aria-live="polite"
      >
        <div
          v-if="settingsState === 'error'"
          class="settings-card-stack settings-section-error-slot__body"
        >
          <p class="settings-error" role="alert">
            {{ settingsError }}
          </p>
          <AppButton
            type="button"
            variant="outlined"
            class="settings-retry-btn"
            :title="t('action_retry')"
            :aria-label="t('action_retry')"
            @click="loadUserSettings"
          >
            <AppIcon name="refresh" size="18px" />
            <span>{{ t('action_retry') }}</span>
          </AppButton>
        </div>
      </div>
      <div class="settings-card-stack">
        <section class="settings-group">
          <div class="settings-group__card settings-group__card--appearance">
            <div class="settings-field-row settings-field-row--color-mode">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">
                  <span>{{ t('settings_color_mode_label') }}</span>
                  <AppMicroConfirm
                    mode="slot"
                    channel="settings:appearance:color-mode"
                    size="16px"
                  />
                </p>
              </div>
              <SettingsColorModePicker
                :model-value="colorModePreference"
                :disabled="savingColorMode || settingsState !== 'ready'"
                :group-label="t('settings_color_mode_legend')"
                :system-label="t('settings_color_mode_system')"
                :light-label="t('settings_color_mode_light')"
                :dark-label="t('settings_color_mode_dark')"
                @update:model-value="handleColorModePreferenceChange"
              />
            </div>
            <div class="settings-field-row settings-field-row--accent">
              <div class="settings-field-row__copy">
                <p id="settings-accent-field-label" class="settings-field-row__label">
                  <span>{{ t('settings_accent_label') }}</span>
                  <AppMicroConfirm mode="slot" channel="settings:appearance:accent" size="16px" />
                </p>
              </div>
              <SettingsAccentPicker
                :model-value="accentPreference"
                :disabled="savingAccent || settingsState !== 'ready'"
                :group-label="t('settings_accent_legend')"
                labelled-by="settings-accent-field-label"
                :labels="{
                  sage: t('settings_accent_sage'),
                  blue: t('settings_accent_blue'),
                  amber: t('settings_accent_amber'),
                  rose: t('settings_accent_rose'),
                  violet: t('settings_accent_violet'),
                  graphite: t('settings_accent_graphite'),
                  teal: t('settings_accent_teal'),
                  terracotta: t('settings_accent_terracotta')
                }"
                @update:model-value="handleAccentPreferenceChange"
              />
            </div>
            <AppFieldRow
              :label="t('settings_interface_animation_label')"
              :hint="t('settings_interface_animation_hint')"
            >
              <template #value>
                <AppSwitch
                  :aria-label="t('settings_interface_animation_label')"
                  :model-value="interfaceAnimationSwitchValue"
                  :busy="savingInterfaceAnimation"
                  :disabled="savingInterfaceAnimation || settingsState !== 'ready'"
                  confirm-channel="settings:switch:interface-animation"
                  @update:model-value="handleInterfaceAnimationToggle"
                />
              </template>
            </AppFieldRow>
          </div>
        </section>

        <p v-if="savingColorMode" class="settings-visually-hidden ui-visually-hidden" role="status">
          {{ t('settings_color_mode_saving') }}
        </p>
        <p v-if="savingAccent" class="settings-visually-hidden ui-visually-hidden" role="status">
          {{ t('settings_accent_saving') }}
        </p>
        <p
          v-if="savingInterfaceAnimation"
          class="settings-visually-hidden ui-visually-hidden"
          role="status"
        >
          {{ t('settings_interface_animation_saving') }}
        </p>
        <p v-if="settingsError" class="settings-error" role="alert">{{ settingsError }}</p>
      </div>
    </section>
  </template>

  <template v-else-if="activeSection === 'reminders'">
    <section class="settings-block" aria-labelledby="settings-reminders-heading">
      <div class="settings-section-head">
        <h2 id="settings-reminders-heading" class="settings-section-title">
          {{ t('settings_tab_reminders') }}
        </h2>
      </div>

      <div
        class="settings-section-error-slot"
        data-testid="settings-section-error-slot"
        aria-live="polite"
      >
        <div
          v-if="settingsState === 'error'"
          class="settings-card-stack settings-section-error-slot__body"
        >
          <p class="settings-error" role="alert">
            {{ settingsError }}
          </p>
          <AppButton
            type="button"
            variant="outlined"
            class="settings-retry-btn"
            :title="t('action_retry')"
            :aria-label="t('action_retry')"
            @click="loadUserSettings"
          >
            <AppIcon name="refresh" size="18px" />
            <span>{{ t('action_retry') }}</span>
          </AppButton>
        </div>
      </div>
      <div class="settings-card-stack">
        <section
          class="settings-group app-outlined-group"
          :aria-label="t('settings_reminders_group_capture_echo')"
        >
          <AppOutlinedGroupLabel>{{
            t('settings_reminders_group_capture_echo')
          }}</AppOutlinedGroupLabel>
          <div class="settings-group__card">
            <AppFieldRow
              :label="t('settings_toggle_capture_echo')"
              :hint="t('settings_toggle_capture_echo_hint')"
              :info-tip="t('settings_toggle_capture_echo_tip')"
              :info-tip-aria-label="t('app_info_tip_more')"
            >
              <template #value>
                <AppSwitch
                  :aria-label="t('settings_toggle_capture_echo')"
                  :model-value="captureEchoEnabled"
                  :busy="savingCaptureEcho"
                  :disabled="settingsState !== 'ready'"
                  confirm-channel="settings:switch:capture-echo"
                  @update:model-value="handleCaptureEchoToggle"
                />
              </template>
            </AppFieldRow>
          </div>
        </section>

        <section
          class="settings-group app-outlined-group"
          :aria-label="t('settings_reminders_group_voice_notification')"
        >
          <AppOutlinedGroupLabel>{{
            t('settings_reminders_group_voice_notification')
          }}</AppOutlinedGroupLabel>
          <div class="settings-group__card">
            <AppFieldRow
              :label="t('settings_toggle_voice_result_notification')"
              :hint="t('settings_toggle_voice_result_notification_hint')"
              :info-tip="t('settings_toggle_voice_result_notification_tip')"
              :info-tip-aria-label="t('app_info_tip_more')"
            >
              <template #extra-hint>
                <p v-if="!voiceRecallOpenEnabled" class="settings-field-row__hint" role="status">
                  {{ t('settings_toggle_voice_result_notification_disabled_reason') }}
                  <button
                    type="button"
                    class="settings-privacy-banner__link settings-goto-shortcuts-link ui-focus-ring--radius-2px"
                    @click="openSettingsSection('shortcuts')"
                  >
                    <AppIcon name="keyboard" size="14px" aria-hidden="true" />
                    <span>{{ t('settings_toggle_voice_result_notification_goto_shortcuts') }}</span>
                  </button>
                </p>
              </template>
              <template #value>
                <AppSwitch
                  :aria-label="t('settings_toggle_voice_result_notification')"
                  :model-value="voiceResultNotificationEnabled"
                  :busy="savingVoiceResultNotification"
                  :disabled="settingsState !== 'ready' || !voiceRecallOpenEnabled"
                  confirm-channel="settings:switch:voice-result-notification"
                  @update:model-value="handleVoiceResultNotificationToggle"
                />
              </template>
            </AppFieldRow>
          </div>
        </section>

        <p v-if="settingsError" class="settings-error" role="alert">{{ settingsError }}</p>
      </div>
    </section>
  </template>

  <template v-else-if="activeSection === 'language'">
    <section class="settings-block" aria-labelledby="settings-language-heading">
      <div class="settings-section-head">
        <h2 id="settings-language-heading" class="settings-section-title">
          {{ t('settings_tab_language') }}
        </h2>
      </div>

      <div
        class="settings-section-error-slot"
        data-testid="settings-section-error-slot"
        aria-live="polite"
      >
        <div
          v-if="settingsState === 'error'"
          class="settings-card-stack settings-section-error-slot__body"
        >
          <p class="settings-error" role="alert">
            {{ settingsError }}
          </p>
          <AppButton
            type="button"
            variant="outlined"
            class="settings-retry-btn"
            :title="t('action_retry')"
            :aria-label="t('action_retry')"
            @click="loadUserSettings"
          >
            <AppIcon name="refresh" size="18px" />
            <span>{{ t('action_retry') }}</span>
          </AppButton>
        </div>
      </div>
      <div class="settings-card-stack">
        <fieldset
          class="settings-group app-outlined-group settings-language-fieldset"
          :disabled="savingUiLocale || settingsState !== 'ready'"
        >
          <AppOutlinedGroupLabel tag="legend">{{
            t('settings_language_legend')
          }}</AppOutlinedGroupLabel>

          <div class="settings-group__card">
            <AppRadioGroup
              class="settings-language-radio-group"
              name="yiveno-ui-locale"
              :model-value="uiLocalePreference"
              :disabled="savingUiLocale || settingsState !== 'ready'"
              :aria-label="t('settings_language_legend')"
              :options="[
                {
                  value: 'system',
                  label: t('settings_language_system'),
                  infoTip: t('settings_language_system_tip'),
                  infoTipAriaLabel: t('app_info_tip_more')
                },
                { value: 'en', label: t('settings_language_en') },
                { value: 'zh_CN', label: t('settings_language_zh_CN') }
              ]"
              @update:model-value="onUiLocaleRadioChange"
            />
          </div>
        </fieldset>

        <p v-if="savingUiLocale" class="settings-visually-hidden ui-visually-hidden" role="status">
          {{ t('settings_language_saving') }}
        </p>
        <p v-if="settingsError" class="settings-error" role="alert">{{ settingsError }}</p>
      </div>
    </section>
  </template>
</template>
