<script setup lang="ts">
import { DREAMING_PREFER_READ_ENABLED } from '@/core/dreaming/dreaming-constants'
import AppButton from '@/ui/AppButton.vue'
import AppConfirmModal from '@/ui/AppConfirmModal.vue'
import AppScrollJump from '@/ui/AppScrollJump.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'
import { getEffectiveUiLocale, t } from '@/infrastructure/i18n/t'
import AppPageHeader from '@/ui/AppPageHeader.vue'
import {
  handlePageHeaderOpenProbeConsole,
  handlePageHeaderSignIn
} from '@/pages/shared/page-header-auth-actions'
import AppToastHost from '@/ui/AppToastHost.vue'
import LoginMigrationDialog from '@/pages/shared/LoginMigrationDialog.vue'
import RecallConversation from '@/pages/sidepanel/components/RecallConversation.vue'
import ColdStartGate from '@/pages/sidepanel/components/ColdStartGate.vue'
import SidePanelBannerStack from '@/pages/sidepanel/components/SidePanelBannerStack.vue'
import SidePanelEmptyState from '@/pages/sidepanel/components/SidePanelEmptyState.vue'
import SidePanelFloatDock from '@/pages/sidepanel/components/SidePanelFloatDock.vue'
import PortraitPanel from '@/pages/sidepanel/components/PortraitPanel.vue'
import { createAssistantTurn } from '@/pages/sidepanel/build-assistant-turn'
import { useSidePanelPage } from '@/pages/sidepanel/use-sidepanel-page'

defineOptions({ name: 'SidePanelPage' })

const {
  dismissDeleteAfterExport,
  loginMigrationAction,
  loginMigrationBookmarkCount,
  loginMigrationDeleteAfterExportOpen,
  loginMigrationError,
  loginMigrationExcerptCount,
  loginMigrationLoading,
  loginMigrationOpen,
  loginMigrationRecommendedAction,
  runLoginMigrationDelete,
  runLoginMigrationExport,
  runLoginMigrationImport,
  voiceDictationAutoSubmit,
  clearVoiceRecallAutoFlags,
  recallPendingSteps,
  recallPendingLabel,
  showToastError,
  vaultState,
  showColdStartGate,
  coldStartGateState,
  coldStartGateStalled,
  coldStartStatusReadFailed,
  skipColdStartGateForSession,
  retryColdStartStatusRefresh,
  coldStartEnrichmentProgressRatio,
  coldStartPostReleaseBannerLabel,
  showColdStartEnrichmentProgressBar,
  coldStartImportStepState,
  firstSaveGuidanceMode,
  showEmptyImportCta,
  showEmptyBookmarkSettingsCta,
  idleGreeting,
  handleOpenGettingStarted,
  handleOpenBookmarkIngestSettings,
  handleOpenHelpSettings,
  handleOpenBehaviorImportSettings,
  handleOpenAiSettings,
  handleOpenAccountSettings,
  probeMemoryVault,
  dismissColdStartPostReleaseBanner,
  retryCloudPull,
  cloudPullRetryBusy,
  showOutcomeExitStrip,
  handleOutcomeExitFound,
  handleOutcomeExitNone,
  handleOutcomeExitSkip,
  stickToBottom,
  recallShellScrollListener,
  markScrollJumpedToTop,
  markScrollJumpedToBottom,
  expandedDuplicateGroupId,
  handleShowMoreMatches,
  toggleDuplicateGroup,
  handleCardOpen,
  handleEvidenceVisible,
  handleDismissCandidates,
  deleteConfirmOpen,
  deleteConfirmLoading,
  deleteConfirmError,
  deleteConfirmTitle,
  deleteConfirmBody,
  deleteConfirmLabel,
  handleCardRequestDelete,
  closeCardDeleteConfirm,
  confirmCardDelete,
  clue,
  setClueInputRef,
  isRecallRefreshing,
  turnstileCaptchaFailureReason,
  signOutRemapNotice,
  signOutRemapExportBusy,
  portraitPanelRef,
  portraitBusyFactIds,
  dailyReviewBusy,
  showOfflineBanner,
  idleEmptyDisplay,
  cloudPreparationStatus,
  cloudPrepFailedCopyKey,
  showCloudFailureInEmpty,
  bannerOverflowCount,
  renderedBannerIds,
  showBannerMoreRow,
  expandBannerStack,
  showThreadPivotStrip,
  pendingPivotClue,
  pageContextDomain,
  pageContextExpanded,
  pageContextMode,
  recallSourceScope,
  conversationTurns,
  selectedExitFoundId,
  outcomeExitDisplayCandidates,
  outcomeExitPromptText,
  showOutcomeExitPickList,
  outcomeExitTabbableIndex,
  handleOutcomeExitPicksKeyDown,
  recallBodyRef,
  hasActiveFindSession,
  isComposerProminent,
  threadFindTitle,
  threadFindTitleDisplay,
  showHeaderFindTitle,
  threadTitleAria,
  composerPlaceholder,
  nextTurnId,
  startNewFindSession,
  handlePageContextExpanded,
  handleRequestSignInFromRecall,
  dismissSignOutRemapNotice,
  exportAfterSignOutRemap,
  handleRetryTurn,
  handleNavigateError,
  openDailyReview,
  handleOpenVaultFromMiss,
  vaultSessionSaveCount,
  clearVaultSessionSaveCount,
  handleClearTypeRetry,
  handleSendTurn,
  handleThreadPivotContinue,
  handleThreadPivotNew,
  handleThreadPivotEdit,
  handleThreadPivotDismiss,
  handleUseSuggestion,
  handleCorrectUnderstanding,
  handleExcludeUnderstandingTerm,
  handleRestoreExcludedTerm
} = useSidePanelPage()
</script>

