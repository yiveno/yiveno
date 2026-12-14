<script setup lang="ts">
import { computed, inject, type ComponentPublicInstance } from 'vue'
import {
  SETTINGS_HASH_ACCOUNT_DEVICES,
  SETTINGS_HASH_BEHAVIOR_IMPORT,
  SETTINGS_HASH_CHROME_BOOKMARK_SYNC
} from '@/core/settings/settings-sections'
import { PREFERRED_NAME_MAX_LENGTH } from '@/core/identity/preferred-name'
import AppInput from '@/infrastructure/ui/AppInput.vue'
import AppIconButton from '@/infrastructure/ui/AppIconButton.vue'
import AppAccountIdentityChip from '@/infrastructure/ui/AppAccountIdentityChip.vue'
import { BILLING_PLAN_DISPLAY } from '@/core/identity/billing-plan-display'
import { resolveUiLocale, type UiLocalePreference } from '@/core/i18n/ui-locale'
import {
  formatLocalizedDateTime,
  formatVaultSavedAt
} from '@/infrastructure/i18n/format-vault-saved-at'
import { getUILanguage } from '@/infrastructure/i18n/t'
import AppButton from '@/infrastructure/ui/AppButton.vue'
import AppButtonGroup from '@/infrastructure/ui/AppButtonGroup.vue'
import AppFieldRow from '@/infrastructure/ui/AppFieldRow.vue'
import AppOutlinedGroupLabel from '@/infrastructure/ui/AppOutlinedGroupLabel.vue'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'
import AppLinearProgress from '@/infrastructure/ui/AppLinearProgress.vue'
import AppRadioGroup from '@/infrastructure/ui/AppRadioGroup.vue'
import AppSwitch from '@/infrastructure/ui/AppSwitch.vue'
import {
  formatRemainingQuotaPercentLabel,
  resolveQuotaMeterState
} from '@/infrastructure/ui/quota-meter-state'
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
  onPreferredNameBlur,
  onPreferredNameKeydown,
  onPreferredNameDraftInput,
  accountEmail,
  accountSectionState,
  websiteAccountMismatch,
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
  handleRunIncrementalSync,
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
  hostedQuotaState,
  hostedQuotaUsed,
  hostedQuotaLimit,
  hostedQuotaDailyUsed,
  hostedQuotaDailyLimit,
  hostedQuotaResetsAt,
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
  runningIncrementalSync,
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
  syncProgressSlot,
  savingMcpReadOnly,
  savingRecallOutcomeSoftAdjust,
  savingDualThreadLocalLearning,
  savingDualThreadContribute,
  savingSync,
  savingUiLocale,
  savingColorMode,
  savingAccent,
  selectionToolbarActions,
  selectionToolbarActionsDisabled,
  voiceRecallOpenEnabled,
  savingVoiceRecallOpen,
  captureEchoEnabled,
  savingCaptureEcho,
  voiceResultNotificationEnabled,
  savingVoiceResultNotification,
  uiLocalePreference,
  colorModePreference,
  accentPreference,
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
  syncLastPulledAt,
  syncLocalCount,
  syncRemoteCount,
  syncStatusKnown,
  syncStatusState,
  syncStatusError,
  refreshSyncStatus,
  pendingPushCount,
  localSyncableCount,
  uninstallSyncCautionKind,
  t,
  termsOfServiceUrl
} = page

/** AppRadioGroup 发出 string；收窄为 UiLocalePreference 再写入设置。 */
function onUiLocaleRadioChange(value: string): void {
  void handleUiLocalePreferenceChange(value as UiLocalePreference)
}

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

