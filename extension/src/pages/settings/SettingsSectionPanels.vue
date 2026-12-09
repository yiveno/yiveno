<script setup lang="ts">
import { computed, inject, type ComponentPublicInstance } from 'vue'
import {
  SETTINGS_HASH_BEHAVIOR_IMPORT,
  SETTINGS_HASH_CHROME_BOOKMARK_SYNC
} from '@/core/settings/settings-sections'
import { BILLING_PLAN_DISPLAY } from '@/core/identity/billing-plan-display'
import {
  formatLocalizedDateTime,
  formatVaultSavedAt
} from '@/infrastructure/i18n/format-vault-saved-at'
import { getUILanguage } from '@/infrastructure/i18n/t'
import AppButton from '@/infrastructure/ui/AppButton.vue'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'
import AppLinearProgress from '@/infrastructure/ui/AppLinearProgress.vue'
import AppSkeleton from '@/infrastructure/ui/AppSkeleton.vue'
import AppSwitch from '@/infrastructure/ui/AppSwitch.vue'
import { resolveQuotaMeterState } from '@/infrastructure/ui/quota-meter-state'
import SettingsAccentPicker from '@/pages/settings/SettingsAccentPicker.vue'
import SettingsColorModePicker from '@/pages/settings/SettingsColorModePicker.vue'
import SettingsThirdPartySourceGroup from '@/pages/settings/SettingsThirdPartySourceGroup.vue'
import {
  formatDualThreadLearningTimingMs,
  resolveDualThreadLearningLabel
} from '@/pages/settings/dual-thread-learning-label'
import {
  shouldShowAccountSyncProHint,
  type SettingsPageController
} from '@/pages/settings/use-settings-page'

defineOptions({ name: 'SettingsSectionPanels' })

const page = inject<SettingsPageController>('settingsPage')!

/** 模板 ref 绑定：controller 内为 Ref，须写 .value。 */
function bindRaindropFileInput(el: Element | ComponentPublicInstance | null): void {
  page.raindropFileInputRef.value = el as HTMLInputElement | null
}

function bindPocketFileInput(el: Element | ComponentPublicInstance | null): void {
  page.pocketFileInputRef.value = el as HTMLInputElement | null
}

function bindRestoreFileInput(el: Element | ComponentPublicInstance | null): void {
  page.restoreFileInputRef.value = el as HTMLInputElement | null
}

const {
  accountDisplayName,
  accountEmail,
  accountPageUrl,
  accountSectionState,
  websiteAccountMismatch,
  activeSection,
  openSettingsSection,
  bookmarkInventoryCount,
  excerptInventoryCount,
  aiFeaturesEnabled,
  contentExtractEnabled,
  contentExtractBeyondScanCapVisible,
  linkStatusSweepEnabled,
  chromeBookmarkImportIsReimport,
  chromeBookmarkImportStatusCopy,
  chromeBookmarkImportStatusKind,
  chromeBookmarkImportProgressValue,
  chromeBookmarkSyncEnabled,
  showChromeBookmarkImportEntry,
  commandRows,
  commandsError,
  commandsState,
  dataWorking,
  exportWorking,
  handleAiFeaturesToggle,
  handleContentExtractToggle,
  handleLinkStatusSweepToggle,
  handleChromeBookmarkSyncToggle,
  handleImportChromeBookmarks,
  handleBehaviorHistoryToggle,
  handleClearBehaviorHistory,
  handleSignIn,
  openBindOtpModal,
  isAnonymous,
  trialEmbedLimit,
  trialEmbedRemaining,
  trialLlmUsed,
  trialLlmLimit,
  handleClearLocalMemory,
  handleClearLocalRecallAdaptation,
  handleRecallOutcomePairSoftAdjustToggle,
  handleDeleteCloudMemory,
  handleExportLocalMemory,
  handleMcpReadOnlyToggle,
  handleDualThreadLocalLearningToggle,
  handleDualThreadContributeToggle,
  handleDeleteDualThreadContributedSketches,
  handleOpenShortcutsPage,
  handlePickPocketImportFile,
  handlePickRaindropImportFile,
  handlePickRestoreBackupFile,
  handlePocketFileSelected,
  handleRaindropFileSelected,
  handleRestoreBackupFileSelected,
  handleRunIncrementalSync,
  handleSelectionToolbarToggle,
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
  hostedQuotaResetsAt,
  identityState,
  mcpReadOnlyEnabled,
  recallOutcomePairSoftAdjustEnabled,
  dualThreadLocalLearningEnabled,
  dualThreadContributeAggregatesEnabled,
  dualThreadLearningSketch,
  dualThreadLearningLoading,
  dualThreadLearningError,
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
  loadThirdPartyCorpusSummary,
  loadUserSettings,
  reimportChromeBookmarksBusy,
  reimportChromeBookmarksDone,
  reimportChromeBookmarksDoneText,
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
  savingSelectionToolbar,
  savingSync,
  savingUiLocale,
  savingColorMode,
  savingAccent,
  selectionToolbarEnabled,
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
  subscriptionSnapshot,
  syncEnabled,
  syncLastPulledAt,
  syncLocalCount,
  syncRemoteCount,
  syncStatusKnown,
  pendingPushCount,
  localSyncableCount,
  uninstallSyncCautionKind,
  t,
  termsOfServiceUrl,
  thirdPartyCorpusSummary,
  thirdPartyImportWorking,
  thirdPartySummaryLoading
} = page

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

/** 月额度文案全文（进度条 aria-valuetext 同源）。 */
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