<template>
  <!--
    顶栏实测：壳 padding-top=space-sm；AppPageHeader=AppIconButton 40px。
    Teleport fixed 相对视口 → 抬到顶栏下方再加 space-md 间距。
  -->
  <AppToastHost top-offset="calc(var(--space-sm) + 40px + var(--space-md))" />
  <LoginMigrationDialog
    :open="loginMigrationOpen"
    :loading="loginMigrationLoading"
    :action="loginMigrationAction"
    :error="loginMigrationError"
    :excerpt-count="loginMigrationExcerptCount"
    :bookmark-count="loginMigrationBookmarkCount"
    :recommended-action="loginMigrationRecommendedAction"
    :delete-after-export-open="loginMigrationDeleteAfterExportOpen"
    @import="runLoginMigrationImport"
    @export="runLoginMigrationExport"
    @delete="runLoginMigrationDelete"
    @dismiss-delete-after-export="dismissDeleteAfterExport"
    @confirm-delete-after-export="runLoginMigrationDelete"
  />
  <main class="recall-shell">
    <ColdStartGate
      v-if="showColdStartGate && coldStartGateState"
      :state="coldStartGateState"
      :import-step-state="coldStartImportStepState"
      :stalled="coldStartGateStalled"
      :read-failed="coldStartStatusReadFailed"
      :cloud-status="cloudPreparationStatus"
      :cloud-failure-reason="turnstileCaptchaFailureReason"
      @skip="skipColdStartGateForSession"
      @retry="retryColdStartStatusRefresh"
    />

    <header class="recall-header">
      <AppPageHeader
        class="recall-header-top"
        :show-brand="false"
        title-heading
        show-identity-chip
        show-new-find
        :new-find-enabled="hasActiveFindSession && !isRecallRefreshing"
        :session-title="showHeaderFindTitle ? threadFindTitleDisplay : null"
        :session-title-label="null"
        :session-title-aria="showHeaderFindTitle ? threadTitleAria : null"
        :vault-session-save-count="vaultSessionSaveCount"
        @navigate-error="handleNavigateError"
        @sign-in="() => handlePageHeaderSignIn(handleNavigateError)"
        @open-probe-console="() => handlePageHeaderOpenProbeConsole(handleNavigateError)"
        @new-find="startNewFindSession"
        @vault-entry-click="clearVaultSessionSaveCount"
      />
      <!-- DEF-16：合法容器（禁 p 包 div）；入口行定高，Portrait 异步挂载不推挤 -->
      <div class="recall-review-entry">
        <AppButton
          v-if="DREAMING_PREFER_READ_ENABLED"
          type="button"
          variant="text"
          :busy="dailyReviewBusy"
          :busy-label="t('review_nav_busy')"
          :title="t('review_nav_open')"
          :aria-label="t('review_nav_open')"
          @click="openDailyReview"
        >
          <AppIcon name="note" size="18px" />
          <span>{{ t('review_nav_open') }}</span>
        </AppButton>
        <PortraitPanel
          ref="portraitPanelRef"
          v-model:conversation-turns="conversationTurns"
          v-model:stick-to-bottom="stickToBottom"
          v-model:busy-fact-ids="portraitBusyFactIds"
          :t="t"
          :get-locale="getEffectiveUiLocale"
          :next-turn-id="nextTurnId"
          :create-assistant-turn="createAssistantTurn"
          :show-toast-error="showToastError"
        />
      </div>

      <SidePanelBannerStack
        :rendered-banner-ids="renderedBannerIds"
        :sign-out-remap-notice="signOutRemapNotice"
        :sign-out-remap-export-busy="signOutRemapExportBusy"
        :cold-start-post-release-banner-label="coldStartPostReleaseBannerLabel"
        :show-cold-start-enrichment-progress-bar="showColdStartEnrichmentProgressBar"
        :cold-start-enrichment-progress-ratio="coldStartEnrichmentProgressRatio"
        :show-banner-more-row="showBannerMoreRow"
        :banner-overflow-count="bannerOverflowCount"
        @dismiss-sign-out-remap="dismissSignOutRemapNotice"
        @export-after-sign-out-remap="exportAfterSignOutRemap"
        @dismiss-post-release="dismissColdStartPostReleaseBanner"
        @expand-banner-stack="expandBannerStack"
      />
    </header>

    <div class="recall-scroll-region">
      <div
        ref="recallBodyRef"
        class="recall-body"
        :class="{ 'recall-body--empty': conversationTurns.length === 0 }"
        @scroll="recallShellScrollListener"
      >
        <SidePanelEmptyState
          v-if="conversationTurns.length === 0"
          :vault-state="vaultState"
          :first-save-guidance-mode="firstSaveGuidanceMode"
          :idle-greeting="idleGreeting"
          :idle-empty-display="idleEmptyDisplay"
          :show-cloud-failure-in-empty="showCloudFailureInEmpty"
          :cloud-prep-failed-copy-key="cloudPrepFailedCopyKey"
          :show-empty-import-cta="showEmptyImportCta"
          :show-empty-bookmark-settings-cta="showEmptyBookmarkSettingsCta"
          :cloud-pull-retry-busy="cloudPullRetryBusy"
          @probe-memory-vault="probeMemoryVault"
          @retry-cloud-pull="retryCloudPull"
          @open-getting-started="handleOpenGettingStarted"
          @open-bookmark-ingest-settings="handleOpenBookmarkIngestSettings"
          @open-ai-settings="handleOpenAiSettings"
          @open-account-settings="handleOpenAccountSettings"
          @open-help-settings="handleOpenHelpSettings"
        />

        <RecallConversation
          v-else
          :turns="conversationTurns"
          :expandedDuplicateGroupId="expandedDuplicateGroupId"
          :expandLabel="t('popup_duplicate_expand')"
          :collapseLabel="t('popup_duplicate_collapse')"
          :noteFieldLabel="t('detail_note_label')"
          :pending="isRecallRefreshing"
          :pendingLabel="recallPendingLabel"
          :pendingSteps="recallPendingSteps"
          :portrait-busy-fact-ids="portraitBusyFactIds"
          @open="handleCardOpen"
          @evidence-visible="handleEvidenceVisible"
          @toggle-expand="toggleDuplicateGroup"
          @request-delete="handleCardRequestDelete"
          @dismiss="handleDismissCandidates"
          @show-more="handleShowMoreMatches"
          @use-suggestion="handleUseSuggestion"
          @correct-understanding="handleCorrectUnderstanding"
          @exclude-understanding-term="handleExcludeUnderstandingTerm"
          @restore-excluded-term="handleRestoreExcludedTerm"
          @portrait-approve="id => void portraitPanelRef?.handlePortraitApprove(id)"
          @portrait-decline="id => void portraitPanelRef?.handlePortraitDecline(id)"
          @portrait-approve-cluster="
            ids => void portraitPanelRef?.handlePortraitApproveCluster(ids)
          "
          @portrait-decline-cluster="
            ids => void portraitPanelRef?.handlePortraitDeclineCluster(ids)
          "
          @portrait-decline-hidden-all="
            ids => void portraitPanelRef?.handlePortraitDeclineCluster(ids)
          "
          @open-bookmark-ingest-settings="handleOpenBookmarkIngestSettings"
          @open-behavior-import-settings="handleOpenBehaviorImportSettings"
          @open-ai-settings="handleOpenAiSettings"
          @open-account-settings="handleOpenAccountSettings"
          @open-vault="
            () => {
              clearVaultSessionSaveCount()
              void handleOpenVaultFromMiss()
            }
          "
          @start-new-find="startNewFindSession"
          @clear-type-retry="handleClearTypeRetry"
          @request-sign-in="handleRequestSignInFromRecall"
          @retry-turn="handleRetryTurn"
        />
        <!-- 须在 .recall-body 内：scroll-state / 命名 timeline 只命中子孙；fixed 仍贴视口 -->
        <AppScrollJump
          :target="recallBodyRef"
          inset-bottom="calc(var(--recall-dock-clearance) - var(--space-2xs))"
          inset-right="var(--space-md)"
          @jump-top="markScrollJumpedToTop"
          @jump-bottom="markScrollJumpedToBottom"
        />
      </div>

      <SidePanelFloatDock
        v-model:clue="clue"
        v-model:selected-exit-found-id="selectedExitFoundId"
        v-model:page-context-mode="pageContextMode"
        v-model:recall-source-scope="recallSourceScope"
        :set-composer-ref="setClueInputRef"
        :show-outcome-exit-strip="showOutcomeExitStrip"
        :outcome-exit-prompt-text="outcomeExitPromptText"
        :show-outcome-exit-pick-list="showOutcomeExitPickList"
        :outcome-exit-display-candidates="outcomeExitDisplayCandidates"
        :outcome-exit-tabbable-index="outcomeExitTabbableIndex"
        :show-thread-pivot-strip="showThreadPivotStrip"
        :thread-find-title="threadFindTitle"
        :thread-find-title-display="threadFindTitleDisplay"
        :pending-pivot-clue="pendingPivotClue"
        :show-offline-banner="showOfflineBanner"
        :composer-placeholder="composerPlaceholder"
        :is-composer-prominent="isComposerProminent"
        :voice-dictation-auto-submit="voiceDictationAutoSubmit"
        :page-context-domain="pageContextDomain"
        :page-context-expanded="pageContextExpanded"
        :on-outcome-exit-picks-key-down="handleOutcomeExitPicksKeyDown"
        :on-page-context-expanded="handlePageContextExpanded"
        @outcome-exit-skip="handleOutcomeExitSkip"
        @outcome-exit-none="handleOutcomeExitNone"
        @outcome-exit-found="handleOutcomeExitFound"
        @thread-pivot-continue="handleThreadPivotContinue"
        @thread-pivot-new="handleThreadPivotNew"
        @thread-pivot-edit="handleThreadPivotEdit"
        @thread-pivot-dismiss="handleThreadPivotDismiss"
        @send-turn="handleSendTurn"
        @voice-auto-flags-clear="clearVoiceRecallAutoFlags"
      />
    </div>

    <AppConfirmModal
      :open="deleteConfirmOpen"
      :title="deleteConfirmTitle"
      :body="deleteConfirmBody"
      :cancel-label="t('common_cancel')"
      :confirm-label="deleteConfirmLabel"
      confirm-tone="danger"
      confirm-icon="delete"
      :error="deleteConfirmError || undefined"
      :loading="deleteConfirmLoading"
      :confirm-loading-label="t('detail_deleting')"
      @close="closeCardDeleteConfirm"
      @confirm="confirmCardDelete"
    />
  </main>
</template>

<style src="./sidepanel-shell.css" scoped></style>