/** 月额度文案全文（已用 / 上限 / 剩余）。 */
const accountQuotaMonthText = computed(() => {
  const meter = accountQuotaMeter.value
  if (!meter || hostedQuotaUsed.value === null || hostedQuotaLimit.value === null) {
    return ''
  }
  return t('settings_quota_meter_month', [
    String(hostedQuotaUsed.value),
    String(hostedQuotaLimit.value),
    String(meter.remaining)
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

/** 试用额度文案全文。 */
const trialQuotaText = computed(() => {
  const meter = trialQuotaMeter.value
  if (!meter || trialLlmUsed.value === null || trialLlmLimit.value === null) {
    return ''
  }
  return t('settings_quota_meter_trial', [
    String(trialLlmUsed.value),
    String(trialLlmLimit.value),
    String(meter.remaining)
  ])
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
  return formatVaultSavedAt(end)
})

/**
 * Pro 价格行：planId 已知 → 对应价+周期；未知 → 通用 hint。
 * Free/trial 不走此 computed。
 */
const proPlanPriceLabel = computed(() => {
  const planId = subscriptionSnapshot.value?.planId
  if (!planId) {
    return t('settings_usage_plan_pro_price_hint')
  }
  const display = BILLING_PLAN_DISPLAY[planId]
  const key =
    display.interval === 'year'
      ? 'settings_usage_plan_pro_price_year'
      : 'settings_usage_plan_pro_price_month'
  return t(key, [`$${display.displayUsd}`])
})

/**
 * 用量限额重置时刻（本地时区年月日+时分，与同步时间行同口径）；
 * 非法 / 缺失 → null（整行不渲染；禁止客户端推导）。
 */
const quotaResetsAtLabel = computed(() => {
  const raw = hostedQuotaResetsAt.value
  if (!raw) {
    return null
  }
  const label = formatLocalizedDateTime(raw)
  return label || null
})

/**
 * 套餐档位纯文案（不用身份签组件；档位签只在页头身份胶囊）。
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
 * 套餐行仍在飞：鉴权未 settle，或已登录非匿名且订阅未 settle。
 * 与页头身份胶囊 pending 同口径。
 */
const planTierPending = computed(() => {
  if (accountSectionState.value === 'loading' || !authStateKnown.value) {
    return true
  }
  if (signedIn.value && !subscriptionKnown.value && subscriptionState.value === 'loading') {
    return true
  }
  return false
})

/** 套餐跳转读屏：有档位才带档位名；pending/unknown 只用分区名。 */
const planTierNavAria = computed(() => {
  if (planTierLabel.value) {
    return t('settings_account_plan_nav_aria', [planTierLabel.value])
  }
  return t('settings_tab_plan_usage')
})

/** 上次同步：本地时区人类可读；无记录时由模板走 sync_off 占位。 */
const syncLastPulledAtLabel = computed(() => {
  const raw = syncLastPulledAt.value
  if (!raw) {
    return null
  }
  const label = formatLocalizedDateTime(raw)
  return label || null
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
    <div class="settings-block" aria-labelledby="settings-capture-heading">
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
          <AppButton type="button" variant="outlined" @click="loadUserSettings">
            {{ t('action_retry') }}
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
              :hint="t('settings_toggle_selection_toolbar_hint')"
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
            >
              <template v-if="chromeBookmarkSyncEnabled" #extra-hint>
                <p class="settings-field-row__hint">
                  {{ t('settings_chrome_bookmark_sync_off_note') }}
                </p>
              </template>
              <template #value>
                <AppSwitch
                  :aria-label="t('settings_toggle_chrome_bookmark_sync')"
                  :model-value="chromeBookmarkSyncEnabled"
                  :busy="savingChromeBookmarkSync"
                  :disabled="settingsState !== 'ready'"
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
              :value="chromeBookmarkImportProgressValue ?? undefined"
              :aria-label="chromeBookmarkImportStatusCopy"
            />
          </div>
        </section>
      </div>
      <p v-if="settingsState === 'ready' && settingsError" class="settings-error" role="alert">
        {{ settingsError }}
      </p>
    </div>
  </template>

  <template v-else-if="activeSection === 'shortcuts'">
    <div class="settings-block" aria-labelledby="settings-shortcuts-heading">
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
          <AppButton type="button" variant="outlined" @click="loadCommands">
            {{ t('action_retry') }}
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
                  <p v-if="row.unbound" class="settings-command-hint">
                    {{ t('settings_command_unbound_hint') }}
                  </p>
                  <p
                    v-if="row.name === 'save_selection' || row.name === 'save_selection_with_note'"
                    class="settings-command-hint"
                  >
                    {{ t('settings_command_selection_hint') }}
                  </p>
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
            >
              <template #extra-hint>
                <p class="settings-field-row__hint">{{ t('settings_voice_recall_privacy') }}</p>
              </template>
              <template #value>
                <AppSwitch
                  :aria-label="t('settings_voice_recall_open_title')"
                  :model-value="voiceRecallOpenEnabled"
                  :busy="savingVoiceRecallOpen"
                  :disabled="settingsState !== 'ready'"
                  @update:model-value="handleVoiceRecallOpenToggle"
                />
              </template>
            </AppFieldRow>

            <AppFieldRow :label="t('settings_open_shortcuts')">
              <template #value>
                <AppButton
                  type="button"
                  :busy="openingShortcuts"
                  :busy-label="t('settings_opening_shortcuts')"
                  :title="t('settings_open_shortcuts')"
                  variant="outlined"
                  @click="handleOpenShortcutsPage"
                >
                  {{ t('settings_open_shortcuts_action') }}
                </AppButton>
              </template>
            </AppFieldRow>
          </div>
        </section>
      </div>
      <p v-if="openShortcutsError" class="settings-error" role="alert">
        {{ openShortcutsError }}
      </p>
    </div>
  </template>

  <template v-else-if="activeSection === 'account'">
    <div class="settings-block" aria-labelledby="settings-account-heading">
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
            class="settings-section-head__action"
            :busy="openingSignOut || signingOut"
            :busy-label="
              openingSignOut ? t('settings_privacy_working') : t('settings_account_signing_out')
            "
            :disabled="savingSync"
            :title="t('settings_account_sign_out')"
            variant="outlined"
            @click="openSignOutDialog"
          >
            {{ t('settings_account_sign_out') }}
          </AppButton>
        </div>
      </div>

      <template v-if="accountSectionState === 'error'">
        <div class="settings-card-stack">
          <p class="settings-error" role="alert">{{ t('settings_error_auth_state') }}</p>
          <AppButton type="button" variant="outlined" @click="loadSyncContext">
            {{ t('action_retry') }}
          </AppButton>
        </div>
      </template>

      <div class="settings-card-stack">
        <!--
            登录 CTA 槽（仅 signed_out 挂 DOM；拓扑由本机快照首帧定）：
            · signed_in：不渲染
            · signed_out：登录提示 + 登录按钮；名/邮箱/套餐仍在下方详细信息区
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
            {{ t('nav_sign_in') }}
          </AppButton>
        </div>

        <section
          class="settings-group app-outlined-group"
          :aria-label="t('settings_account_details_heading')"
        >
          <AppOutlinedGroupLabel>{{ t('settings_account_details_heading') }}</AppOutlinedGroupLabel>
          <div class="settings-group__card">
            <!-- 称呼：账号资料；行内编辑；与 displayName 解耦、无兜底 -->
            <AppFieldRow :label="t('settings_account_preferred_name')">
              <template #value>
                <!-- pending 骨架进与 ready/editing 同 40px 容器，禁裸线矮于终态 -->
                <div
                  v-if="accountSectionState !== 'ready'"
                  class="settings-preferred-name-value"
                  aria-hidden="true"
                >
                  <span class="settings-value-slot__line settings-value-slot__line--mid" />
                </div>
                <div
                  v-else-if="preferredNameEditing"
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
                    :error="preferredNameError || ''"
                    @update:model-value="onPreferredNameDraftInput"
                    @blur="onPreferredNameBlur"
                    @keydown="onPreferredNameKeydown"
                  />
                </div>
                <div v-else class="settings-preferred-name-value">
                  <span
                    class="settings-preferred-name-text"
                    :class="{
                      'settings-preferred-name-text--empty': !preferredName
                    }"
                  >
                    {{ preferredName || t('settings_account_preferred_name_placeholder') }}
                  </span>
                  <AppIconButton
                    v-if="preferredNameEditable"
                    type="button"
                    :title="t('settings_account_preferred_name_edit')"
                    :aria-label="t('settings_account_preferred_name_edit')"
                    :disabled="savingPreferredName"
                    @click="startEditPreferredName"
                  >
                    <AppIcon name="edit_note" size="18px" />
                  </AppIconButton>
                </div>
              </template>
            </AppFieldRow>

            <AppFieldRow :label="t('settings_account_name')">
              <template #value>
                <template v-if="accountSectionState !== 'ready'">
                  <span
                    class="settings-value-slot__line settings-value-slot__line--mid"
                    aria-hidden="true"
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
                <template v-if="accountSectionState !== 'ready'">
                  <span
                    class="settings-value-slot__line settings-value-slot__line--mid"
                    aria-hidden="true"
                  />
                </template>
                <template v-else-if="signedIn && accountEmail">{{ accountEmail }}</template>
                <span v-else class="settings-value-empty" aria-hidden="true">—</span>
              </template>
            </AppFieldRow>

            <AppFieldRow
              variant="nav"
              :label="t('settings_account_plan')"
              :hint="t('settings_account_plan_hint')"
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
                  <AppButton type="button" variant="outlined" @click="loadAccountDevices">
                    {{ t('action_retry') }}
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
                        <span class="settings-device-row__name-text" :title="device.name">{{
                          device.name
                        }}</span>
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
                      <AppButton
                        type="button"
                        variant="filled"
                        :busy="accountDevicesBusyId === device.deviceId"
                        :busy-label="t('settings_account_devices_rename_save')"
                        @click="saveRenameAccountDevice"
                      >
                        {{ t('settings_account_devices_rename_save') }}
                      </AppButton>
                      <AppButton
                        type="button"
                        variant="text"
                        :disabled="accountDevicesBusyId === device.deviceId"
                        @click="cancelRenameAccountDevice"
                      >
                        {{ t('settings_account_devices_rename_cancel') }}
                      </AppButton>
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
                        <AppIcon name="edit_note" size="18px" />
                      </AppIconButton>
                      <AppIconButton
                        v-if="!device.isCurrent"
                        type="button"
                        tone="danger"
                        :disabled="Boolean(accountDevicesBusyId)"
                        :title="t('settings_account_devices_revoke')"
                        :aria-label="t('settings_account_devices_revoke')"
                        @click="openRevokeDeviceDialog(device)"
                      >
                        <AppIcon name="delete" size="18px" />
                      </AppIconButton>
                    </AppButtonGroup>
                  </template>
                </div>
              </template>
            </div>
          </div>
        </section>

        <p
          v-if="websiteAccountMismatch"
          class="settings-status-strip__line settings-status-strip__line--mismatch"
          role="status"
        >
          {{ t('settings_account_website_mismatch') }}
        </p>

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
                  tone="danger"
                  :busy="dataWorking"
                  :busy-label="t('settings_privacy_working')"
                  :disabled="dataWorking || signingOut || savingSync"
                  :title="t('settings_privacy_delete_account')"
                  variant="outlined"
                  @click="openDeleteAccountDialog"
                >
                  {{ t('settings_privacy_delete_account_action') }}
                </AppButton>
              </template>
            </AppFieldRow>
          </div>
        </section>
      </div>
    </div>
  </template>

  <template v-else-if="activeSection === 'plan_usage'">
    <div class="settings-block" aria-labelledby="settings-plan-usage-heading">
      <div class="settings-section-head">
        <h2 id="settings-plan-usage-heading" class="settings-section-title">
          {{ t('settings_tab_plan_usage') }}
        </h2>
      </div>

      <template v-if="accountSectionState === 'error'">
        <div class="settings-card-stack">
          <p class="settings-error" role="alert">{{ t('settings_error_auth_state') }}</p>
          <AppButton type="button" variant="outlined" @click="loadSyncContext">
            {{ t('action_retry') }}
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
                  <span
                    v-if="planTierPending"
                    class="settings-value-slot__line settings-value-slot__line--mid"
                    aria-hidden="true"
                  />
                  <template v-else>{{ planTierLabel }}</template>
                </p>
                <!-- hint 区定高两行：pending/单行/双行只填充，不增删推挤 CTA -->
                <div class="settings-plan-hint-slot" data-testid="settings-plan-hint-slot">
                  <template v-if="!planTierPending && (!signedIn || identityState === 'unknown')">
                    <p class="settings-field-row__hint">
                      {{ t('settings_account_sign_in_hint') }}
                    </p>
                  </template>
                  <template v-else-if="identityState === 'pro'">
                    <p class="settings-field-row__hint">{{ proPlanPriceLabel }}</p>
                    <p v-if="subscriptionPeriodEndLabel" class="settings-field-row__hint">
                      {{
                        subscriptionSnapshot?.cancelAtPeriodEnd
                          ? t('settings_usage_plan_ends', [subscriptionPeriodEndLabel])
                          : t('settings_usage_plan_renews', [subscriptionPeriodEndLabel])
                      }}
                    </p>
                  </template>
                  <template v-else-if="identityState === 'free'">
                    <p class="settings-field-row__hint">
                      {{ t('settings_usage_plan_free_price') }}
                    </p>
                    <p class="settings-field-row__hint">
                      {{ t('settings_usage_plan_pro_price_hint') }}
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
                >
                  {{ t('settings_usage_view_plans') }}
                </AppButton>
                <AppButton
                  v-else-if="!planTierPending && identityState === 'trial'"
                  type="button"
                  variant="filled"
                  :title="t('nav_sign_in')"
                  @click="handleSignIn"
                >
                  {{ t('nav_sign_in') }}
                </AppButton>
              </div>
            </div>
            <div v-if="managePlanError" class="settings-field-retry" role="alert">
              <p class="settings-error">{{ managePlanError }}</p>
              <AppButton type="button" variant="outlined" @click="openManagePlanPortal">
                {{ t('action_retry') }}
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
                  <div class="settings-quota-meter__stats">
                    <span class="settings-value-slot__line settings-value-slot__line--wide" />
                  </div>
                </div>
                <span class="settings-value-slot__line settings-value-slot__line--narrow" />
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
                      :tone="trialQuotaMeter.tone"
                      spectrum="battery"
                    />
                    <div class="settings-quota-meter__stats">
                      <p class="settings-quota-meter__primary">
                        {{ trialQuotaText
                        }}<template v-if="trialQuotaRemainingPctLabel !== null">
                          · {{ trialQuotaRemainingPctLabel }}</template
                        >
                      </p>
                    </div>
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
                    <div class="settings-quota-meter__stats">
                      <span class="settings-value-slot__line settings-value-slot__line--wide" />
                    </div>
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
                      :tone="accountQuotaMeter.tone"
                      spectrum="battery"
                    />
                    <div class="settings-quota-meter__stats">
                      <p class="settings-quota-meter__primary">
                        {{ accountQuotaMonthText
                        }}<template v-if="accountQuotaRemainingPctLabel !== null">
                          · {{ accountQuotaRemainingPctLabel }}</template
                        >
                      </p>
                    </div>
                  </div>
                  <p class="settings-quota-meter__secondary">
                    {{
                      t('settings_quota_meter_today', [
                        String(hostedQuotaDailyUsed ?? 0),
                        String(hostedQuotaDailyLimit ?? 0)
                      ])
                    }}
                  </p>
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
                    <div class="settings-quota-meter__stats">
                      <span class="settings-value-slot__line settings-value-slot__line--wide" />
                    </div>
                  </div>
                  <span class="settings-value-slot__line settings-value-slot__line--narrow" />
                </div>
              </div>
              <div
                v-if="quotaResetsAtLabel || hostedQuotaState === 'loading'"
                class="settings-field-row settings-field-row--quota-reset"
              >
                <div class="settings-field-row__copy">
                  <p v-if="quotaResetsAtLabel" class="settings-field-row__label">
                    {{ t('settings_usage_quota_resets', [quotaResetsAtLabel]) }}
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
              <AppButton type="button" variant="outlined" @click="loadHostedQuota">
                {{ t('action_retry') }}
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
                <template v-if="syncStatusKnown">
                  <template v-if="syncEnabled && syncLastPulledAtLabel">{{
                    syncLastPulledAtLabel
                  }}</template>
                  <template v-else>{{ t('settings_usage_vault_sync_off') }}</template>
                </template>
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
                @click="
                  () => {
                    if (vaultInventoryError) void loadVaultInventoryCounts()
                    if (syncStatusError) void refreshSyncStatus()
                  }
                "
              >
                {{ t('action_retry') }}
              </AppButton>
            </div>
          </div>
        </section>
      </div>
    </div>
  </template>

  <template v-else-if="activeSection === 'sync'">
    <div class="settings-block" aria-labelledby="settings-sync-heading">
      <div class="settings-section-head">
        <h2 id="settings-sync-heading" class="settings-section-title">
          {{ t('settings_tab_sync') }}
        </h2>
      </div>

      <template v-if="accountSectionState === 'error'">
        <div class="settings-card-stack">
          <p class="settings-error" role="alert">{{ t('settings_error_auth_state') }}</p>
          <AppButton type="button" variant="outlined" @click="loadSyncContext">
            {{ t('action_retry') }}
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
              <AppSwitch
                :aria-label="t('settings_sync_toggle')"
                :model-value="syncEnabled"
                :busy="savingSync"
                :disabled="!signedIn || !subscriptionIsPro"
                @update:model-value="handleSyncToggle"
              />
            </div>
            <AppLinearProgress
              v-if="syncProgressSlot === 'saving'"
              class="settings-long-running-progress"
              indeterminate
              indeterminate-reason="settings-sync-saving"
              :aria-label="t('settings_sync_working')"
            />
            <!-- 卡内固定第二行：缺省符 / Pro 提示只填充，禁整块异步插入 -->
            <p class="settings-sync-status-line" role="status">
              <template v-if="showAccountSyncProHint">
                {{ t('settings_sync_pro_required_hint') }}
                <a
                  class="settings-privacy-banner__link"
                  :href="pricingUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {{ t('settings_legal_link_pricing') }}
                </a>
              </template>
              <template v-else>—</template>
            </p>
          </div>
        </section>

        <div v-if="signedIn && syncEnabled" class="settings-actions">
          <AppButton
            type="button"
            :busy="runningIncrementalSync"
            :busy-label="t('settings_sync_now_working')"
            :disabled="savingSync || signingOut"
            :title="t('settings_sync_now')"
            variant="outlined"
            @click="handleRunIncrementalSync"
          >
            {{ t('settings_sync_now') }}
          </AppButton>
          <AppLinearProgress
            v-if="syncProgressSlot === 'incremental'"
            class="settings-long-running-progress settings-long-running-progress--inline"
            indeterminate
            indeterminate-reason="settings-sync-incremental"
            :aria-label="t('settings_sync_now_working')"
          />
        </div>

        <section class="settings-group" :aria-label="t('settings_uninstall_caution_title')">
          <div
            class="settings-group__card"
            :class="{
              'settings-group__card--danger':
                syncStatusState === 'error' || uninstallSyncCautionKind === 'local_only_risk'
            }"
          >
            <div class="settings-uninstall-caution">
              <div class="settings-toggle-copy">
                <span class="settings-toggle-title">{{
                  t('settings_uninstall_caution_title')
                }}</span>
                <span class="settings-toggle-hint">{{ t('settings_uninstall_caution_body') }}</span>
              </div>
              <p
                class="settings-section-copy settings-uninstall-caution__status"
                role="status"
                :data-caution-kind="uninstallSyncCautionKind"
              >
                <template v-if="syncStatusState === 'error'">
                  {{ syncStatusError || t('settings_error_sync_status') }}
                </template>
                <template v-else-if="uninstallSyncCautionKind === 'unknown'">
                  <span class="settings-visually-hidden">{{
                    t('settings_uninstall_caution_checking')
                  }}</span>
                </template>
                <template v-else-if="uninstallSyncCautionKind === 'pending_push'">
                  {{ t('settings_uninstall_caution_pending', [String(pendingPushCount)]) }}
                </template>
                <template v-else-if="uninstallSyncCautionKind === 'all_synced'">
                  {{ t('settings_uninstall_caution_synced') }}
                </template>
                <template v-else-if="uninstallSyncCautionKind === 'local_only_risk'">
                  {{ t('settings_uninstall_caution_local_only', [String(localSyncableCount)]) }}
                </template>
                <template v-else>
                  {{ t('settings_uninstall_caution_local_ok') }}
                </template>
              </p>
              <div
                v-if="syncStatusState === 'error' || uninstallSyncCautionKind === 'local_only_risk'"
                class="settings-uninstall-caution__actions settings-actions"
              >
                <AppButton
                  v-if="syncStatusState === 'error'"
                  type="button"
                  variant="outlined"
                  @click="refreshSyncStatus"
                >
                  {{ t('action_retry') }}
                </AppButton>
                <AppButtonGroup v-else-if="uninstallSyncCautionKind === 'local_only_risk'">
                  <AppButton
                    type="button"
                    :busy="exportWorking"
                    :busy-label="t('settings_privacy_working')"
                    :disabled="restoreWorking || dataWorking || signingOut"
                    :title="t('settings_privacy_export')"
                    variant="outlined"
                    @click="handleExportLocalMemory"
                  >
                    {{ t('settings_privacy_export_action') }}
                  </AppButton>
                  <AppButton
                    v-if="authStateKnown && !signedIn"
                    type="button"
                    variant="tonal"
                    :busy="signingIn"
                    :busy-label="t('settings_account_signing_in')"
                    @click="handleSignIn"
                  >
                    {{ t('nav_sign_in') }}
                  </AppButton>
                </AppButtonGroup>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  </template>

  <template v-else-if="activeSection === 'ai'">
    <div class="settings-block" aria-labelledby="settings-ai-heading">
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
          <AppButton type="button" variant="outlined" @click="loadUserSettings">
            {{ t('action_retry') }}
          </AppButton>
        </div>
      </div>
      <div class="settings-card-stack">
        <section class="settings-group" :aria-label="t('settings_tab_ai')">
          <div class="settings-group__card">
            <AppFieldRow :label="t('settings_ai_toggle')" :hint="t('settings_ai_toggle_hint')">
              <template #value>
                <AppSwitch
                  :model-value="aiFeaturesEnabled"
                  :busy="savingAiFeatures"
                  :disabled="settingsState !== 'ready'"
                  :aria-label="t('settings_ai_toggle')"
                  @update:model-value="handleAiFeaturesToggle"
                />
              </template>
            </AppFieldRow>

            <AppFieldRow
              :label="t('settings_content_extract_toggle')"
              :hint="t('settings_content_extract_toggle_hint')"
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
                  @update:model-value="handleContentExtractToggle"
                />
              </template>
            </AppFieldRow>

            <AppFieldRow
              :label="t('settings_link_sweep_toggle')"
              :hint="t('settings_link_sweep_toggle_hint')"
            >
              <template #value>
                <AppSwitch
                  :model-value="linkStatusSweepEnabled"
                  :busy="savingLinkStatusSweep"
                  :disabled="settingsState !== 'ready'"
                  :aria-label="t('settings_link_sweep_toggle')"
                  @update:model-value="handleLinkStatusSweepToggle"
                />
              </template>
            </AppFieldRow>

            <details class="settings-details">
              <summary class="settings-details__summary">
                <span class="settings-details__summary-label">
                  {{ t('settings_ai_details_summary') }}
                </span>
                <span class="settings-details__chevrons" aria-hidden="true">
                  <AppIcon
                    class="settings-details__chevron settings-details__chevron--down"
                    name="expand_more"
                    size="18px"
                  />
                  <AppIcon
                    class="settings-details__chevron settings-details__chevron--up"
                    name="chevron_up"
                    size="18px"
                  />
                </span>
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
    </div>
  </template>

  <template v-else-if="activeSection === 'personalization'">
    <SettingsPersonalizationPanel
      :t="t"
      :locale="resolveUiLocale(uiLocalePreference, getUILanguage())"
      :dual-thread-local-learning-enabled="
        settingsState === 'ready' ? dualThreadLocalLearningEnabled : null
      "
      :behavior-history-enabled="settingsState === 'ready' ? behaviorHistoryEnabled : null"
    />
  </template>

  <template v-else-if="activeSection === 'privacy'">
    <div class="settings-block" aria-labelledby="settings-privacy-heading">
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
          <AppButton type="button" variant="outlined" @click="loadUserSettings">
            {{ t('action_retry') }}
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
              class="settings-privacy-banner__link"
              :href="privacyPolicyUrl"
              :title="t('settings_privacy_open_policy')"
              target="_blank"
              rel="noopener noreferrer"
            >
              {{ t('settings_privacy_banner_learn_more') }}
            </a>
          </div>
        </aside>

        <section class="settings-group" :aria-label="t('settings_mcp_toggle')">
          <div class="settings-group__card">
            <div class="settings-field-row">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">{{ t('settings_mcp_toggle') }}</p>
                <p class="settings-field-row__hint">{{ t('settings_mcp_toggle_hint') }}</p>
              </div>
              <div class="settings-field-row__value">
                <AppSwitch
                  :model-value="mcpReadOnlyEnabled"
                  :busy="savingMcpReadOnly"
                  :disabled="settingsState !== 'ready'"
                  :aria-label="t('settings_mcp_toggle')"
                  @update:model-value="handleMcpReadOnlyToggle"
                />
              </div>
            </div>
          </div>
        </section>

        <p v-if="settingsError" class="settings-error" role="alert">{{ settingsError }}</p>

        <section
          class="settings-group app-outlined-group"
          :aria-label="t('settings_data_group_adaptation')"
        >
          <AppOutlinedGroupLabel>{{ t('settings_data_group_adaptation') }}</AppOutlinedGroupLabel>
          <div class="settings-group__card">
            <div class="settings-field-row">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">
                  {{ t('settings_data_outcome_soft_adjust_toggle') }}
                </p>
                <p class="settings-field-row__hint">
                  {{ t('settings_data_outcome_soft_adjust_hint') }}
                </p>
              </div>
              <div class="settings-field-row__value">
                <AppSwitch
                  :model-value="recallOutcomePairSoftAdjustEnabled"
                  :busy="savingRecallOutcomeSoftAdjust"
                  :disabled="dataWorking || settingsState !== 'ready'"
                  :aria-label="t('settings_data_outcome_soft_adjust_toggle')"
                  @update:model-value="handleRecallOutcomePairSoftAdjustToggle"
                />
              </div>
            </div>

            <!-- 暗线·本地学习（ADR-027） -->
            <div class="settings-dual-thread-block">
              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">
                    {{ t('settings_dual_thread_local_learning_toggle') }}
                  </p>
                </div>
                <div class="settings-field-row__value">
                  <AppSwitch
                    :model-value="dualThreadLocalLearningEnabled"
                    :busy="savingDualThreadLocalLearning"
                    :disabled="dataWorking || settingsState !== 'ready'"
                    :aria-label="t('settings_dual_thread_local_learning_toggle')"
                    @update:model-value="handleDualThreadLocalLearningToggle"
                  />
                </div>
              </div>
              <ul
                class="settings-dual-thread-intro"
                :aria-label="t('settings_dual_thread_local_learning_toggle')"
              >
                <li>{{ t('settings_dual_thread_local_learning_intro_1') }}</li>
                <li>{{ t('settings_dual_thread_local_learning_intro_2') }}</li>
                <li>{{ t('settings_dual_thread_local_learning_intro_3') }}</li>
                <li>{{ t('settings_dual_thread_local_learning_intro_4') }}</li>
              </ul>
              <details v-if="dualThreadLocalLearningEnabled" class="settings-details">
                <summary class="settings-details__summary">
                  <span class="settings-details__summary-label">
                    {{ t('settings_dual_thread_learning_heading') }}
                  </span>
                  <span class="settings-details__chevrons" aria-hidden="true">
                    <AppIcon
                      class="settings-details__chevron settings-details__chevron--down"
                      name="expand_more"
                      size="18px"
                    />
                    <AppIcon
                      class="settings-details__chevron settings-details__chevron--up"
                      name="chevron_up"
                      size="18px"
                    />
                  </span>
                </summary>
                <div class="settings-dual-thread-learning" aria-live="polite">
                  <template v-if="dualThreadLearningLoading">
                    <p class="settings-visually-hidden" role="status">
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
                      @click="loadDualThreadLearningStatus"
                    >
                      {{ t('action_retry') }}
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
              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">
                    {{ t('settings_dual_thread_contribute_toggle') }}
                  </p>
                </div>
                <div class="settings-field-row__value">
                  <AppSwitch
                    :model-value="dualThreadContributeAggregatesEnabled"
                    :busy="savingDualThreadContribute"
                    :disabled="dualThreadContributeDisabled"
                    :aria-label="t('settings_dual_thread_contribute_toggle')"
                    @update:model-value="handleDualThreadContributeToggle"
                  />
                </div>
              </div>
              <ul
                class="settings-dual-thread-intro"
                :aria-label="t('settings_dual_thread_contribute_toggle')"
              >
                <li>{{ t('settings_dual_thread_contribute_intro_1') }}</li>
                <li>{{ t('settings_dual_thread_contribute_intro_2') }}</li>
                <li>{{ t('settings_dual_thread_contribute_intro_3') }}</li>
                <li>{{ t('settings_dual_thread_contribute_intro_4') }}</li>
              </ul>
              <p v-if="dualThreadContributeGateText" class="settings-field-row__hint" role="status">
                {{ dualThreadContributeGateText }}
              </p>
              <p v-else class="settings-field-row__hint" role="status">
                {{ dualThreadLastContributionText }}
              </p>
              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">
                    {{ t('settings_dual_thread_delete_contributed') }}
                  </p>
                </div>
                <div class="settings-field-row__value">
                  <AppButton
                    type="button"
                    :busy="dualThreadDeleteWorking"
                    :busy-label="t('settings_privacy_working')"
                    :disabled="!signedIn || dataWorking || signingOut || settingsState !== 'ready'"
                    :title="t('settings_dual_thread_delete_contributed')"
                    variant="outlined"
                    @click="handleDeleteDualThreadContributedSketches"
                  >
                    {{ t('settings_dual_thread_delete_contributed_action') }}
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
                  data-testid="settings-clear-recall-adaptation"
                  :busy="dataWorking"
                  :busy-label="t('settings_privacy_working')"
                  :disabled="
                    !syncStatusKnown ||
                    syncLocalCount === 0 ||
                    dataWorking ||
                    exportWorking ||
                    restoreWorking ||
                    signingOut
                  "
                  :title="
                    syncStatusKnown && syncLocalCount === 0
                      ? t('settings_data_clear_disabled_vault_empty')
                      : t('settings_data_clear_recall_adaptation')
                  "
                  variant="outlined"
                  @click="handleClearLocalRecallAdaptation"
                >
                  {{ t('settings_data_clear_recall_adaptation_action') }}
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
            <div :id="SETTINGS_HASH_BEHAVIOR_IMPORT" class="settings-field-row">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">
                  {{ t('settings_behavior_toggle_title') }}
                </p>
                <p class="settings-field-row__hint">
                  {{ t('settings_behavior_toggle_hint') }}
                </p>
                <p v-if="behaviorImportStatusCopy" class="settings-field-row__hint" role="status">
                  {{ behaviorImportStatusCopy }}
                </p>
              </div>
              <div class="settings-field-row__value">
                <AppSwitch
                  :aria-label="t('settings_behavior_toggle_title')"
                  :model-value="behaviorHistoryEnabled"
                  :busy="savingBehaviorHistory"
                  :disabled="settingsState !== 'ready'"
                  @update:model-value="handleBehaviorHistoryToggle"
                />
              </div>
            </div>
            <AppLinearProgress
              v-if="showBehaviorImportProgress"
              class="settings-long-running-progress"
              indeterminate
              indeterminate-reason="settings-behavior-import-working"
              :aria-label="
                behaviorImportStatusCopy || t('settings_behavior_import_progress', ['0'])
              "
            />
            <div class="settings-field-row">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">
                  {{ t('settings_behavior_clear_title') }}
                </p>
                <p class="settings-field-row__hint">
                  {{ t('settings_behavior_clear_hint') }}
                </p>
                <p v-if="behaviorClearDone" class="settings-field-row__hint" role="status">
                  {{ t('settings_behavior_clear_done') }}
                </p>
              </div>
              <div class="settings-field-row__value">
                <AppButton
                  type="button"
                  variant="tonal"
                  :busy="behaviorClearBusy"
                  :busy-label="t('settings_privacy_working')"
                  @click="handleClearBehaviorHistory"
                >
                  {{ t('settings_behavior_clear_action') }}
                </AppButton>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  </template>

  <template v-else-if="activeSection === 'data_management'">
    <div class="settings-block" aria-labelledby="settings-data-management-heading">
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
          <AppButton type="button" variant="outlined" @click="loadUserSettings">
            {{ t('action_retry') }}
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
            <div class="settings-field-row">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">{{ t('settings_media_clear_previews') }}</p>
                <p class="settings-field-row__hint">
                  {{ t('settings_media_clear_previews_hint') }}
                </p>
              </div>
              <div class="settings-field-row__value">
                <AppButton
                  type="button"
                  data-testid="settings-clear-page-previews"
                  :busy="mediaUsageClearWorking"
                  :busy-label="t('settings_privacy_working')"
                  :disabled="
                    mediaUsageClearWorking || dataWorking || exportWorking || restoreWorking
                  "
                  :title="t('settings_media_clear_previews')"
                  variant="outlined"
                  @click="handleClearPagePreviewCache"
                >
                  {{ t('settings_media_clear_previews_action') }}
                </AppButton>
              </div>
            </div>
          </div>
        </section>

        <section
          class="settings-group app-outlined-group"
          :aria-label="t('settings_data_group_backup')"
        >
          <AppOutlinedGroupLabel>{{ t('settings_data_group_backup') }}</AppOutlinedGroupLabel>
          <div class="settings-group__card">
            <div class="settings-field-row">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">{{ t('settings_privacy_export') }}</p>
                <p class="settings-field-row__hint">
                  {{ t('settings_privacy_export_media_note') }}
                </p>
              </div>
              <div class="settings-field-row__value">
                <AppButton
                  type="button"
                  :busy="exportWorking"
                  :busy-label="t('settings_privacy_working')"
                  :disabled="restoreWorking || dataWorking || signingOut"
                  :title="t('settings_privacy_export')"
                  variant="outlined"
                  @click="handleExportLocalMemory"
                >
                  {{ t('settings_privacy_export_action') }}
                </AppButton>
              </div>
            </div>
            <div class="settings-field-row">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">{{ t('settings_privacy_restore') }}</p>
              </div>
              <div class="settings-field-row__value">
                <input
                  :ref="bindRestoreFileInput"
                  type="file"
                  class="settings-file-input"
                  accept=".json,.zip,application/json,application/zip"
                  tabindex="-1"
                  aria-hidden="true"
                  :aria-label="t('settings_privacy_restore')"
                  @change="handleRestoreBackupFileSelected"
                />
                <AppButton
                  type="button"
                  :busy="restoreWorking"
                  :busy-label="t('settings_privacy_working')"
                  :disabled="exportWorking || dataWorking || signingOut"
                  :title="t('settings_privacy_restore')"
                  variant="outlined"
                  @click="handlePickRestoreBackupFile"
                >
                  {{ t('settings_privacy_restore_action') }}
                </AppButton>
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
                <!-- DEF-11：空库判定门控 syncStatusKnown -->
                <p v-if="syncStatusKnown && syncLocalCount === 0" class="settings-field-row__hint">
                  {{ t('settings_data_clear_disabled_vault_empty') }}
                </p>
              </div>
              <div class="settings-field-row__value">
                <AppButton
                  type="button"
                  data-testid="settings-clear-local-memory"
                  :busy="dataWorking || signingOut"
                  :busy-label="t('settings_privacy_working')"
                  :disabled="
                    !syncStatusKnown ||
                    syncLocalCount === 0 ||
                    dataWorking ||
                    exportWorking ||
                    restoreWorking ||
                    signingOut
                  "
                  :title="
                    syncStatusKnown && syncLocalCount === 0
                      ? t('settings_data_clear_disabled_vault_empty')
                      : t('settings_data_clear_device')
                  "
                  variant="outlined"
                  tone="danger"
                  @click="handleClearLocalMemory"
                >
                  {{ t('settings_data_clear_device_action') }}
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
                  :busy="dataWorking"
                  :busy-label="t('settings_privacy_working')"
                  :disabled="dataWorking || signingOut || savingSync"
                  :title="t('settings_privacy_delete_cloud')"
                  variant="outlined"
                  tone="danger"
                  @click="handleDeleteCloudMemory"
                >
                  {{ t('settings_privacy_delete_cloud_action') }}
                </AppButton>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  </template>

  <template v-else-if="activeSection === 'help_legal'">
    <div class="settings-block" aria-labelledby="settings-help-legal-heading">
      <div class="settings-section-head">
        <h2 id="settings-help-legal-heading" class="settings-section-title">
          {{ t('settings_tab_help_legal') }}
        </h2>
      </div>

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
    </div>
  </template>

  <template v-else-if="activeSection === 'appearance'">
    <div class="settings-block" aria-labelledby="settings-appearance-heading">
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
          <AppButton type="button" variant="outlined" @click="loadUserSettings">
            {{ t('action_retry') }}
          </AppButton>
        </div>
      </div>
      <div class="settings-card-stack">
        <section class="settings-group">
          <div class="settings-group__card">
            <div class="settings-field-row settings-field-row--color-mode">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">{{ t('settings_color_mode_label') }}</p>
                <p class="settings-field-row__hint">{{ t('settings_color_mode_hint') }}</p>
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
                  {{ t('settings_accent_label') }}
                </p>
                <p class="settings-field-row__hint">{{ t('settings_accent_hint') }}</p>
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
          </div>
        </section>

        <p v-if="savingColorMode" class="settings-visually-hidden" role="status">
          {{ t('settings_color_mode_saving') }}
        </p>
        <p v-if="savingAccent" class="settings-visually-hidden" role="status">
          {{ t('settings_accent_saving') }}
        </p>
        <p v-if="settingsError" class="settings-error" role="alert">{{ settingsError }}</p>
      </div>
    </div>
  </template>

  <template v-else-if="activeSection === 'reminders'">
    <div class="settings-block" aria-labelledby="settings-reminders-heading">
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
          <AppButton type="button" variant="outlined" @click="loadUserSettings">
            {{ t('action_retry') }}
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
            <div class="settings-field-row">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">
                  {{ t('settings_toggle_capture_echo') }}
                </p>
                <p class="settings-field-row__hint">
                  {{ t('settings_toggle_capture_echo_hint') }}
                </p>
              </div>
              <div class="settings-field-row__value">
                <AppSwitch
                  :aria-label="t('settings_toggle_capture_echo')"
                  :model-value="captureEchoEnabled"
                  :busy="savingCaptureEcho"
                  :disabled="settingsState !== 'ready'"
                  @update:model-value="handleCaptureEchoToggle"
                />
              </div>
            </div>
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
            <div class="settings-field-row">
              <div class="settings-field-row__copy">
                <p class="settings-field-row__label">
                  {{ t('settings_toggle_voice_result_notification') }}
                </p>
                <p class="settings-field-row__hint">
                  {{ t('settings_toggle_voice_result_notification_hint') }}
                </p>
                <p v-if="!voiceRecallOpenEnabled" class="settings-field-row__hint" role="status">
                  {{ t('settings_toggle_voice_result_notification_disabled_reason') }}
                  <button
                    type="button"
                    class="settings-privacy-banner__link"
                    @click="openSettingsSection('shortcuts')"
                  >
                    {{ t('settings_toggle_voice_result_notification_goto_shortcuts') }}
                  </button>
                </p>
              </div>
              <div class="settings-field-row__value">
                <AppSwitch
                  :aria-label="t('settings_toggle_voice_result_notification')"
                  :model-value="voiceResultNotificationEnabled"
                  :busy="savingVoiceResultNotification"
                  :disabled="settingsState !== 'ready' || !voiceRecallOpenEnabled"
                  @update:model-value="handleVoiceResultNotificationToggle"
                />
              </div>
            </div>
          </div>
        </section>

        <p v-if="settingsError" class="settings-error" role="alert">{{ settingsError }}</p>
      </div>
    </div>
  </template>

  <template v-else-if="activeSection === 'language'">
    <div class="settings-block" aria-labelledby="settings-language-heading">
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
          <AppButton type="button" variant="outlined" @click="loadUserSettings">
            {{ t('action_retry') }}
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
                  description: t('settings_language_system_hint')
                },
                { value: 'en', label: t('settings_language_en') },
                { value: 'zh_CN', label: t('settings_language_zh_CN') }
              ]"
              @update:model-value="onUiLocaleRadioChange"
            />
          </div>
        </fieldset>

        <p v-if="savingUiLocale" class="settings-visually-hidden" role="status">
          {{ t('settings_language_saving') }}
        </p>
        <p v-if="settingsError" class="settings-error" role="alert">{{ settingsError }}</p>
      </div>
    </div>
  </template>
</template>
