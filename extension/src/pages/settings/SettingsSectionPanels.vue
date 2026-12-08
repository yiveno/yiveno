<script setup lang="ts">
import { computed, inject, type ComponentPublicInstance } from 'vue'
import {
  SETTINGS_HASH_BEHAVIOR_IMPORT,
  SETTINGS_HASH_CHROME_BOOKMARK_SYNC
} from '@/core/settings/settings-sections'
import AppAccountIdentityChip from '@/infrastructure/ui/AppAccountIdentityChip.vue'
import AppButton from '@/infrastructure/ui/AppButton.vue'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'
import AppLinearProgress from '@/infrastructure/ui/AppLinearProgress.vue'
import AppSkeleton from '@/infrastructure/ui/AppSkeleton.vue'
import AppSwitch from '@/infrastructure/ui/AppSwitch.vue'
import { resolveQuotaMeterState } from '@/infrastructure/ui/quota-meter-state'
import SettingsActionRow from '@/pages/settings/SettingsActionRow.vue'
import SettingsThirdPartySourceGroup from '@/pages/settings/SettingsThirdPartySourceGroup.vue'
import {
  formatDualThreadLearningTimingMs,
  resolveDualThreadLearningLabel
} from '@/pages/settings/dual-thread-learning-label'
import {
  shouldShowAccountSyncFacts,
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
  accountSectionState,
  websiteAccountMismatch,
  activeSection,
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
  handleSyncToggle,
  handleUiLocalePreferenceChange,
  hostedQuotaError,
  hostedQuotaLoading,
  hostedQuotaText,
  hostedQuotaUsed,
  hostedQuotaLimit,
  hostedQuotaDailyUsed,
  hostedQuotaDailyLimit,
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
  selectionToolbarEnabled,
  voiceRecallOpenEnabled,
  savingVoiceRecallOpen,
  uiLocalePreference,
  settingsError,
  settingsState,
  signedIn,
  signingIn,
  signingOut,
  subscriptionIsPro,
  subscriptionKnown,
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

/** 账号区：是否渲染「云同步需要 Pro」提示。 */
const showAccountSyncProHint = computed(() =>
  shouldShowAccountSyncProHint({
    subscriptionKnown: subscriptionKnown.value,
    signedIn: signedIn.value,
    subscriptionIsPro: subscriptionIsPro.value
  })
)

/** 账号区：是否渲染同步计数与开关状态真值。 */
const showAccountSyncFacts = computed(() =>
  shouldShowAccountSyncFacts({ syncStatusKnown: syncStatusKnown.value })
)
</script>

<template>
  <template v-if="activeSection === 'capture'">
    <div class="settings-block" aria-labelledby="settings-capture-heading">
      <div class="settings-section-head">
        <h2 id="settings-capture-heading" class="settings-section-title">
          {{ t('settings_tab_capture') }}
        </h2>
      </div>

      <template v-if="settingsState === 'loading'">
        <p class="settings-visually-hidden" role="status">{{ t('settings_loading') }}</p>
        <div class="settings-card-stack" aria-hidden="true">
          <section class="settings-group">
            <div class="settings-group__card">
              <div
                v-for="index in 3"
                :key="`capture-skel-${index}`"
                class="settings-skeleton-toggle"
              >
                <div class="settings-skeleton-toggle__copy">
                  <AppSkeleton width="42%" height="14px" />
                  <AppSkeleton width="78%" height="12px" />
                </div>
                <AppSkeleton width="40px" height="24px" radius="999px" />
              </div>
            </div>
          </section>
          <section class="settings-group">
            <AppSkeleton width="28%" height="12px" />
            <div class="settings-group__card">
              <div
                v-for="index in 2"
                :key="`behavior-skel-${index}`"
                class="settings-skeleton-toggle"
              >
                <div class="settings-skeleton-toggle__copy">
                  <AppSkeleton width="48%" height="14px" />
                  <AppSkeleton width="72%" height="12px" />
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
          <section class="settings-group" :aria-label="t('settings_tab_capture')">
            <div class="settings-group__card">
              <div class="settings-toggle">
                <div class="settings-toggle-copy">
                  <span class="settings-toggle-title">{{
                    t('settings_toggle_selection_toolbar')
                  }}</span>
                  <span class="settings-toggle-hint">{{
                    t('settings_toggle_selection_toolbar_hint')
                  }}</span>
                </div>
                <AppSwitch
                  :aria-label="t('settings_toggle_selection_toolbar')"
                  :model-value="selectionToolbarEnabled"
                  :busy="savingSelectionToolbar"
                  @update:model-value="handleSelectionToolbarToggle"
                />
              </div>
              <div :id="SETTINGS_HASH_CHROME_BOOKMARK_SYNC" class="settings-toggle">
                <div class="settings-toggle-copy">
                  <span class="settings-toggle-title">{{
                    t('settings_toggle_chrome_bookmark_sync')
                  }}</span>
                  <span class="settings-toggle-hint">{{
                    t('settings_chrome_bookmark_sync_intro')
                  }}</span>
                  <span v-if="chromeBookmarkSyncEnabled" class="settings-toggle-hint">{{
                    t('settings_chrome_bookmark_sync_off_note')
                  }}</span>
                </div>
                <AppSwitch
                  :aria-label="t('settings_toggle_chrome_bookmark_sync')"
                  :model-value="chromeBookmarkSyncEnabled"
                  :busy="savingChromeBookmarkSync"
                  @update:model-value="handleChromeBookmarkSyncToggle"
                />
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
              <div v-if="showChromeBookmarkImportEntry" class="settings-toggle">
                <div class="settings-toggle-copy">
                  <span class="settings-toggle-title">{{
                    t('settings_chrome_bookmark_import_title')
                  }}</span>
                  <span class="settings-toggle-hint">{{
                    t('settings_chrome_bookmark_import_hint')
                  }}</span>
                  <span
                    v-if="reimportChromeBookmarksDone"
                    class="settings-toggle-hint"
                    role="status"
                  >
                    {{ reimportChromeBookmarksDoneText }}
                  </span>
                </div>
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

            <div class="settings-card-stack">
              <section class="settings-group" :aria-label="t('settings_behavior_group_label')">
                <h3 class="settings-group__label">{{ t('settings_behavior_group_label') }}</h3>
                <div :id="SETTINGS_HASH_BEHAVIOR_IMPORT" class="settings-toggle">
                  <div class="settings-toggle-copy">
                    <span class="settings-toggle-title">{{
                      t('settings_behavior_toggle_title')
                    }}</span>
                    <span class="settings-toggle-hint">{{
                      t('settings_behavior_toggle_hint')
                    }}</span>
                    <span
                      v-if="behaviorImportStatusCopy"
                      class="settings-toggle-hint"
                      role="status"
                    >
                      {{ behaviorImportStatusCopy }}
                    </span>
                  </div>
                  <AppSwitch
                    :aria-label="t('settings_behavior_toggle_title')"
                    :model-value="behaviorHistoryEnabled"
                    :busy="savingBehaviorHistory"
                    @update:model-value="handleBehaviorHistoryToggle"
                  />
                </div>
                <AppLinearProgress
                  v-if="showBehaviorImportProgress"
                  class="settings-long-running-progress"
                  :aria-label="
                    behaviorImportStatusCopy || t('settings_behavior_import_progress', ['0'])
                  "
                />
                <div class="settings-toggle">
                  <div class="settings-toggle-copy">
                    <span class="settings-toggle-title">{{
                      t('settings_behavior_clear_title')
                    }}</span>
                    <span class="settings-toggle-hint">{{
                      t('settings_behavior_clear_hint')
                    }}</span>
                    <span v-if="behaviorClearDone" class="settings-toggle-hint" role="status">
                      {{ t('settings_behavior_clear_done') }}
                    </span>
                  </div>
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
              </section>
            </div>
          </section>
        </div>
      </template>
      <p v-if="settingsState === 'ready' && settingsError" class="settings-error" role="alert">
        {{ settingsError }}
      </p>
    </div>
  </template>

  <template v-else-if="activeSection === 'third_party'">
    <div class="settings-block" aria-labelledby="settings-third-party-heading">
      <div class="settings-section-head">
        <h2 id="settings-third-party-heading" class="settings-section-title">
          {{ t('settings_tab_third_party') }}
        </h2>
      </div>

      <div class="settings-card-stack">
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
      </div>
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
                <li
                  v-for="index in 5"
                  :key="`command-skel-${index}`"
                  class="settings-skeleton-command-row"
                >
                  <div class="settings-skeleton-toggle__copy">
                    <AppSkeleton width="52%" height="14px" />
                    <AppSkeleton width="36%" height="12px" />
                  </div>
                  <AppSkeleton width="72px" height="28px" radius="var(--radius-sm)" />
                </li>
              </ul>
              <div class="settings-skeleton-toggle">
                <div class="settings-skeleton-toggle__copy">
                  <AppSkeleton width="44%" height="14px" />
                  <AppSkeleton width="80%" height="12px" />
                  <AppSkeleton width="64%" height="12px" />
                </div>
                <AppSkeleton width="40px" height="24px" radius="999px" />
              </div>
              <div class="settings-skeleton-action-row">
                <AppSkeleton width="46%" height="14px" />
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

              <div class="settings-toggle">
                <div class="settings-toggle-copy">
                  <span class="settings-toggle-title">{{
                    t('settings_voice_recall_open_title')
                  }}</span>
                  <span class="settings-toggle-hint">{{
                    t('settings_voice_recall_open_hint')
                  }}</span>
                  <span class="settings-toggle-hint">{{ t('settings_voice_recall_privacy') }}</span>
                </div>
                <AppSwitch
                  :aria-label="t('settings_voice_recall_open_title')"
                  :model-value="voiceRecallOpenEnabled"
                  :busy="savingVoiceRecallOpen"
                  @update:model-value="handleVoiceRecallOpenToggle"
                />
              </div>

              <SettingsActionRow surface="embedded" :title="t('settings_open_shortcuts')">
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
              </SettingsActionRow>
            </div>
          </section>
        </div>
      </template>
      <p v-if="openShortcutsError" class="settings-error" role="alert">
        {{ openShortcutsError }}
      </p>
    </div>
  </template>

  <template v-else-if="activeSection === 'account_sync'">
    <div class="settings-block" aria-labelledby="settings-sync-heading">
      <div class="settings-section-head">
        <h2 id="settings-sync-heading" class="settings-section-title">
          {{ t('settings_tab_account_sync') }}
        </h2>
        <AppAccountIdentityChip :state="identityState" />
      </div>

      <template v-if="accountSectionState === 'loading'">
        <p class="settings-visually-hidden" role="status">{{ t('settings_loading') }}</p>
        <!--
          首帧按非匿名 Free ready 几何占位（身份未知）：同步卡 = 开关行 + 状态条四段；
          下方退出按钮同高槽。试用块揭示的高度差另计量，不在此伪装文案。
        -->
        <div class="settings-card-stack" aria-hidden="true">
          <section class="settings-group">
            <div class="settings-group__card">
              <div class="settings-skeleton-toggle">
                <div class="settings-skeleton-toggle__copy">
                  <AppSkeleton width="42%" height="calc(var(--text-body) * var(--leading-snug))" />
                </div>
                <!-- 触达高对齐 AppSwitch min-height；track 宽 52 -->
                <AppSkeleton width="52px" height="40px" radius="999px" />
              </div>
              <!-- Free ready 常驻 Pro 提示行；首帧按非匿名 Free 几何占位，无假文案 -->
              <div class="settings-status settings-group__status settings-account-slot--pro-hint">
                <AppSkeleton width="68%" height="calc(var(--text-meta) * var(--leading-snug))" />
              </div>
              <div class="settings-status-strip">
                <div class="settings-account-slot--sync-counts">
                  <AppSkeleton
                    width="70%"
                    height="calc(var(--text-caption) * var(--leading-snug))"
                  />
                </div>
                <div
                  class="settings-status-strip__line settings-status-strip__line--account settings-account-slot--account-line"
                >
                  <AppSkeleton
                    width="55%"
                    height="calc(var(--text-caption) * var(--leading-snug))"
                  />
                </div>
                <div class="settings-quota-meter">
                  <AppSkeleton width="100%" height="4px" />
                  <AppSkeleton
                    width="58%"
                    height="calc(var(--text-caption) * var(--leading-snug))"
                  />
                </div>
                <div class="settings-account-slot--meta-line">
                  <AppSkeleton
                    width="42%"
                    height="calc(var(--text-caption) * var(--leading-snug))"
                  />
                </div>
              </div>
            </div>
          </section>
          <div class="settings-actions">
            <AppSkeleton
              class="settings-account-slot--sign-out"
              width="7.5rem"
              height="40px"
              radius="var(--radius-full)"
            />
          </div>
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

          <div
            v-if="signedIn && isAnonymous"
            class="settings-card-stack"
            aria-labelledby="settings-trial-account-heading"
          >
            <div class="settings-toggle-copy">
              <span id="settings-trial-account-heading" class="settings-toggle-title">{{
                t('settings_trial_account_title')
              }}</span>
              <span class="settings-toggle-hint">{{ t('settings_trial_account_hint') }}</span>
            </div>
            <p class="settings-section-copy" role="status">
              {{ t('settings_account_fact_local_only') }}
            </p>
            <div class="settings-quota-meter" role="status">
              <template v-if="trialQuotaMeter && trialLlmUsed !== null && trialLlmLimit !== null">
                <AppLinearProgress
                  :value="trialQuotaMeter.ratio"
                  :aria-label="t('settings_quota_meter_label')"
                  :aria-value-text="trialQuotaText"
                  :tone="trialQuotaMeter.tone"
                />
                <p class="settings-quota-meter__copy">{{ trialQuotaText }}</p>
                <p
                  v-if="trialQuotaMeter.exhaustedBy === 'trial'"
                  class="settings-quota-meter__copy settings-quota-meter__copy--exhausted"
                >
                  {{ t('settings_quota_exhausted_trial') }}
                </p>
              </template>
              <div v-else class="settings-quota-skeleton" aria-hidden="true">
                <AppSkeleton width="100%" height="4px" />
                <AppSkeleton width="58%" height="12px" />
              </div>
            </div>
            <div class="settings-account-slot--meta-line" role="status">
              <p
                v-if="trialEmbedRemaining !== null && trialEmbedLimit !== null"
                class="settings-section-copy"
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
            <div class="settings-actions">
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

          <section class="settings-group" :aria-label="t('settings_tab_account_sync')">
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

              <div v-if="signedIn" class="settings-status-strip">
                <div class="settings-account-slot--sync-counts">
                  <p v-if="showAccountSyncFacts" class="settings-status-strip__line">
                    {{ t('settings_sync_local_count', [String(syncLocalCount)]) }}
                    ·
                    {{ t('settings_sync_remote_count', [String(syncRemoteCount)]) }}
                    <template v-if="syncEnabled && syncLastPulledAt">
                      ·
                      {{ t('settings_sync_last_pulled', [syncLastPulledAt]) }}
                    </template>
                  </p>
                  <div v-else class="settings-sync-facts" aria-hidden="true">
                    <div class="settings-sync-facts__stat">
                      <AppSkeleton width="70%" height="12px" />
                    </div>
                    <div class="settings-sync-facts__stat">
                      <AppSkeleton width="70%" height="12px" />
                    </div>
                  </div>
                </div>
                <p
                  v-if="accountDisplayName || accountEmail"
                  class="settings-status-strip__line settings-status-strip__line--account"
                >
                  {{ accountDisplayName || accountEmail }}
                  <template v-if="accountDisplayName && accountEmail">
                    · {{ accountEmail }}
                  </template>
                </p>
                <template v-if="!isAnonymous">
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
                      <p class="settings-quota-meter__copy">{{ accountQuotaMonthText }}</p>
                      <p v-if="accountQuotaMeter.showDaily" class="settings-quota-meter__copy">
                        {{
                          t('settings_quota_meter_today', [
                            String(hostedQuotaDailyUsed ?? 0),
                            String(hostedQuotaDailyLimit ?? 0)
                          ])
                        }}
                      </p>
                      <p
                        v-if="accountQuotaMeter.exhaustedBy === 'monthly'"
                        class="settings-quota-meter__copy settings-quota-meter__copy--exhausted"
                      >
                        {{ t('settings_quota_exhausted_month') }}
                      </p>
                      <p
                        v-else-if="accountQuotaMeter.exhaustedBy === 'daily'"
                        class="settings-quota-meter__copy settings-quota-meter__copy--exhausted"
                      >
                        {{ t('settings_quota_exhausted_today') }}
                      </p>
                    </template>
                    <div v-else class="settings-quota-skeleton" aria-hidden="true">
                      <AppSkeleton width="100%" height="4px" />
                      <AppSkeleton width="58%" height="12px" />
                      <AppSkeleton width="36%" height="12px" />
                    </div>
                  </div>
                  <div class="settings-account-slot--meta-line" role="status">
                    <p v-if="showAccountSyncFacts" class="settings-status-strip__line">
                      {{
                        syncEnabled
                          ? t('settings_account_fact_sync_on')
                          : t('settings_account_fact_sync_off')
                      }}
                    </p>
                    <div v-else aria-hidden="true">
                      <AppSkeleton width="42%" height="12px" />
                    </div>
                  </div>
                </template>
                <p
                  v-if="websiteAccountMismatch"
                  class="settings-status-strip__line settings-status-strip__line--mismatch"
                  role="status"
                >
                  {{ t('settings_account_website_mismatch') }}
                </p>
              </div>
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

          <!-- 卸载前提示：行恒在，只换状态文案与分流按钮 -->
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

          <div v-if="signedIn && !isAnonymous" class="settings-actions">
            <AppButton
              type="button"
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
              <div v-for="index in 3" :key="`ai-skel-${index}`" class="settings-skeleton-toggle">
                <div class="settings-skeleton-toggle__copy">
                  <AppSkeleton width="42%" height="14px" />
                  <AppSkeleton width="78%" height="12px" />
                </div>
                <AppSkeleton width="40px" height="24px" radius="999px" />
              </div>
            </div>
          </section>
          <div class="settings-status-strip settings-status-strip--ai-quota">
            <div class="settings-quota-skeleton">
              <AppSkeleton width="58%" height="12px" />
              <AppSkeleton width="36%" height="12px" />
            </div>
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
              <div class="settings-toggle">
                <div class="settings-toggle-copy">
                  <span class="settings-toggle-title">{{ t('settings_ai_toggle') }}</span>
                  <span class="settings-toggle-hint">{{ t('settings_ai_toggle_hint') }}</span>
                </div>
                <AppSwitch
                  :model-value="aiFeaturesEnabled"
                  :busy="savingAiFeatures"
                  :disabled="settingsState !== 'ready'"
                  :aria-label="t('settings_ai_toggle')"
                  @update:model-value="handleAiFeaturesToggle"
                />
              </div>

              <div class="settings-toggle">
                <div class="settings-toggle-copy">
                  <span class="settings-toggle-title">{{
                    t('settings_content_extract_toggle')
                  }}</span>
                  <span class="settings-toggle-hint">{{
                    t('settings_content_extract_toggle_hint')
                  }}</span>
                  <span v-if="!aiFeaturesEnabled" class="settings-toggle-hint" role="status">{{
                    t('settings_content_extract_ai_required_hint')
                  }}</span>
                  <span
                    v-if="contentExtractBeyondScanCapVisible"
                    class="settings-toggle-hint"
                    role="status"
                    >{{ t('settings_content_extract_beyond_scan_cap_status') }}</span
                  >
                </div>
                <AppSwitch
                  :model-value="contentExtractEnabled"
                  :busy="savingContentExtract"
                  :disabled="!aiFeaturesEnabled || savingAiFeatures || settingsState !== 'ready'"
                  :aria-label="t('settings_content_extract_toggle')"
                  @update:model-value="handleContentExtractToggle"
                />
              </div>

              <div class="settings-toggle">
                <div class="settings-toggle-copy">
                  <span class="settings-toggle-title">{{ t('settings_link_sweep_toggle') }}</span>
                  <span class="settings-toggle-hint">{{
                    t('settings_link_sweep_toggle_hint')
                  }}</span>
                </div>
                <AppSwitch
                  :model-value="linkStatusSweepEnabled"
                  :busy="savingLinkStatusSweep"
                  :disabled="settingsState !== 'ready'"
                  :aria-label="t('settings_link_sweep_toggle')"
                  @update:model-value="handleLinkStatusSweepToggle"
                />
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

          <!-- 配额状态条常驻槽：恒占位，加载/空态用骨架，到达后只填充 -->
          <div class="settings-status-strip settings-status-strip--ai-quota">
            <template v-if="hostedQuotaLoading || (!hostedQuotaText && !hostedQuotaError)">
              <p v-if="hostedQuotaLoading" class="settings-visually-hidden" role="status">
                {{ t('settings_ai_quota_loading') }}
              </p>
              <div class="settings-quota-skeleton" aria-hidden="true">
                <AppSkeleton width="58%" height="12px" />
                <AppSkeleton width="36%" height="12px" />
              </div>
            </template>
            <template v-else>
              <p v-if="hostedQuotaText" class="settings-status-strip__line" role="status">
                {{ hostedQuotaText }}
              </p>
              <p
                v-if="hostedQuotaError"
                class="settings-status-strip__line settings-error"
                role="alert"
              >
                {{ hostedQuotaError }}
              </p>
            </template>
          </div>

          <p v-if="settingsError" class="settings-error" role="alert">{{ settingsError }}</p>
        </div>
      </template>
    </div>
  </template>

  <template v-else-if="activeSection === 'privacy'">
    <div class="settings-block" aria-labelledby="settings-privacy-heading">
      <div class="settings-section-head">
        <h2 id="settings-privacy-heading" class="settings-section-title">
          {{ t('settings_tab_privacy') }}
        </h2>
      </div>

      <template v-if="settingsState === 'loading'">
        <p class="settings-visually-hidden" role="status">{{ t('settings_loading') }}</p>
        <div class="settings-card-stack" aria-hidden="true">
          <section class="settings-group">
            <div class="settings-group__card">
              <div
                v-for="index in 4"
                :key="`privacy-skel-${index}`"
                class="settings-skeleton-toggle"
              >
                <div class="settings-skeleton-toggle__copy">
                  <AppSkeleton width="48%" height="14px" />
                  <AppSkeleton width="72%" height="12px" />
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

          <div class="settings-toggle">
            <div class="settings-toggle-copy">
              <span class="settings-toggle-title">{{ t('settings_mcp_toggle') }}</span>
              <span class="settings-toggle-hint">{{ t('settings_mcp_toggle_hint') }}</span>
            </div>
            <AppSwitch
              :model-value="mcpReadOnlyEnabled"
              :busy="savingMcpReadOnly"
              :disabled="settingsState !== 'ready'"
              :aria-label="t('settings_mcp_toggle')"
              @update:model-value="handleMcpReadOnlyToggle"
            />
          </div>

          <p v-if="settingsError" class="settings-error" role="alert">{{ settingsError }}</p>

          <div class="settings-card-stack">
            <section class="settings-group" :aria-label="t('settings_data_group_backup')">
              <h3 class="settings-group__label">{{ t('settings_data_group_backup') }}</h3>
              <div class="settings-group__card">
                <SettingsActionRow surface="embedded" :title="t('settings_privacy_export')">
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
                </SettingsActionRow>
                <SettingsActionRow surface="embedded" :title="t('settings_privacy_restore')">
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
                </SettingsActionRow>
              </div>
            </section>

            <section class="settings-group" :aria-label="t('settings_data_group_adaptation')">
              <h3 class="settings-group__label">{{ t('settings_data_group_adaptation') }}</h3>
              <div class="settings-group__card">
                <div class="settings-toggle">
                  <div class="settings-toggle-copy">
                    <span class="settings-toggle-title">{{
                      t('settings_data_outcome_soft_adjust_toggle')
                    }}</span>
                    <span class="settings-toggle-hint">{{
                      t('settings_data_outcome_soft_adjust_hint')
                    }}</span>
                  </div>
                  <AppSwitch
                    :model-value="recallOutcomePairSoftAdjustEnabled"
                    :busy="savingRecallOutcomeSoftAdjust"
                    :disabled="dataWorking || settingsState !== 'ready'"
                    :aria-label="t('settings_data_outcome_soft_adjust_toggle')"
                    @update:model-value="handleRecallOutcomePairSoftAdjustToggle"
                  />
                </div>

                <!-- 暗线·本地学习（ADR-027） -->
                <div class="settings-dual-thread-block">
                  <div class="settings-toggle">
                    <div class="settings-toggle-copy">
                      <span class="settings-toggle-title">{{
                        t('settings_dual_thread_local_learning_toggle')
                      }}</span>
                    </div>
                    <AppSwitch
                      :model-value="dualThreadLocalLearningEnabled"
                      :busy="savingDualThreadLocalLearning"
                      :disabled="dataWorking || settingsState !== 'ready'"
                      :aria-label="t('settings_dual_thread_local_learning_toggle')"
                      @update:model-value="handleDualThreadLocalLearningToggle"
                    />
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
                        <p class="settings-toggle-hint">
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
                        <p v-if="!dualThreadLearningHasAttributions" class="settings-toggle-hint">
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
                  <div class="settings-toggle">
                    <div class="settings-toggle-copy">
                      <span class="settings-toggle-title">{{
                        t('settings_dual_thread_contribute_toggle')
                      }}</span>
                    </div>
                    <AppSwitch
                      :model-value="dualThreadContributeAggregatesEnabled"
                      :busy="savingDualThreadContribute"
                      :disabled="dualThreadContributeDisabled"
                      :aria-label="t('settings_dual_thread_contribute_toggle')"
                      @update:model-value="handleDualThreadContributeToggle"
                    />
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
                  <p v-if="dualThreadContributeGateText" class="settings-toggle-hint" role="status">
                    {{ dualThreadContributeGateText }}
                  </p>
                  <p v-else class="settings-toggle-hint" role="status">
                    {{ dualThreadLastContributionText }}
                  </p>
                  <SettingsActionRow
                    surface="embedded"
                    :title="t('settings_dual_thread_delete_contributed')"
                  >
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
                  </SettingsActionRow>
                  <p v-if="dualThreadDeleteError" class="settings-error" role="alert">
                    {{ dualThreadDeleteError }}
                  </p>
                </div>

                <SettingsActionRow
                  surface="embedded"
                  :title="t('settings_data_clear_recall_adaptation')"
                  v-bind="
                    syncLocalCount === 0
                      ? { subtitle: t('settings_data_clear_disabled_vault_empty') }
                      : {}
                  "
                >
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
                </SettingsActionRow>
              </div>
            </section>

            <section class="settings-group" :aria-label="t('settings_data_group_remove')">
              <h3 class="settings-group__label">{{ t('settings_data_group_remove') }}</h3>
              <div class="settings-group__card settings-group__card--danger">
                <SettingsActionRow
                  surface="embedded"
                  tone="danger"
                  :title="t('settings_data_clear_local')"
                  v-bind="
                    syncLocalCount === 0
                      ? { subtitle: t('settings_data_clear_disabled_vault_empty') }
                      : {}
                  "
                >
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
                </SettingsActionRow>
                <template v-if="signedIn">
                  <SettingsActionRow
                    surface="embedded"
                    tone="danger"
                    :title="t('settings_privacy_delete_cloud')"
                  >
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
                  </SettingsActionRow>
                  <SettingsActionRow
                    surface="embedded"
                    tone="danger"
                    :title="t('settings_privacy_delete_account')"
                  >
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
                  </SettingsActionRow>
                </template>
              </div>
            </section>
          </div>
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
              class="settings-link-row"
              :href="faqUrl"
              :title="t('settings_help_link_faq')"
              :aria-label="t('settings_help_link_faq')"
              target="_blank"
              rel="noopener noreferrer"
            >
              <span class="settings-link-row__title">{{ t('settings_help_link_faq') }}</span>
              <AppIcon name="arrow_up_right" size="18px" />
            </a>
            <a
              class="settings-link-row"
              :href="supportUrl"
              :title="t('settings_help_link_support')"
              :aria-label="t('settings_help_link_support')"
              target="_blank"
              rel="noopener noreferrer"
            >
              <span class="settings-link-row__title">{{ t('settings_help_link_support') }}</span>
              <AppIcon name="arrow_up_right" size="18px" />
            </a>
          </div>
        </section>

        <section class="settings-group" :aria-label="t('settings_tab_legal')">
          <h3 class="settings-group__label">{{ t('settings_tab_legal') }}</h3>
          <div class="settings-group__card">
            <a
              class="settings-link-row"
              :href="pricingUrl"
              :title="t('settings_legal_link_pricing')"
              :aria-label="t('settings_legal_link_pricing')"
              target="_blank"
              rel="noopener noreferrer"
            >
              <span class="settings-link-row__title">{{ t('settings_legal_link_pricing') }}</span>
              <AppIcon name="arrow_up_right" size="18px" />
            </a>
            <a
              class="settings-link-row"
              :href="privacyPolicyUrl"
              :title="t('settings_legal_link_privacy')"
              :aria-label="t('settings_legal_link_privacy')"
              target="_blank"
              rel="noopener noreferrer"
            >
              <span class="settings-link-row__title">{{ t('settings_legal_link_privacy') }}</span>
              <AppIcon name="arrow_up_right" size="18px" />
            </a>
            <a
              class="settings-link-row"
              :href="termsOfServiceUrl"
              :title="t('settings_legal_link_terms')"
              :aria-label="t('settings_legal_link_terms')"
              target="_blank"
              rel="noopener noreferrer"
            >
              <span class="settings-link-row__title">{{ t('settings_legal_link_terms') }}</span>
              <AppIcon name="arrow_up_right" size="18px" />
            </a>
          </div>
        </section>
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

      <template v-if="settingsState === 'loading'">
        <p class="settings-visually-hidden" role="status">{{ t('settings_loading') }}</p>
        <div class="settings-card-stack" aria-hidden="true">
          <section class="settings-group">
            <div class="settings-group__card">
              <div
                v-for="index in 3"
                :key="`language-skel-${index}`"
                class="settings-skeleton-toggle"
              >
                <div class="settings-skeleton-toggle__copy">
                  <AppSkeleton width="36%" height="14px" />
                  <AppSkeleton v-if="index === 1" width="64%" height="12px" />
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
              <label class="settings-language-option">
                <input
                  type="radio"
                  name="yiveno-ui-locale"
                  value="system"
                  :checked="uiLocalePreference === 'system'"
                  @change="handleUiLocalePreferenceChange('system')"
                />
                <span class="settings-language-option__copy">
                  <span class="settings-language-option__title">{{
                    t('settings_language_system')
                  }}</span>
                  <span class="settings-language-option__hint">{{
                    t('settings_language_system_hint')
                  }}</span>
                </span>
              </label>

              <label class="settings-language-option">
                <input
                  type="radio"
                  name="yiveno-ui-locale"
                  value="en"
                  :checked="uiLocalePreference === 'en'"
                  @change="handleUiLocalePreferenceChange('en')"
                />
                <span class="settings-language-option__copy">
                  <span class="settings-language-option__title">{{
                    t('settings_language_en')
                  }}</span>
                </span>
              </label>

              <label class="settings-language-option">
                <input
                  type="radio"
                  name="yiveno-ui-locale"
                  value="zh_CN"
                  :checked="uiLocalePreference === 'zh_CN'"
                  @change="handleUiLocalePreferenceChange('zh_CN')"
                />
                <span class="settings-language-option__copy">
                  <span class="settings-language-option__title">{{
                    t('settings_language_zh_CN')
                  }}</span>
                </span>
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