/** 月额度剩余百分比；limit≤0 不显示。 */
const accountQuotaRemainingPct = computed(() => {
  const meter = accountQuotaMeter.value
  const limit = hostedQuotaLimit.value
  if (!meter || limit === null || limit <= 0) {
    return null
  }
  return Math.round((meter.remaining / limit) * 100)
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

/** 试用额度剩余百分比；limit≤0 不显示。 */
const trialQuotaRemainingPct = computed(() => {
  const meter = trialQuotaMeter.value
  const limit = trialLlmLimit.value
  if (!meter || limit === null || limit <= 0) {
    return null
  }
  return Math.round((meter.remaining / limit) * 100)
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
 * 用量限额重置日（本地时区仅日期）；非法 / 缺失 → null（整行不渲染）。
 */
const quotaResetsAtLabel = computed(() => {
  const raw = hostedQuotaResetsAt.value
  if (!raw) {
    return null
  }
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) {
    return null
  }
  return date.toLocaleDateString(getUILanguage(), {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  })
})

/**
 * 套餐档位纯文案（不用身份签组件；签仅 Side Panel 页头）。
 * 未登录按试用文案，与历史套餐行默认一致。
 */
const planTierLabel = computed(() => {
  const state = signedIn.value ? identityState.value : 'trial'
  switch (state) {
    case 'pro':
      return t('settings_subscription_tier_pro')
    case 'free':
      return t('settings_subscription_tier_free')
    case 'trial':
      return t('account_identity_trial')
    default:
      return t('account_identity_trial')
  }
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
</script>

<template>
  <template v-if="activeSection === 'capture'">
    <div class="settings-block" aria-labelledby="settings-capture-heading">
      <div class="settings-section-head">
        <h2 id="settings-capture-heading" class="settings-section-title">
          {{ t('settings_tab_capture_import') }}
        </h2>
      </div>

      <template v-if="settingsState === 'loading'">
        <p class="settings-visually-hidden" role="status">{{ t('settings_loading') }}</p>
        <div class="settings-card-stack" aria-hidden="true">
          <section class="settings-group">
            <h3 class="settings-group__label">{{ t('settings_capture_group_save') }}</h3>
            <div class="settings-group__card">
              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <AppSkeleton width="42%" height="calc(var(--text-body) * var(--leading-snug))" />
                  <AppSkeleton width="78%" height="calc(var(--text-meta) * var(--leading-snug))" />
                </div>
                <AppSkeleton width="40px" height="24px" radius="999px" />
              </div>
            </div>
          </section>
          <section class="settings-group">
            <h3 class="settings-group__label">
              {{ t('settings_capture_group_chrome_bookmarks') }}
            </h3>
            <div class="settings-group__card">
              <div
                v-for="index in 2"
                :key="`capture-bookmark-skel-${index}`"
                class="settings-field-row"
              >
                <div class="settings-field-row__copy">
                  <AppSkeleton width="48%" height="calc(var(--text-body) * var(--leading-snug))" />
                  <AppSkeleton width="72%" height="calc(var(--text-meta) * var(--leading-snug))" />
                </div>
                <AppSkeleton width="40px" height="24px" radius="999px" />
              </div>
            </div>
          </section>
        </div>
      </template>
      <template v-else-if="settingsState === 'error'">
        <div class="settings-card-stack">
          <p class="settings-error" role="alert">
            {{ settingsError }}
          </p>
          <AppButton type="button" variant="outlined" @click="loadUserSettings">
            {{ t('action_retry') }}
          </AppButton>
        </div>
      </template>

      <template v-else>
        <div class="settings-card-stack">
          <section class="settings-group" :aria-label="t('settings_capture_group_save')">
            <h3 class="settings-group__label">{{ t('settings_capture_group_save') }}</h3>
            <div class="settings-group__card">
              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">
                    {{ t('settings_toggle_selection_toolbar') }}
                  </p>
                  <p class="settings-field-row__hint">
                    {{ t('settings_toggle_selection_toolbar_hint') }}
                  </p>
                </div>
                <div class="settings-field-row__value">
                  <AppSwitch
                    :aria-label="t('settings_toggle_selection_toolbar')"
                    :model-value="selectionToolbarEnabled"
                    :busy="savingSelectionToolbar"
                    @update:model-value="handleSelectionToolbarToggle"
                  />
                </div>
              </div>
            </div>
          </section>

          <section
            class="settings-group"
            :aria-label="t('settings_capture_group_chrome_bookmarks')"
          >
            <h3 class="settings-group__label">
              {{ t('settings_capture_group_chrome_bookmarks') }}
            </h3>
            <div class="settings-group__card">
              <div :id="SETTINGS_HASH_CHROME_BOOKMARK_SYNC" class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">
                    {{ t('settings_toggle_chrome_bookmark_sync') }}
                  </p>
                  <p class="settings-field-row__hint">
                    {{ t('settings_chrome_bookmark_sync_intro') }}
                  </p>
                  <p v-if="chromeBookmarkSyncEnabled" class="settings-field-row__hint">
                    {{ t('settings_chrome_bookmark_sync_off_note') }}
                  </p>
                </div>
                <div class="settings-field-row__value">
                  <AppSwitch
                    :aria-label="t('settings_toggle_chrome_bookmark_sync')"
                    :model-value="chromeBookmarkSyncEnabled"
                    :busy="savingChromeBookmarkSync"
                    @update:model-value="handleChromeBookmarkSyncToggle"
                  />
                </div>
              </div>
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
              <div v-if="showChromeBookmarkImportEntry" class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">
                    {{ t('settings_chrome_bookmark_import_title') }}
                  </p>
                  <p class="settings-field-row__hint">
                    {{ t('settings_chrome_bookmark_import_hint') }}
                  </p>
                  <p
                    v-if="reimportChromeBookmarksDone"
                    class="settings-field-row__hint"
                    role="status"
                  >
                    {{ reimportChromeBookmarksDoneText }}
                  </p>
                </div>
                <div class="settings-field-row__value">
                  <AppButton
                    type="button"
                    variant="tonal"
                    :busy="
                      reimportChromeBookmarksBusy || chromeBookmarkImportStatusKind === 'running'
                    "
                    @click="handleImportChromeBookmarks"
                  >
                    {{
                      chromeBookmarkImportIsReimport
                        ? t('settings_action_reimport_chrome_bookmarks')
                        : t('settings_action_import_chrome_bookmarks')
                    }}
                  </AppButton>
                </div>
              </div>
            </div>
          </section>

          <section class="settings-group" :aria-label="t('settings_tab_third_party')">
            <h3 class="settings-group__label">{{ t('settings_tab_third_party') }}</h3>
            <SettingsThirdPartySourceGroup
              source="raindrop"
              title-key="settings_data_import_raindrop"
              guide-key="settings_third_party_import_raindrop_guide"
              accept=".html,.htm,.csv,.json,text/html,text/csv,application/json"
              :bind-file-input="bindRaindropFileInput"
              :on-pick-file="handlePickRaindropImportFile"
              :on-file-selected="handleRaindropFileSelected"
            />

            <SettingsThirdPartySourceGroup
              source="pocket"
              title-key="settings_data_import_pocket"
              guide-key="settings_third_party_import_pocket_guide"
              accept=".html,.htm,text/html"
              :bind-file-input="bindPocketFileInput"
              :on-pick-file="handlePickPocketImportFile"
              :on-file-selected="handlePocketFileSelected"
            />

            <AppButton
              v-if="thirdPartyCorpusSummary === null && !thirdPartySummaryLoading"
              type="button"
              variant="outlined"
              @click="loadThirdPartyCorpusSummary"
            >
              {{ t('action_retry') }}
            </AppButton>
          </section>
        </div>
      </template>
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

      <template v-if="commandsState === 'loading'">
        <p class="settings-visually-hidden" role="status">{{ t('settings_commands_loading') }}</p>
        <div class="settings-card-stack" aria-hidden="true">
          <section class="settings-group">
            <div class="settings-group__card">
              <ul class="settings-command-list">
                <li v-for="index in 5" :key="`command-skel-${index}`" class="settings-field-row">
                  <div class="settings-field-row__copy">
                    <AppSkeleton
                      width="52%"
                      height="calc(var(--text-body) * var(--leading-snug))"
                    />
                    <AppSkeleton
                      width="36%"
                      height="calc(var(--text-meta) * var(--leading-snug))"
                    />
                  </div>
                  <AppSkeleton width="72px" height="28px" radius="var(--radius-sm)" />
                </li>
              </ul>
              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <AppSkeleton width="44%" height="calc(var(--text-body) * var(--leading-snug))" />
                  <AppSkeleton width="80%" height="calc(var(--text-meta) * var(--leading-snug))" />
                </div>
                <AppSkeleton width="40px" height="24px" radius="999px" />
              </div>
              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <AppSkeleton width="46%" height="calc(var(--text-body) * var(--leading-snug))" />
                </div>
                <AppSkeleton width="96px" height="32px" radius="var(--radius-sm)" />
              </div>
            </div>
          </section>
        </div>
      </template>
      <template v-else-if="commandsState === 'error'">
        <div class="settings-card-stack">
          <p class="settings-error" role="alert">
            {{ commandsError }}
          </p>
          <AppButton type="button" variant="outlined" @click="loadCommands">
            {{ t('action_retry') }}
          </AppButton>
        </div>
      </template>

      <template v-else>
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
                      v-if="
                        row.name === 'save_selection' || row.name === 'save_selection_with_note'
                      "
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

              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">
                    {{ t('settings_voice_recall_open_title') }}
                  </p>
                  <p class="settings-field-row__hint">
                    {{ t('settings_voice_recall_open_hint') }}
                  </p>
                  <p class="settings-field-row__hint">{{ t('settings_voice_recall_privacy') }}</p>
                </div>
                <div class="settings-field-row__value">
                  <AppSwitch
                    :aria-label="t('settings_voice_recall_open_title')"
                    :model-value="voiceRecallOpenEnabled"
                    :busy="savingVoiceRecallOpen"
                    @update:model-value="handleVoiceRecallOpenToggle"
                  />
                </div>
              </div>

              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">{{ t('settings_open_shortcuts') }}</p>
                </div>
                <div class="settings-field-row__value">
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
                </div>
              </div>
            </div>
          </section>
        </div>
      </template>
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
        <AppButton
          v-if="accountSectionState === 'ready' && signedIn && !isAnonymous"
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

      <template v-if="accountSectionState === 'loading'">
        <p class="settings-visually-hidden" role="status">{{ t('settings_loading') }}</p>
        <div class="settings-card-stack" aria-hidden="true">
          <section class="settings-group">
            <h3 class="settings-group__label">{{ t('settings_account_details_heading') }}</h3>
            <div class="settings-group__card">
              <div v-for="index in 4" :key="`account-skel-${index}`" class="settings-field-row">
                <div class="settings-field-row__copy">
                  <AppSkeleton width="28%" height="calc(var(--text-body) * var(--leading-snug))" />
                  <AppSkeleton width="62%" height="calc(var(--text-meta) * var(--leading-snug))" />
                </div>
                <AppSkeleton width="5.5rem" height="20px" />
              </div>
            </div>
          </section>
        </div>
      </template>

      <template v-else-if="accountSectionState === 'error'">
        <div class="settings-card-stack">
          <p class="settings-error" role="alert">{{ t('settings_error_auth_state') }}</p>
          <AppButton type="button" variant="outlined" @click="loadSyncContext">
            {{ t('action_retry') }}
          </AppButton>
        </div>
      </template>

      <template v-else>
        <div class="settings-card-stack">
          <div v-if="!signedIn" class="settings-sign-in-row">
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

          <section class="settings-group" :aria-label="t('settings_account_details_heading')">
            <h3 class="settings-group__label">{{ t('settings_account_details_heading') }}</h3>
            <div class="settings-group__card">
              <div v-if="signedIn && accountDisplayName" class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">{{ t('settings_account_name') }}</p>
                  <p class="settings-field-row__hint">{{ t('settings_account_name_hint') }}</p>
                </div>
                <p class="settings-field-row__value">{{ accountDisplayName }}</p>
              </div>

              <div v-if="signedIn && isAnonymous" class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">{{ t('settings_account_email') }}</p>
                  <p class="settings-field-row__hint">{{ t('settings_trial_account_hint') }}</p>
                </div>
                <div class="settings-field-row__value">
                  <AppButton
                    type="button"
                    variant="filled"
                    :title="t('bind_otp_modal_trigger')"
                    @click="openBindOtpModal"
                  >
                    {{ t('bind_otp_modal_trigger') }}
                  </AppButton>
                </div>
              </div>
              <div v-else-if="signedIn" class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">{{ t('settings_account_email') }}</p>
                  <p class="settings-field-row__hint">{{ t('settings_account_email_hint') }}</p>
                </div>
                <p class="settings-field-row__value">{{ accountEmail }}</p>
              </div>

              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">{{ t('settings_account_plan') }}</p>
                  <p class="settings-field-row__hint">{{ t('settings_account_plan_hint') }}</p>
                </div>
                <button
                  type="button"
                  class="settings-field-row__nav"
                  :title="t('settings_tab_plan_usage')"
                  :aria-label="t('settings_tab_plan_usage')"
                  @click="openSettingsSection('plan_usage')"
                >
                  <span class="settings-plan-tier-label">{{ planTierLabel }}</span>
                  <AppIcon name="chevron_right" size="18px" />
                </button>
              </div>

              <a
                class="settings-field-row settings-field-row--link"
                :href="accountPageUrl"
                target="_blank"
                rel="noopener noreferrer"
                :title="t('settings_account_security')"
                :aria-label="t('settings_account_security')"
              >
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">{{ t('settings_account_security') }}</p>
                  <p class="settings-field-row__hint">{{ t('settings_account_security_hint') }}</p>
                </div>
                <AppIcon name="arrow_up_right" size="18px" />
              </a>
            </div>
          </section>

          <p v-if="signedIn && isAnonymous" class="settings-section-copy" role="status">
            {{ t('settings_account_fact_local_only') }}
          </p>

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
              <div class="settings-field-row settings-field-row--danger">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">
                    {{ t('settings_privacy_delete_account') }}
                  </p>
                  <p class="settings-field-row__hint">
                    {{ t('settings_privacy_delete_account_hint') }}
                  </p>
                </div>
                <div class="settings-field-row__value">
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
                </div>
              </div>
            </div>
          </section>
        </div>
      </template>
    </div>
  </template>

  <template v-else-if="activeSection === 'plan_usage'">
    <div class="settings-block" aria-labelledby="settings-plan-usage-heading">
      <div class="settings-section-head">
        <h2 id="settings-plan-usage-heading" class="settings-section-title">
          {{ t('settings_tab_plan_usage') }}
        </h2>
      </div>

      <template v-if="accountSectionState === 'loading'">
        <p class="settings-visually-hidden" role="status">{{ t('settings_loading') }}</p>
        <div class="settings-card-stack" aria-hidden="true">
          <section v-for="block in 3" :key="`usage-skel-${block}`" class="settings-group">
            <div class="settings-group__card">
              <div
                v-for="index in 3"
                :key="`usage-row-${block}-${index}`"
                class="settings-field-row"
              >
                <div class="settings-field-row__copy">
                  <AppSkeleton width="36%" height="calc(var(--text-body) * var(--leading-snug))" />
                  <AppSkeleton width="70%" height="calc(var(--text-meta) * var(--leading-snug))" />
                </div>
                <AppSkeleton width="4.5rem" height="20px" />
              </div>
            </div>
          </section>
        </div>
      </template>

      <template v-else-if="accountSectionState === 'error'">
        <div class="settings-card-stack">
          <p class="settings-error" role="alert">{{ t('settings_error_auth_state') }}</p>
          <AppButton type="button" variant="outlined" @click="loadSyncContext">
            {{ t('action_retry') }}
          </AppButton>
        </div>
      </template>

      <template v-else>
        <div class="settings-card-stack">
          <section class="settings-group" :aria-label="t('settings_usage_current_plan')">
            <h3 class="settings-group__label">{{ t('settings_usage_current_plan') }}</h3>
            <div class="settings-group__card">
              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">{{ planTierLabel }}</p>
                  <template v-if="!signedIn || identityState === 'unknown'">
                    <p class="settings-field-row__hint">{{ t('settings_account_sign_in_hint') }}</p>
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
                    <p class="settings-field-row__hint">{{ t('settings_trial_account_hint') }}</p>
                  </template>
                </div>
                <div class="settings-field-row__value">
                  <AppButton
                    v-if="identityState === 'pro'"
                    type="button"
                    variant="outlined"
                    :title="t('settings_usage_manage_plan')"
                    :href="accountPageUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {{ t('settings_usage_manage_plan') }}
                  </AppButton>
                  <AppButton
                    v-else-if="identityState === 'free' || !signedIn"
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
                    v-else-if="identityState === 'trial'"
                    type="button"
                    variant="filled"
                    :title="t('bind_otp_modal_trigger')"
                    @click="openBindOtpModal"
                  >
                    {{ t('bind_otp_modal_trigger') }}
                  </AppButton>
                </div>
              </div>
            </div>
          </section>

          <section class="settings-group" :aria-label="t('settings_usage_limits')">
            <h3 class="settings-group__label">{{ t('settings_usage_limits') }}</h3>
            <div class="settings-group__card">
              <p class="settings-quota-meter__scope">
                {{ t('settings_usage_quota_scope') }}
              </p>

              <template v-if="signedIn && isAnonymous">
                <div class="settings-quota-meter" role="status">
                  <template
                    v-if="trialQuotaMeter && trialLlmUsed !== null && trialLlmLimit !== null"
                  >
                    <AppLinearProgress
                      :value="trialQuotaMeter.ratio"
                      :aria-label="t('settings_quota_meter_label')"
                      :aria-value-text="trialQuotaText"
                      :tone="trialQuotaMeter.tone"
                    />
                    <div class="settings-quota-meter__stats">
                      <p class="settings-quota-meter__primary">
                        {{ trialQuotaText
                        }}<template v-if="trialQuotaRemainingPct !== null">
                          · {{ trialQuotaRemainingPct }}%</template
                        >
                      </p>
                      <p
                        v-if="trialQuotaMeter.exhaustedBy === 'trial'"
                        class="settings-quota-meter__alert"
                      >
                        {{ t('settings_quota_exhausted_trial') }}
                      </p>
                    </div>
                  </template>
                  <div v-else class="settings-quota-skeleton" aria-hidden="true">
                    <AppSkeleton width="100%" height="4px" />
                    <AppSkeleton width="58%" height="12px" />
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
                    <div v-else aria-hidden="true">
                      <AppSkeleton width="64%" height="12px" />
                    </div>
                  </div>
                </div>
              </template>

              <template v-else-if="signedIn">
                <div class="settings-quota-meter" role="status">
                  <template
                    v-if="
                      accountQuotaMeter && hostedQuotaUsed !== null && hostedQuotaLimit !== null
                    "
                  >
                    <AppLinearProgress
                      :value="accountQuotaMeter.ratio"
                      :aria-label="t('settings_quota_meter_label')"
                      :aria-value-text="accountQuotaMonthText"
                      :tone="accountQuotaMeter.tone"
                    />
                    <div class="settings-quota-meter__stats">
                      <p class="settings-quota-meter__primary">
                        {{ accountQuotaMonthText
                        }}<template v-if="accountQuotaRemainingPct !== null">
                          · {{ accountQuotaRemainingPct }}%</template
                        >
                      </p>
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
                    </div>
                  </template>
                  <div v-else class="settings-quota-skeleton" aria-hidden="true">
                    <AppSkeleton width="100%" height="4px" />
                    <AppSkeleton width="58%" height="12px" />
                    <AppSkeleton width="36%" height="12px" />
                  </div>
                </div>
                <div v-if="quotaResetsAtLabel" class="settings-field-row">
                  <div class="settings-field-row__copy">
                    <p class="settings-field-row__label">
                      {{ t('settings_usage_quota_resets', [quotaResetsAtLabel]) }}
                    </p>
                  </div>
                </div>
              </template>

              <template v-else>
                <p class="settings-quota-meter__scope">{{ t('settings_ai_quota_sign_in') }}</p>
              </template>

              <p
                v-if="hostedQuotaError"
                class="settings-status-strip__line settings-error"
                role="alert"
              >
                {{ hostedQuotaError }}
              </p>
            </div>
          </section>

          <section class="settings-group" :aria-label="t('settings_usage_vault')">
            <h3 class="settings-group__label">{{ t('settings_usage_vault') }}</h3>
            <div class="settings-group__card">
              <template v-if="!syncStatusKnown">
                <div
                  v-for="index in 4"
                  :key="`vault-skel-${index}`"
                  class="settings-field-row"
                  aria-hidden="true"
                >
                  <div class="settings-field-row__copy">
                    <AppSkeleton width="40%" height="14px" />
                    <AppSkeleton width="55%" height="12px" />
                  </div>
                  <AppSkeleton width="2.5rem" height="14px" />
                </div>
              </template>
              <template v-else>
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
                    <AppSkeleton v-else width="2rem" height="14px" />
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
                    <AppSkeleton v-else width="2rem" height="14px" />
                  </p>
                </div>
                <div class="settings-field-row">
                  <div class="settings-field-row__copy">
                    <p class="settings-field-row__label">{{ t('settings_usage_vault_cloud') }}</p>
                  </div>
                  <p class="settings-field-row__value">{{ syncRemoteCount }}</p>
                </div>
                <div class="settings-field-row">
                  <div class="settings-field-row__copy">
                    <p class="settings-field-row__label">
                      {{ t('settings_usage_vault_last_sync') }}
                    </p>
                  </div>
                  <p class="settings-field-row__value">
                    <template v-if="syncEnabled && syncLastPulledAtLabel">{{
                      syncLastPulledAtLabel
                    }}</template>
                    <template v-else>{{ t('settings_usage_vault_sync_off') }}</template>
                  </p>
                </div>
              </template>
            </div>
          </section>
        </div>
      </template>
    </div>
  </template>

  <template v-else-if="activeSection === 'sync'">
    <div class="settings-block" aria-labelledby="settings-sync-heading">
      <div class="settings-section-head">
        <h2 id="settings-sync-heading" class="settings-section-title">
          {{ t('settings_tab_sync') }}
        </h2>
      </div>

      <template v-if="accountSectionState === 'loading'">
        <p class="settings-visually-hidden" role="status">{{ t('settings_loading') }}</p>
        <div class="settings-card-stack" aria-hidden="true">
          <section class="settings-group">
            <div class="settings-group__card">
              <div class="settings-skeleton-toggle">
                <div class="settings-skeleton-toggle__copy">
                  <AppSkeleton width="42%" height="calc(var(--text-body) * var(--leading-snug))" />
                </div>
                <AppSkeleton width="52px" height="40px" radius="999px" />
              </div>
              <div class="settings-status settings-group__status settings-account-slot--pro-hint">
                <AppSkeleton width="68%" height="calc(var(--text-meta) * var(--leading-snug))" />
              </div>
            </div>
          </section>
        </div>
      </template>

      <template v-else-if="accountSectionState === 'error'">
        <div class="settings-card-stack">
          <p class="settings-error" role="alert">{{ t('settings_error_auth_state') }}</p>
          <AppButton type="button" variant="outlined" @click="loadSyncContext">
            {{ t('action_retry') }}
          </AppButton>
        </div>
      </template>

      <template v-else>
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
                :aria-label="t('settings_sync_working')"
              />
              <p
                v-if="showAccountSyncProHint"
                class="settings-status settings-group__status"
                role="status"
              >
                {{ t('settings_sync_pro_required_hint') }}
                <a
                  class="settings-privacy-banner__link"
                  :href="pricingUrl"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {{ t('settings_legal_link_pricing') }}
                </a>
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
              :aria-label="t('settings_sync_now_working')"
            />
          </div>

          <section class="settings-group" :aria-label="t('settings_uninstall_caution_title')">
            <div
              class="settings-group__card"
              :class="{
                'settings-group__card--danger':
                  uninstallSyncCautionKind === 'pending_push' ||
                  uninstallSyncCautionKind === 'local_only_risk'
              }"
            >
              <div class="settings-uninstall-caution">
                <div class="settings-toggle-copy">
                  <span class="settings-toggle-title">{{
                    t('settings_uninstall_caution_title')
                  }}</span>
                  <span class="settings-toggle-hint">{{
                    t('settings_uninstall_caution_body')
                  }}</span>
                </div>
                <p
                  class="settings-section-copy settings-uninstall-caution__status"
                  role="status"
                  :data-caution-kind="uninstallSyncCautionKind"
                >
                  <template v-if="uninstallSyncCautionKind === 'unknown'">
                    {{ t('settings_uninstall_caution_checking') }}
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
                  v-if="uninstallSyncCautionKind === 'pending_push'"
                  class="settings-actions settings-uninstall-caution__actions"
                >
                  <AppButton
                    type="button"
                    :busy="runningIncrementalSync"
                    :busy-label="t('settings_sync_now_working')"
                    :disabled="savingSync || signingOut"
                    :title="t('settings_sync_now')"
                    variant="filled"
                    @click="handleRunIncrementalSync"
                  >
                    {{ t('settings_sync_now') }}
                  </AppButton>
                </div>
                <div
                  v-else-if="uninstallSyncCautionKind === 'local_only_risk'"
                  class="settings-actions settings-uninstall-caution__actions"
                >
                  <AppButton
                    type="button"
                    :busy="exportWorking"
                    :busy-label="t('settings_privacy_working')"
                    :disabled="
                      restoreWorking || dataWorking || thirdPartyImportWorking || signingOut
                    "
                    :title="t('settings_privacy_export')"
                    variant="outlined"
                    @click="handleExportLocalMemory"
                  >
                    {{ t('settings_privacy_export_action') }}
                  </AppButton>
                  <AppButton
                    v-if="!signedIn"
                    type="button"
                    variant="tonal"
                    :busy="signingIn"
                    :busy-label="t('settings_account_signing_in')"
                    @click="handleSignIn"
                  >
                    {{ t('nav_sign_in') }}
                  </AppButton>
                </div>
              </div>
            </div>
          </section>
        </div>
      </template>
    </div>
  </template>

  <template v-else-if="activeSection === 'ai'">
    <div class="settings-block" aria-labelledby="settings-ai-heading">
      <div class="settings-section-head">
        <h2 id="settings-ai-heading" class="settings-section-title">
          {{ t('settings_tab_ai') }}
        </h2>
      </div>

      <template v-if="settingsState === 'loading'">
        <p class="settings-visually-hidden" role="status">{{ t('settings_loading') }}</p>
        <div class="settings-card-stack" aria-hidden="true">
          <section class="settings-group">
            <div class="settings-group__card">
              <div v-for="index in 3" :key="`ai-skel-${index}`" class="settings-field-row">
                <div class="settings-field-row__copy">
                  <AppSkeleton width="42%" height="calc(var(--text-body) * var(--leading-snug))" />
                  <AppSkeleton width="78%" height="calc(var(--text-meta) * var(--leading-snug))" />
                </div>
                <AppSkeleton width="40px" height="24px" radius="999px" />
              </div>
            </div>
          </section>
          <div class="settings-field-row" aria-hidden="true">
            <div class="settings-field-row__copy">
              <AppSkeleton width="58%" height="calc(var(--text-meta) * var(--leading-snug))" />
            </div>
            <AppSkeleton width="18px" height="18px" />
          </div>
        </div>
      </template>
      <template v-else-if="settingsState === 'error'">
        <div class="settings-card-stack">
          <p class="settings-error" role="alert">
            {{ settingsError }}
          </p>
          <AppButton type="button" variant="outlined" @click="loadUserSettings">
            {{ t('action_retry') }}
          </AppButton>
        </div>
      </template>
      <template v-else>
        <div class="settings-card-stack">
          <section class="settings-group" :aria-label="t('settings_tab_ai')">
            <div class="settings-group__card">
              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">{{ t('settings_ai_toggle') }}</p>
                  <p class="settings-field-row__hint">{{ t('settings_ai_toggle_hint') }}</p>
                </div>
                <div class="settings-field-row__value">
                  <AppSwitch
                    :model-value="aiFeaturesEnabled"
                    :busy="savingAiFeatures"
                    :disabled="settingsState !== 'ready'"
                    :aria-label="t('settings_ai_toggle')"
                    @update:model-value="handleAiFeaturesToggle"
                  />
                </div>
              </div>

              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">
                    {{ t('settings_content_extract_toggle') }}
                  </p>
                  <p class="settings-field-row__hint">
                    {{ t('settings_content_extract_toggle_hint') }}
                  </p>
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
                </div>
                <div class="settings-field-row__value">
                  <AppSwitch
                    :model-value="contentExtractEnabled"
                    :busy="savingContentExtract"
                    :disabled="!aiFeaturesEnabled || savingAiFeatures || settingsState !== 'ready'"
                    :aria-label="t('settings_content_extract_toggle')"
                    @update:model-value="handleContentExtractToggle"
                  />
                </div>
              </div>

              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">{{ t('settings_link_sweep_toggle') }}</p>
                  <p class="settings-field-row__hint">
                    {{ t('settings_link_sweep_toggle_hint') }}
                  </p>
                </div>
                <div class="settings-field-row__value">
                  <AppSwitch
                    :model-value="linkStatusSweepEnabled"
                    :busy="savingLinkStatusSweep"
                    :disabled="settingsState !== 'ready'"
                    :aria-label="t('settings_link_sweep_toggle')"
                    @update:model-value="handleLinkStatusSweepToggle"
                  />
                </div>
              </div>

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
          <button
            type="button"
            class="settings-field-row settings-field-row--nav-row"
            :title="t('settings_ai_quota_link')"
            :aria-label="t('settings_ai_quota_link')"
            @click="openSettingsSection('plan_usage')"
          >
            <div class="settings-field-row__copy">
              <p class="settings-field-row__label">{{ t('settings_ai_quota_link') }}</p>
            </div>
            <AppIcon name="chevron_right" size="18px" />
          </button>

          <p v-if="settingsError" class="settings-error" role="alert">{{ settingsError }}</p>
        </div>
      </template>
    </div>
  </template>

  <template v-else-if="activeSection === 'privacy'">
    <div class="settings-block" aria-labelledby="settings-privacy-heading">
      <div class="settings-section-head">
        <h2 id="settings-privacy-heading" class="settings-section-title">
          {{ t('settings_tab_privacy_learning') }}
        </h2>
      </div>

      <template v-if="settingsState === 'loading'">
        <p class="settings-visually-hidden" role="status">{{ t('settings_loading') }}</p>
        <div class="settings-card-stack" aria-hidden="true">
          <section class="settings-group">
            <div class="settings-group__card">
              <div v-for="index in 4" :key="`privacy-skel-${index}`" class="settings-field-row">
                <div class="settings-field-row__copy">
                  <AppSkeleton width="48%" height="calc(var(--text-body) * var(--leading-snug))" />
                  <AppSkeleton width="72%" height="calc(var(--text-meta) * var(--leading-snug))" />
                </div>
                <AppSkeleton width="40px" height="24px" radius="999px" />
              </div>
            </div>
          </section>
        </div>
      </template>
      <template v-else-if="settingsState === 'error'">
        <div class="settings-card-stack">
          <p class="settings-error" role="alert">
            {{ settingsError }}
          </p>
          <AppButton type="button" variant="outlined" @click="loadUserSettings">
            {{ t('action_retry') }}
          </AppButton>
        </div>
      </template>
      <template v-else>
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

          <section class="settings-group" :aria-label="t('settings_data_group_adaptation')">
            <h3 class="settings-group__label">{{ t('settings_data_group_adaptation') }}</h3>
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
                        <AppSkeleton width="62%" height="12px" />
                      </div>
                    </template>
                    <p v-else-if="dualThreadLearningError" class="settings-error" role="alert">
                      {{ dualThreadLearningError }}
                    </p>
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
                      :disabled="
                        !signedIn || dataWorking || signingOut || settingsState !== 'ready'
                      "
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
                  <p v-if="syncLocalCount === 0" class="settings-field-row__hint">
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
                      syncLocalCount === 0 ||
                      dataWorking ||
                      exportWorking ||
                      thirdPartyImportWorking ||
                      restoreWorking ||
                      signingOut
                    "
                    :title="
                      syncLocalCount === 0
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

          <section class="settings-group" :aria-label="t('settings_behavior_group_label')">
            <h3 class="settings-group__label">{{ t('settings_behavior_group_label') }}</h3>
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
                    @update:model-value="handleBehaviorHistoryToggle"
                  />
                </div>
              </div>
              <AppLinearProgress
                v-if="showBehaviorImportProgress"
                class="settings-long-running-progress"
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
      </template>
    </div>
  </template>

  <template v-else-if="activeSection === 'data_management'">
    <div class="settings-block" aria-labelledby="settings-data-management-heading">
      <div class="settings-section-head">
        <h2 id="settings-data-management-heading" class="settings-section-title">
          {{ t('settings_tab_data_management') }}
        </h2>
      </div>

      <template v-if="settingsState === 'loading'">
        <p class="settings-visually-hidden" role="status">{{ t('settings_loading') }}</p>
        <div class="settings-card-stack" aria-hidden="true">
          <section class="settings-group">
            <h3 class="settings-group__label">{{ t('settings_data_group_backup') }}</h3>
            <div class="settings-group__card">
              <div v-for="index in 2" :key="`data-mgmt-skel-${index}`" class="settings-field-row">
                <div class="settings-field-row__copy">
                  <AppSkeleton width="42%" height="calc(var(--text-body) * var(--leading-snug))" />
                  <AppSkeleton width="64%" height="calc(var(--text-meta) * var(--leading-snug))" />
                </div>
                <AppSkeleton width="96px" height="32px" radius="var(--radius-sm)" />
              </div>
            </div>
          </section>
        </div>
      </template>
      <template v-else-if="settingsState === 'error'">
        <div class="settings-card-stack">
          <p class="settings-error" role="alert">
            {{ settingsError }}
          </p>
          <AppButton type="button" variant="outlined" @click="loadUserSettings">
            {{ t('action_retry') }}
          </AppButton>
        </div>
      </template>
      <template v-else>
        <div class="settings-card-stack">
          <section class="settings-group" :aria-label="t('settings_data_group_backup')">
            <h3 class="settings-group__label">{{ t('settings_data_group_backup') }}</h3>
            <div class="settings-group__card">
              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">{{ t('settings_privacy_export') }}</p>
                </div>
                <div class="settings-field-row__value">
                  <AppButton
                    type="button"
                    :busy="exportWorking"
                    :busy-label="t('settings_privacy_working')"
                    :disabled="
                      restoreWorking || dataWorking || thirdPartyImportWorking || signingOut
                    "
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
                    accept=".json,application/json"
                    tabindex="-1"
                    aria-hidden="true"
                    :aria-label="t('settings_privacy_restore')"
                    @change="handleRestoreBackupFileSelected"
                  />
                  <AppButton
                    type="button"
                    :busy="restoreWorking"
                    :busy-label="t('settings_privacy_working')"
                    :disabled="
                      exportWorking || dataWorking || thirdPartyImportWorking || signingOut
                    "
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

          <section class="settings-group" :aria-label="t('settings_data_group_remove')">
            <h3 class="settings-group__label">{{ t('settings_data_group_remove') }}</h3>
            <div class="settings-group__card settings-group__card--danger">
              <div class="settings-field-row settings-field-row--danger">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">{{ t('settings_data_clear_local') }}</p>
                  <p v-if="syncLocalCount === 0" class="settings-field-row__hint">
                    {{ t('settings_data_clear_disabled_vault_empty') }}
                  </p>
                </div>
                <div class="settings-field-row__value">
                  <AppButton
                    type="button"
                    data-testid="settings-clear-local-memory"
                    :busy="dataWorking"
                    :busy-label="t('settings_privacy_working')"
                    :disabled="
                      syncLocalCount === 0 ||
                      dataWorking ||
                      exportWorking ||
                      thirdPartyImportWorking ||
                      restoreWorking ||
                      signingOut
                    "
                    :title="
                      syncLocalCount === 0
                        ? t('settings_data_clear_disabled_vault_empty')
                        : t('settings_data_clear_local')
                    "
                    variant="outlined"
                    tone="danger"
                    @click="handleClearLocalMemory"
                  >
                    {{ t('settings_data_clear_local_action') }}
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
      </template>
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
        <section class="settings-group" :aria-label="t('settings_tab_help')">
          <h3 class="settings-group__label">{{ t('settings_tab_help') }}</h3>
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

        <section class="settings-group" :aria-label="t('settings_tab_legal')">
          <h3 class="settings-group__label">{{ t('settings_tab_legal') }}</h3>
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

      <template v-if="settingsState === 'loading'">
        <p class="settings-visually-hidden" role="status">{{ t('settings_loading') }}</p>
        <div class="settings-card-stack" aria-hidden="true">
          <section class="settings-group">
            <div class="settings-group__card">
              <div class="settings-field-row settings-field-row--color-mode">
                <div class="settings-field-row__copy">
                  <AppSkeleton width="36%" height="calc(var(--text-body) * var(--leading-snug))" />
                  <AppSkeleton width="64%" height="calc(var(--text-meta) * var(--leading-snug))" />
                </div>
                <AppSkeleton width="200px" height="72px" radius="8px" />
              </div>
              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <AppSkeleton width="28%" height="calc(var(--text-body) * var(--leading-snug))" />
                  <AppSkeleton width="58%" height="calc(var(--text-meta) * var(--leading-snug))" />
                </div>
                <AppSkeleton width="140px" height="36px" radius="8px" />
              </div>
            </div>
          </section>
        </div>
      </template>
      <template v-else-if="settingsState === 'error'">
        <div class="settings-card-stack">
          <p class="settings-error" role="alert">
            {{ settingsError }}
          </p>
          <AppButton type="button" variant="outlined" @click="loadUserSettings">
            {{ t('action_retry') }}
          </AppButton>
        </div>
      </template>
      <template v-else>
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
                  <p class="settings-field-row__label">{{ t('settings_accent_label') }}</p>
                  <p class="settings-field-row__hint">{{ t('settings_accent_hint') }}</p>
                </div>
                <SettingsAccentPicker
                  :model-value="accentPreference"
                  :disabled="savingAccent || settingsState !== 'ready'"
                  :group-label="t('settings_accent_legend')"
                  :labels="{
                    sage: t('settings_accent_sage'),
                    blue: t('settings_accent_blue'),
                    amber: t('settings_accent_amber'),
                    rose: t('settings_accent_rose'),
                    violet: t('settings_accent_violet'),
                    graphite: t('settings_accent_graphite')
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
      </template>
    </div>
  </template>

  <template v-else-if="activeSection === 'reminders'">
    <div class="settings-block" aria-labelledby="settings-reminders-heading">
      <div class="settings-section-head">
        <h2 id="settings-reminders-heading" class="settings-section-title">
          {{ t('settings_tab_reminders') }}
        </h2>
        <p class="settings-section-copy">{{ t('settings_reminders_intro') }}</p>
      </div>

      <template v-if="settingsState === 'loading'">
        <p class="settings-visually-hidden" role="status">{{ t('settings_loading') }}</p>
        <div class="settings-card-stack" aria-hidden="true">
          <section class="settings-group">
            <div class="settings-group__card">
              <div v-for="index in 3" :key="`reminders-skel-${index}`" class="settings-field-row">
                <div class="settings-field-row__copy">
                  <AppSkeleton width="40%" height="calc(var(--text-body) * var(--leading-snug))" />
                  <AppSkeleton width="72%" height="calc(var(--text-meta) * var(--leading-snug))" />
                </div>
                <AppSkeleton width="44px" height="24px" radius="999px" />
              </div>
            </div>
          </section>
        </div>
      </template>
      <template v-else-if="settingsState === 'error'">
        <div class="settings-card-stack">
          <p class="settings-error" role="alert">
            {{ settingsError }}
          </p>
          <AppButton type="button" variant="outlined" @click="loadUserSettings">
            {{ t('action_retry') }}
          </AppButton>
        </div>
      </template>
      <template v-else>
        <div class="settings-card-stack">
          <section class="settings-group" :aria-label="t('settings_reminders_group_capture_echo')">
            <h3 class="settings-group__label">{{ t('settings_reminders_group_capture_echo') }}</h3>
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
                    @update:model-value="handleCaptureEchoToggle"
                  />
                </div>
              </div>
            </div>
          </section>

          <section
            class="settings-group"
            :aria-label="t('settings_reminders_group_voice_notification')"
          >
            <h3 class="settings-group__label">
              {{ t('settings_reminders_group_voice_notification') }}
            </h3>
            <div class="settings-group__card">
              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">
                    {{ t('settings_toggle_voice_result_notification') }}
                  </p>
                  <p class="settings-field-row__hint">
                    {{ t('settings_toggle_voice_result_notification_hint') }}
                  </p>
                </div>
                <div class="settings-field-row__value">
                  <AppSwitch
                    :aria-label="t('settings_toggle_voice_result_notification')"
                    :model-value="voiceResultNotificationEnabled"
                    :busy="savingVoiceResultNotification"
                    :disabled="!voiceRecallOpenEnabled"
                    @update:model-value="handleVoiceResultNotificationToggle"
                  />
                </div>
              </div>
            </div>
          </section>

          <section class="settings-group" :aria-label="t('settings_reminders_group_always_on')">
            <h3 class="settings-group__label">{{ t('settings_reminders_group_always_on') }}</h3>
            <div class="settings-group__card">
              <div class="settings-field-row">
                <div class="settings-field-row__copy">
                  <p class="settings-field-row__label">
                    {{ t('settings_reminders_always_on_label') }}
                  </p>
                  <p class="settings-field-row__hint">
                    {{ t('settings_reminders_always_on_hint') }}
                  </p>
                </div>
              </div>
            </div>
          </section>

          <p v-if="settingsError" class="settings-error" role="alert">{{ settingsError }}</p>
        </div>
      </template>
    </div>
  </template>

  <template v-else-if="activeSection === 'language'">
    <div class="settings-block" aria-labelledby="settings-language-heading">
      <div class="settings-section-head">
        <h2 id="settings-language-heading" class="settings-section-title">
          {{ t('settings_tab_language') }}
        </h2>
      </div>

      <template v-if="settingsState === 'loading'">
        <p class="settings-visually-hidden" role="status">{{ t('settings_loading') }}</p>
        <div class="settings-card-stack" aria-hidden="true">
          <section class="settings-group">
            <div class="settings-group__card">
              <div v-for="index in 3" :key="`language-skel-${index}`" class="settings-field-row">
                <div class="settings-field-row__copy">
                  <AppSkeleton width="36%" height="calc(var(--text-body) * var(--leading-snug))" />
                  <AppSkeleton
                    v-if="index === 1"
                    width="64%"
                    height="calc(var(--text-meta) * var(--leading-snug))"
                  />
                </div>
                <AppSkeleton width="18px" height="18px" radius="999px" />
              </div>
            </div>
          </section>
        </div>
      </template>
      <template v-else-if="settingsState === 'error'">
        <div class="settings-card-stack">
          <p class="settings-error" role="alert">
            {{ settingsError }}
          </p>
          <AppButton type="button" variant="outlined" @click="loadUserSettings">
            {{ t('action_retry') }}
          </AppButton>
        </div>
      </template>
      <template v-else>
        <div class="settings-card-stack">
          <fieldset
            class="settings-language-fieldset"
            :disabled="savingUiLocale || settingsState !== 'ready'"
          >
            <legend class="settings-language-legend">{{ t('settings_language_legend') }}</legend>

            <div class="settings-group__card">
              <label class="settings-language-option settings-field-row">
                <span class="settings-field-row__copy">
                  <span class="settings-field-row__label">{{ t('settings_language_system') }}</span>
                  <span class="settings-field-row__hint">{{
                    t('settings_language_system_hint')
                  }}</span>
                </span>
                <input
                  type="radio"
                  name="yiveno-ui-locale"
                  value="system"
                  :checked="uiLocalePreference === 'system'"
                  @change="handleUiLocalePreferenceChange('system')"
                />
              </label>

              <label class="settings-language-option settings-field-row">
                <span class="settings-field-row__copy">
                  <span class="settings-field-row__label">{{ t('settings_language_en') }}</span>
                </span>
                <input
                  type="radio"
                  name="yiveno-ui-locale"
                  value="en"
                  :checked="uiLocalePreference === 'en'"
                  @change="handleUiLocalePreferenceChange('en')"
                />
              </label>

              <label class="settings-language-option settings-field-row">
                <span class="settings-field-row__copy">
                  <span class="settings-field-row__label">{{ t('settings_language_zh_CN') }}</span>
                </span>
                <input
                  type="radio"
                  name="yiveno-ui-locale"
                  value="zh_CN"
                  :checked="uiLocalePreference === 'zh_CN'"
                  @change="handleUiLocalePreferenceChange('zh_CN')"
                />
              </label>
            </div>
          </fieldset>

          <p v-if="savingUiLocale" class="settings-visually-hidden" role="status">
            {{ t('settings_language_saving') }}
          </p>
          <p v-if="settingsError" class="settings-error" role="alert">{{ settingsError }}</p>
        </div>
      </template>
    </div>
  </template>
</template>
