<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  markAccumulatedForDialogState,
  toCloneableAccumulated
} from '@/pages/sidepanel/cloneable-recall-dialog-accumulated'
import AppButton from '@/ui/AppButton.vue'
import AppButtonGroup from '@/ui/AppButtonGroup.vue'
import AppEmptyState from '@/ui/AppEmptyState.vue'
import AppIconButton from '@/ui/AppIconButton.vue'
import AppLinearProgress from '@/ui/AppLinearProgress.vue'
import AppScrollJump from '@/ui/AppScrollJump.vue'
import AppIcon from '@/ui/icons/AppIcon.vue'

import {
  msUntilCaptchaRetry,
  resolveCloudPrepFailedCopyKey,
  resolveCloudPreparationStatus
} from '@/core/identity/turnstile-cloud-prep'
import type { TurnstileCaptchaFailureReason } from '@/core/identity/turnstile-captcha-state'
import { TURNSTILE_CAPTCHA_STATE_STORAGE_KEY } from '@/core/identity/turnstile-captcha-state'
import { isWebsiteAccountMismatch } from '@/core/identity/website-account-mismatch'
import { watchAuthSessionStorage } from '@/infrastructure/auth/watch-auth-session-storage'
import { watchPreferredNameStorage } from '@/infrastructure/data-service/watch-preferred-name-storage'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import { clearClueUrlChipTitleCache } from '@/pages/sidepanel/composer/enrich-clue-url-chips'
import { scheduleSidePanelAuthSessionReprobe } from '@/pages/sidepanel/sidepanel-auth-session-reprobe'
import { watchWebsiteAuthUiStorage } from '@/infrastructure/auth/watch-website-auth-ui-storage'
import { readWebsiteAuthUiState } from '@/infrastructure/auth/website-auth-ui-storage'
import { RECALL_RESULT_PAGE_SIZE } from '@/core/recall/build-recall-result'
import { computeComposerPlaceholder } from '@/core/recall/compute-composer-placeholder'
import {
  extractComposerNarrowExamples,
  extractMissNarrowExamples
} from '@/core/recall/extract-composer-narrow-examples'
import { resolveThreadFindTitle } from '@/core/recall/resolve-thread-anchor-label'
import { formatCluePlainForUserDisplay } from '@/core/recall/clue-plain-url'
import { detectCrisisInput } from '@/core/recall/l0-pre-router/detect-crisis-input'
import {
  collectThreadAnchorTerms,
  shouldOfferThreadPivotConfirm
} from '@/core/recall/should-offer-thread-pivot-confirm'
import { renderRecallFraming } from '@/core/recall/render-recall-framing'
import { resolveDeeperReadingTip } from '@/core/recall/resolve-deeper-reading-tip'
import { resolveRecallDegradedReason } from '@/core/recall/resolve-recall-degraded-reason'
import {
  resolveRecallFailedResponseCopy,
  resolveRecallThrownCopy
} from '@/pages/sidepanel/resolve-recall-failed-copy'
import {
  parseRecallSaneFusionUpdateMessage,
  parseRecallVisibleProgressMessage
} from '@/core/messaging/ui-messages'
import {
  applySaneFusionTurnUpdate,
  resolveSanePendingPlaceholders,
  shouldAcceptSaneFusionUpdate
} from '@/pages/sidepanel/apply-sane-fusion-turn-update'
import { recordSaneFusionDevDecision } from '@/infrastructure/debug/sane-fusion-dev-decision-store'
import { tRecallError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import { buildPortraitSummaryViewModel } from '@/core/portrait/render-portrait-summary'
import { getEffectiveUiLocale } from '@/infrastructure/i18n/t'
import {
  authConnectWebsite,
  authSignIn,
  cancelRecall,
  fetchAuthState,
  getRecallPageContext,
  maybeUploadDualThreadSketch,
  navigateActiveTab,
  probeWebsiteSignedIn,
  recallWithClue,
  recordMemoryOpen,
  ensureTrialTokenBackground
} from '@/infrastructure/messaging/background-client'
import { fetchPreferredNameWithGenerationRetry } from '@/infrastructure/messaging/preferred-name-generation-retry'
import { DEVICE_SESSION_STORAGE_KEY } from '@/core/identity/device-session'
import { isDeviceSessionNewValuePresent } from '@/core/identity/device-session-presence'
import { normalizePreferredName } from '@/core/identity/preferred-name'
import { useEmptyVaultCloudSyncSurface } from '@/pages/shared/use-empty-vault-cloud-sync-surface'
import AppSpinner from '@/ui/AppSpinner.vue'
import {
  clearSignOutRemapNotice,
  readSignOutRemapNotice,
  type SignOutRemapNotice
} from '@/infrastructure/storage/sign-out-remap-notice-storage'
import {
  isWebsiteConnectBannerDismissedFor,
  resolveWebsiteConnectDismissUserKey,
  writeWebsiteConnectBannerDismiss
} from '@/infrastructure/storage/website-connect-banner-dismiss-storage'
import {
  consumeRecallPrefillWithRetry,
  markFirstRecallOpenDone
} from '@/infrastructure/storage/first-recall-onboarding-storage'
import {
  consumeVoiceRecallHandoff,
  VOICE_RECALL_HANDOFF_SESSION_KEY,
  type VoiceRecallHandoffPayload
} from '@/infrastructure/storage/voice-recall-handoff-storage'
import { shouldAutoOpenRecallResult } from '@/core/recall/recall-auto-open'
import type { RecallResult } from '@/core/recall/recall-result'
import { useVoiceRecallPanelAutoFlags } from '@/pages/sidepanel/voice-recall-panel-auto-flags'
import {
  openExtensionReviewPage,
  openExtensionVaultPage
} from '@/infrastructure/browser/extension-pages'
import {
  downloadLocalMemoryBackup,
  localMemoryBackupFilename
} from '@/infrastructure/browser/download-local-memory-envelope'
import { readBrowserOnline, subscribeBrowserOnline } from '@/infrastructure/browser/browser-online'
import { subscribeActiveTabNavigation } from '@/infrastructure/browser/subscribe-active-tab-navigation'
import { subscribeGettingStartedTabOpen } from '@/infrastructure/browser/subscribe-getting-started-tab-open'
import AppPageHeader from '@/ui/AppPageHeader.vue'
import AppToastHost from '@/ui/AppToastHost.vue'
import { useAppToast } from '@/ui/use-app-toast'
import LoginMigrationDialog from '@/pages/shared/LoginMigrationDialog.vue'
import {
  resolveSidepanelBannerStack,
  splitSidepanelBannerStack,
  type SidepanelBannerId
} from '@/pages/sidepanel/sidepanel-banner-stack'
import { useLoginMigrationDialog } from '@/pages/shared/use-login-migration-dialog'
import RecallConversation from '@/pages/sidepanel/components/RecallConversation.vue'
import RecallComposer from '@/pages/sidepanel/components/RecallComposer.vue'
import RecallPageContextControls from '@/pages/sidepanel/components/RecallPageContextControls.vue'
import ColdStartGate from '@/pages/sidepanel/components/ColdStartGate.vue'
import type { PortraitPanelExposed } from '@/pages/sidepanel/portrait-panel-api'
import PortraitPanel from '@/pages/sidepanel/components/PortraitPanel.vue'
import type { PageContextMode } from '@/core/recall/page-context-mode'
import type { RecallSourceScope } from '@/core/recall/recall-source-scope'
import { createAssistantTurn } from '@/pages/sidepanel/build-assistant-turn'
import type { ConversationTurn, AssistantTurn } from '@/pages/sidepanel/recall-conversation-types'
import { useRecallShellScroll } from '@/pages/sidepanel/use-recall-shell-scroll'
import type { RecallDialogState } from '@/core/recall/merge-recall-dialog-turn'
import { shouldOfferRecallOutcomeExitPrompt } from '@/core/recall/recall-outcome-session'
import { commitRecallOutcomeLazy } from '@/pages/sidepanel/recall-outcome-lazy'
import { createRecallTelemetryRecorder } from '@/infrastructure/analytics/recall-telemetry-recorder'
import { bucketSemanticNoteScore } from '@/core/recall/semantic-note-score-bucket'
import { useRecallVisibleProgress } from '@/pages/sidepanel/use-recall-visible-progress'
import { useSidepanelColdStart } from '@/pages/sidepanel/use-sidepanel-cold-start'
import { useRecallOutcomeSession } from '@/pages/sidepanel/use-recall-outcome-session'
import { useRecallResultCards } from '@/pages/sidepanel/use-recall-result-cards'
import { resolveWebsiteConnectFailedMessageKey } from '@/pages/sidepanel/resolve-website-connect-failed-copy'
import {
  formatRankedReplyText,
  resolveExcludedEchoChips,
  resolveUnderstandingEchoChips,
  resolveListReplyText,
  toMatchCard
} from '@/pages/sidepanel/recall-result-card-helpers'
import { restoreExcludedContentTermInParsed } from '@/core/recall/exclude-content-terms'
import { synthesizeEchoContentTermExcludeClue } from '@/core/recall/synthesize-echo-correction-clue'
import {
  resolveOutcomeExitCurrentIndex,
  resolveOutcomeExitPickIndex,
  resolveOutcomeExitTabbableIndex
} from '@/pages/sidepanel/outcome-exit-picks-keyboard'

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
  refreshLoginMigrationGate,
  runLoginMigrationDelete,
  runLoginMigrationExport,
  runLoginMigrationImport
} = useLoginMigrationDialog()

const clue = ref('')
const clueInputRef = ref<InstanceType<typeof RecallComposer> | null>(null)
const {
  voiceDictationAutoSubmit,
  voiceOpenAutoOpenAfterResult,
  clearVoiceRecallAutoFlags,
  armVoiceRecallAutoFlags,
  settleStartDictationAttempt
} = useVoiceRecallPanelAutoFlags()
/** 有旧结果时后台刷新，避免拆掉列表 DOM。 */
const isRecallRefreshing = ref(false)
const errorMessage = ref('')

/** §5.9 TTE 七事件 + §7.0 wait_abandoned 本机录制（与 Outcome 会话同寿）。 */
const recallTelemetry = createRecallTelemetryRecorder()

const {
  recallProgressRequestId,
  recallProgressStartedAt,
  recallPendingSteps,
  recallPendingLabel,
  clearRecallVisibleProgressUi,
  startRecallVisibleProgressUi,
  enqueueRecallVisibleProgressStage,
  finishRecallVisibleProgressUi,
  snapshotWaitProgress,
  recordVisibleProgressWaitAbandoned
} = useRecallVisibleProgress({
  isRecallRefreshing,
  recordWaitAbandoned: input => {
    recallTelemetry.recordWaitAbandoned(input)
  }
})

/**
 * SANE A1 补位独立守卫（与可见进度 requestId 解耦）。
 * finishRecallVisibleProgressUi 会清零进度 id；本守卫保留至补位到达或新一轮查询。
 */
const saneFusionGuardId = ref<string | null>(null)
/** 本轮已记过的终端 SANE 埋点状态，防 A0/A1 重复记同一终态。 */
let lastSaneTelemetryKey: string | null = null

/** 官网已登录 → 是否同步连到本扩展 */
const showWebsiteConnectBanner = ref(false)
/** website_connect 探针是否已 settle；未完成前横幅区保留单槽骨架，避免召回区被推挤 */
const websiteConnectProbeSettled = ref(false)
const websiteConnectBusy = ref(false)
/** Connect 失败/超时短提示（成功则条消失）。 */
const websiteConnectError = ref('')
/** Turnstile 失败 → 次级状态行（仅 failed，不含 pending） */
const turnstileCaptchaRetryNeeded = ref(false)
/** 最近一次失败原因；旧状态无 reason 按 unreachable 呈现 */
const turnstileCaptchaFailureReason = ref<TurnstileCaptchaFailureReason | null>(null)
/** 冷却到期时刻 ISO；用于自愈定时器 */
const turnstileCaptchaRetryAt = ref<string | null>(null)
/** 未登录且尚无匿名会话（懒创建 pending） */
const trialTokenPending = ref(false)
/** 本挂载周期至多补触发一次后台匿名会话 */
const ensureTrialBackgroundOnce = ref(false)
/** 冷却到期补触发定时器；新状态 / 卸载时清理 */
let captchaRetryTimer: ReturnType<typeof setTimeout> | null = null
/** invalid 退登后：全量回迁提示（flush 成败分文案） */
const signOutRemapNotice = ref<SignOutRemapNotice | null>(null)
const signOutRemapExportBusy = ref(false)
/** 画像块挂载点（入口 / 调度 / 批准忽略）。 */
const portraitPanelRef = ref<PortraitPanelExposed | null>(null)
/** 画像批准/忽略进行中的 factId（经 PortraitPanel v-model 同步）。 */
const portraitBusyFactIds = ref<string[]>([])
/** 每日回顾入口 pending（busy 唯一真相）。 */
const dailyReviewBusy = ref(false)
/** 扩展已登录且官网 UI 桥为另一账号 */
const showWebsiteAccountMismatch = ref(false)
/** 壳级断网薄适配（ADR-021）：本机库可读、云端理解不可用（不可 dismiss；恢复在线自动隐） */
const isBrowserOnline = ref(readBrowserOnline())
const showOfflineBanner = computed(() => !isBrowserOnline.value)
/** header 横幅「更多提示」是否已展开（会话级）。 */
const bannerStackExpanded = ref(false)
const { error: showToastError, success: showToastSuccess } = useAppToast()
const lastSentClue = ref('')
/** 本地称呼（preferredName）；空则问候仅时段，禁止用账号名/用户名兜底。 */
const preferredName = ref('')
/**
 * 本机称呼信封 → 首帧定态（拓扑可定；零网络）；
 * 与远端不一致时由 loadPreferredName 明确更正，禁止空串冒充「未设置」。
 */
async function hydratePreferredNameFromLocalSnapshot(): Promise<void> {
  try {
    // 动态 import：纯只读 page-snapshot；禁止 account-context-service（迁移写）；避首帧 Zod
    const { readPageSnapshotEnvelope, resolvePageScopeKeyFromLocal } =
      await import('@/infrastructure/data-service/page-snapshot-reader')
    const scopeKey = await resolvePageScopeKeyFromLocal()
    const preferredRead = await readPageSnapshotEnvelope<{ preferredName: string }>({
      resourceKey: 'account.preferred_name',
      scopeKey
    })
    if (preferredRead.status !== 'unknown') {
      preferredName.value = normalizePreferredName(preferredRead.envelope.data.preferredName)
      return
    }
    const contextRead = await readPageSnapshotEnvelope<{ preferredName: string | null }>({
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
  } catch {
    // 忽略：快照失败不挡主路径；后续 loadPreferredName 更正
  }
}
// 挂载前尽早读本机快照，缩短问候首帧空窗（几何已锁单行，仍减少文案闪烁）
void hydratePreferredNameFromLocalSnapshot()
/** 扩展绑定账号 id（对照官网 UI 桥） */
const extensionAccountId = ref<string | null>(null)
/** 扩展当前是否匿名占位（异账号提示豁免） */
const extensionSignedInFormal = ref(false)

/** handleSendTurn 定义前占位；定义后改写，供预填自动提交。 */
let autoSubmitPrefillClue: (clueText: string) => void = () => {}

const {
  vaultState,
  showColdStartGate,
  coldStartGateState,
  coldStartGateStalled,
  coldStartStatusReadFailed,
  skipColdStartGateForSession,
  retryColdStartStatusRefresh,
  showColdStartPostReleaseBanner,
  coldStartEnrichmentProgressRatio,
  coldStartPostReleaseBannerLabel,
  showColdStartEnrichmentProgressBar,
  bookmarkFuel,
  bookmarkCount,
  coldStartImportStepState,
  signedIn,
  aiFeaturesEnabled,
  unsyncedBookmarkCount,
  firstSaveGuidanceMode,
  idleEmptyCopy,
  showEmptyImportCta,
  showEmptyBookmarkSettingsCta,
  idleGreeting,
  applyRecallPrefillClue,
  handleRecallPrefillStorageChanged,
  handleVaultMembershipStorageChanged,
  loadFirstSaveState,
  refreshGettingStartedTabOpen,
  handleOpenBookmarkIngestSettings,
  handleOpenHelpSettings,
  dismissFirstDataEncouragement,
  handleOpenBehaviorImportSettings,
  handleOpenAiSettings,
  handleOpenAccountSettings,
  probeMemoryVault,
  refreshBookmarkSyncSetting,
  refreshBookmarkImportSkipped,
  startImportPolling,
  stopImportPolling,
  startColdStartPolling,
  stopColdStartPolling,
  clearColdStartPostReleaseBannerExpiry,
  dismissColdStartPostReleaseBanner,
  hydrateColdStartPostReleaseDismissed
} = useSidepanelColdStart({
  clue,
  clueInputRef,
  preferredName,
  onAutoSubmitPrefill: clueText => {
    autoSubmitPrefillClue(clueText)
  }
})

/** 空库时云同步分流优先于书签空库文案 */
const vaultEmptyForCloudSync = computed(() => vaultState.value === 'empty')
const { emptyVaultSyncSurface, retryCloudPull, cloudPullRetryBusy, refreshEmptyVaultCloudSync } =
  useEmptyVaultCloudSyncSurface({
    vaultEmpty: vaultEmptyForCloudSync,
    onSyncSettledWhileVaultEmpty: () => {
      void probeMemoryVault()
    }
  })

/** Idle 空态：拉取中 / 失败 / 已登录未开同步优先 */
const idleEmptyDisplay = computed(() => {
  const surface = emptyVaultSyncSurface.value
  if (surface.kind === 'pulling') {
    const progress = surface.progress
    const body =
      progress.mode === 'counted'
        ? t('empty_vault_cloud_pulling_counts', [
            String(progress.processed),
            String(progress.total)
          ])
        : t('empty_vault_cloud_pulling_body')
    return {
      title: t('empty_vault_cloud_pulling_title'),
      body,
      showProgressBar: progress.mode === 'counted',
      progressRatio: progress.mode === 'counted' ? progress.ratio : null,
      showSpinner: progress.mode !== 'counted',
      showRetry: false,
      suppressBookmarkCta: true
    }
  }
  if (surface.kind === 'failed') {
    return {
      title: t('empty_vault_cloud_failed_title'),
      body: t('empty_vault_cloud_failed_body'),
      showProgressBar: false,
      progressRatio: null,
      showSpinner: false,
      showRetry: true,
      suppressBookmarkCta: true
    }
  }
  if (surface.kind === 'signed_in_sync_off') {
    return {
      title: t('empty_vault_signed_in_sync_off_title'),
      body: t('empty_vault_signed_in_sync_off_body'),
      showProgressBar: false,
      progressRatio: null,
      showSpinner: false,
      showRetry: false,
      suppressBookmarkCta: true
    }
  }
  return {
    title: idleEmptyCopy.value?.title ?? t('popup_welcome_title'),
    body: idleEmptyCopy.value?.body ?? t('popup_welcome_body'),
    bodySegments: idleEmptyCopy.value?.bodySegments,
    showProgressBar: false,
    progressRatio: null,
    showSpinner: false,
    showRetry: false,
    suppressBookmarkCta: false
  }
})

/** 准备阶段云端验证状态行 */
const cloudPreparationStatus = computed(() =>
  resolveCloudPreparationStatus({
    signedIn: signedIn.value,
    trialTokenPending: trialTokenPending.value,
    turnstileCaptchaRetryNeeded: turnstileCaptchaRetryNeeded.value
  })
)
/** 失败态次级文案 key（timeout / unreachable） */
const cloudPrepFailedCopyKey = computed(() =>
  resolveCloudPrepFailedCopyKey(turnstileCaptchaFailureReason.value)
)
/** 门禁未挡 + 库未就绪时在首存空态仅展示 failed 次级文案 */
const showCloudFailureInEmpty = computed(() => {
  if (showColdStartGate.value || vaultState.value === 'ready') {
    return false
  }
  return cloudPreparationStatus.value === 'failed'
})

/** header 横幅：按优先级有序；同屏最多 2 条，其余进展开行。 */
const activeBannerStack = computed(() =>
  resolveSidepanelBannerStack({
    offline: showOfflineBanner.value,
    website_mismatch: showWebsiteAccountMismatch.value,
    sign_out_remap: Boolean(signOutRemapNotice.value),
    website_connect: showWebsiteConnectBanner.value,
    post_release: showColdStartPostReleaseBanner.value
  })
)
const bannerStackSplit = computed(() => splitSidepanelBannerStack(activeBannerStack.value))
const bannerOverflowCount = computed(() => bannerStackSplit.value.overflow.length)
const renderedBannerIds = computed((): SidepanelBannerId[] => {
  if (bannerStackExpanded.value) {
    return activeBannerStack.value
  }
  return bannerStackSplit.value.visible
})
const showBannerMoreRow = computed(
  () => !bannerStackExpanded.value && bannerOverflowCount.value > 0
)
function isBannerRendered(id: SidepanelBannerId): boolean {
  return renderedBannerIds.value.includes(id)
}
function expandBannerStack(): void {
  bannerStackExpanded.value = true
}

/** Side Panel 会话：槽位 accumulated + 本会话否定 id（关闭 Panel 即丢，P0）。 */
const dialogState = ref<RecallDialogState>({
  priorUserUtterances: [],
  accumulated: null,
  dismissedIds: [],
  conditions: []
})
/** 连续真实召回无命中轮次（闲聊/危机不计）；≥2 提示换新查找。 */
const consecutiveRecallMissCount = ref(0)

/** handleCompleteNewFindSession 定义前占位；定义后改写，供出口条回调。 */
let completeNewFindSessionFn: (reason: string) => void | Promise<void> = () => {}

const {
  outcomeSession,
  showOutcomeExitStrip,
  pendingPrefillAfterExit,
  markOutcomeCloseHandled,
  handleOutcomeExitFound,
  handleOutcomeExitNone,
  handleOutcomeExitSkip,
  finalizeOpenDwell,
  flushOutcomeSession,
  collectResultIdsFromRecall,
  resolveMissAssistantCopy,
  resetOutcomeSession
} = useRecallOutcomeSession({
  bookmarkFuel,
  bookmarkCount,
  unsyncedBookmarkCount,
  recallTelemetry,
  onCompleteNewFindSession: reason => completeNewFindSessionFn(reason)
})

/** 软岔路口：发送前确认 Keep refining / Start new。 */
const showThreadPivotStrip = ref(false)
/** 待确认的线索（确认条出示期间暂存）。 */
const pendingPivotClue = ref<string | null>(null)
/** 上次成功提交线索的时间（冷却启发式）。 */
const lastSubmitAtMs = ref<number | null>(null)

/** §7.1 composer 页上下文（会话级；默认收起、三态单选 = none）。 */
const pageContextDomain = ref<string | null>(null)
const pageContextExpanded = ref(false)
const pageContextMode = ref<PageContextMode>('none')
/** 来源范围：默认全部；New find 复位。 */
const recallSourceScope = ref<RecallSourceScope>('all')

const conversationTurns = ref<ConversationTurn[]>([])

/** 出口条多开时当前选中的认领 id（默认最后一次 open）。 */
const selectedExitFoundId = ref<string | null>(null)

/**
 * 出口条候选：opens 按 id 去重保序，标题从会话卡按 id 查（title → subtitle）。
 */
const outcomeExitCandidates = computed(() => {
  const titleById = new Map<string, string>()
  for (const turn of conversationTurns.value) {
    if (turn.role !== 'assistant') {
      continue
    }
    const cards = [turn.primaryCard, turn.relatedGuessCard, ...(turn.candidateCards ?? [])]
    for (const card of cards) {
      if (!card || titleById.has(card.id)) {
        continue
      }
      const title = card.title.trim() || card.subtitle.trim()
      if (title) {
        titleById.set(card.id, title)
      }
    }
  }
  const seen = new Set<string>()
  const out: Array<{ id: string; title: string | null }> = []
  for (const open of outcomeSession.value.opens) {
    if (seen.has(open.id)) {
      continue
    }
    seen.add(open.id)
    out.push({ id: open.id, title: titleById.get(open.id) ?? null })
  }
  return out
})

/** 出口条可展示标题的候选（无 title/subtitle 的不进选择列表）。 */
const outcomeExitDisplayCandidates = computed(() =>
  outcomeExitCandidates.value.filter(
    (candidate): candidate is { id: string; title: string } =>
      typeof candidate.title === 'string' && candidate.title.length > 0
  )
)

const outcomeExitPromptText = computed(() => {
  const all = outcomeExitCandidates.value
  const displayable = outcomeExitDisplayCandidates.value
  if (all.length === 1 && displayable.length === 1 && displayable[0]) {
    return t('popup_outcome_exit_prompt_with_title', displayable[0].title)
  }
  if (all.length >= 2 && displayable.length > 0) {
    return t('popup_outcome_exit_pick_prompt')
  }
  return t('popup_outcome_exit_prompt')
})

const showOutcomeExitPickList = computed(() => {
  const all = outcomeExitCandidates.value
  const displayable = outcomeExitDisplayCandidates.value
  return all.length >= 2 && displayable.length > 0
})

/** 可 Tab 进入的出口选项下标（选中不在展示候选内时回退首项）。 */
const outcomeExitTabbableIndex = computed(() =>
  resolveOutcomeExitTabbableIndex({
    selectedId: selectedExitFoundId.value,
    candidateIds: outcomeExitDisplayCandidates.value.map(candidate => candidate.id)
  })
)

/**
 * 岔路出口 listbox：方向键 / Home / End 移动焦点并同步选中；Tab 不拦截。
 */
function handleOutcomeExitPicksKeyDown(event: KeyboardEvent): void {
  const candidates = outcomeExitDisplayCandidates.value
  if (candidates.length === 0) {
    return
  }

  const listbox = event.currentTarget
  if (!(listbox instanceof HTMLElement)) {
    return
  }

  const currentIndex = resolveOutcomeExitCurrentIndex({
    eventTarget: event.target,
    listbox,
    selectedId: selectedExitFoundId.value,
    candidateIds: candidates.map(candidate => candidate.id)
  })
  const nextIndex = resolveOutcomeExitPickIndex({
    key: event.key,
    currentIndex,
    lastIndex: candidates.length - 1
  })
  if (nextIndex === null) {
    return
  }

  event.preventDefault()
  const next = candidates[nextIndex]
  if (!next) {
    return
  }
  selectedExitFoundId.value = next.id
  const option = listbox.querySelectorAll<HTMLElement>('[role="option"]')[nextIndex]
  option?.focus()
}

let turnSeq = 0

const recallBodyRef = ref<HTMLElement | null>(null)

const {
  stickToBottom,
  recallShellScrollListener,
  markScrollJumpedToTop,
  markScrollJumpedToBottom
} = useRecallShellScroll({
  recallBodyRef,
  conversationTurns,
  isRecallRefreshing
})

/** 有气泡或 dialog 槽位时视为活动线程（可 New find）。 */
const hasActiveFindSession = computed(() => {
  const d = dialogState.value
  return (
    conversationTurns.value.length > 0 ||
    d.priorUserUtterances.length > 0 ||
    d.accumulated !== null ||
    d.dismissedIds.length > 0
  )
})

const isComposerProminent = computed(() => conversationTurns.value.length === 0)

/**
 * 本场找会话标题字面（完整 URL 等）— 供 a11y / 与 prior utterances 对齐的权威字面。
 * 用户可见展示另走 threadFindTitleDisplay（URL 缩短）。
 */
const threadFindTitle = computed(() =>
  resolveThreadFindTitle({
    priorUserUtterances: dialogState.value.priorUserUtterances,
    contentTerms: dialogState.value.accumulated?.contentTerms ?? []
  })
)

/** 用户可见：标题里的 URL → 缩短 host/path；不改会话存储与召回传输。 */
const threadFindTitleDisplay = computed(() => {
  const title = threadFindTitle.value
  return title ? formatCluePlainForUserDisplay(title) : null
})

/**
 * 有会话气泡时顶栏不再叠「这次找 / 标题」——前导四层压两层：气泡 +（理解成∥共几条）。
 * 空壳 / 仅 dialog 槽位时仍可显示标题。
 */
const showHeaderFindTitle = computed(
  () => conversationTurns.value.length === 0 && Boolean(threadFindTitleDisplay.value)
)

const threadTitleAria = computed(() => {
  const title = threadFindTitle.value
  return title ? t('popup_thread_title_aria', title) : null
})

/** §7.0 双通道：按最新助手轮 + grounded 举例选择 placeholder。 */
const composerPlaceholder = computed(() => {
  const turns = conversationTurns.value
  let latestAssistant: AssistantTurn | null = null
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const turn = turns[i]
    if (turn && turn.role === 'assistant') {
      latestAssistant = turn
      break
    }
  }

  const isIdle = latestAssistant === null
  // 断网薄适配空闲：本机模式 placeholder（ADR-021；非换肤、非离线产品）
  if (showOfflineBanner.value && isIdle) {
    return t('sidepanel_offline_composer_placeholder')
  }

  const chipsPresent = Boolean(
    latestAssistant?.suggestions && latestAssistant.suggestions.length > 0
  )
  const pool = latestAssistant?.candidateCards ?? []
  const fromResult = latestAssistant?.composerNarrowExamples
  const narrowExamples =
    !isIdle && !chipsPresent
      ? fromResult && fromResult.length > 0
        ? fromResult
        : pool.length > 0
          ? extractComposerNarrowExamples({
              candidates: pool,
              clueText: lastSentClue.value
            })
          : []
      : []

  const result = computeComposerPlaceholder({
    isIdle,
    rankedTotalCount: latestAssistant?.rankedTotalCount ?? 0,
    chipsPresent,
    ...(latestAssistant?.tone !== undefined ? { assistantTone: latestAssistant.tone } : {}),
    ...(narrowExamples.length > 0 ? { narrowExamples } : {}),
    ...(threadFindTitleDisplay.value ? { threadLabel: threadFindTitleDisplay.value } : {})
  })

  if (result.messageArgs.length === 0) {
    return t(result.messageKey)
  }
  return t(result.messageKey, result.messageArgs)
})

function nextTurnId(): string {
  turnSeq += 1
  return String(turnSeq)
}

const {
  expandedDuplicateGroupId,
  handleShowMoreMatches,
  toggleDuplicateGroup,
  handleCardOpen,
  handleEvidenceVisible,
  handleDismissCandidates
} = useRecallResultCards({
  conversationTurns,
  dialogState,
  outcomeSession,
  clue,
  errorMessage,
  clueInputRef,
  threadFindTitleDisplay,
  recallTelemetry,
  finalizeOpenDwell,
  nextTurnId
})

/** 续找时附带 session status；首轮 / 新会话后首轮不带。 */
function continuingContextStatus(
  priorUtterances: string[],
  accumulated: RecallDialogState['accumulated'],
  dismissedIds: string[]
): { contextStatus?: string } {
  const continuing = priorUtterances.length > 0 || accumulated !== null || dismissedIds.length > 0
  if (!continuing) {
    return {}
  }
  const label = resolveThreadFindTitle({
    priorUserUtterances: priorUtterances,
    contentTerms: accumulated?.contentTerms ?? []
  })
  const display = label ? formatCluePlainForUserDisplay(label) : null
  return {
    contextStatus: display
      ? t('popup_session_status_continuing_threaded', display)
      : t('popup_session_status_continuing')
  }
}

/** 关闭软岔路口确认条并丢弃暂存线索。 */
function clearThreadPivotStrip(): void {
  showThreadPivotStrip.value = false
  pendingPivotClue.value = null
}

/** 用户显式开新找：若需出口条则先出示；否则结算并清空。 */
function startNewFindSession(): void {
  if (!hasActiveFindSession.value) {
    return
  }
  if (showOutcomeExitStrip.value) {
    return
  }
  finalizeOpenDwell()
  if (shouldOfferRecallOutcomeExitPrompt(outcomeSession.value)) {
    const opens = outcomeSession.value.opens
    selectedExitFoundId.value = opens.length > 0 ? (opens[opens.length - 1]?.id ?? null) : null
    showOutcomeExitStrip.value = true
    return
  }
  void completeNewFindSession('new_find')
}

/** 结算 Outcome 并重置会话 UI。 */
async function completeNewFindSession(reason: string): Promise<void> {
  showOutcomeExitStrip.value = false
  selectedExitFoundId.value = null
  clearThreadPivotStrip()
  // New find：清零语音一次性自动标志，防劫持后续手动输入
  clearVoiceRecallAutoFlags()
  recordVisibleProgressWaitAbandoned('new_find')
  await flushOutcomeSession(reason, true)
  recallRequestId += 1
  isRecallRefreshing.value = false
  saneFusionGuardId.value = null
  lastSaneTelemetryKey = null
  clearRecallVisibleProgressUi()
  dialogState.value = {
    priorUserUtterances: [],
    accumulated: null,
    dismissedIds: [],
    conditions: []
    // activeReplyLanguage 故意省略 = 清零
  }
  consecutiveRecallMissCount.value = 0
  resetOutcomeSession()
  recallTelemetry.clearActiveTask()
  conversationTurns.value = []
  clue.value = ''
  lastSentClue.value = ''
  lastSubmitAtMs.value = null
  errorMessage.value = ''
  expandedDuplicateGroupId.value = null
  stickToBottom.value = true
  pageContextExpanded.value = false
  pageContextMode.value = 'none'
  recallSourceScope.value = 'all'
  const pendingPrefill = pendingPrefillAfterExit.value
  pendingPrefillAfterExit.value = null
  void nextTick(() => {
    clueInputRef.value?.focus()
  })
  if (pendingPrefill) {
    clue.value = pendingPrefill
    void handleSendTurn(pendingPrefill, { skipPivotCheck: true })
  }
}

completeNewFindSessionFn = (reason: string) => completeNewFindSession(reason)

/** 刷新当前浏览页域名（展示用；用户开关不因短暂无 http 页被清掉）。 */
async function refreshPageContextDomain(): Promise<void> {
  try {
    const response = await getRecallPageContext()
    pageContextDomain.value = response.ok ? response.domain : null
  } catch {
    pageContextDomain.value = null
  }
}

function handlePageContextExpanded(next: boolean): void {
  pageContextExpanded.value = next
  if (next) {
    void refreshPageContextDomain()
  }
}

/** 页上下文展示或已开启时，跟活动标签走，避免入口写死过期 host。 */
const needsLivePageContextDomain = computed(
  () => pageContextExpanded.value || pageContextMode.value !== 'none'
)

/** 取消活动标签导航订阅（页面上下文域名刷新）。 */
let stopPageContextTabNavigation: (() => void) | null = null
let pageContextDomainRefreshTimer: ReturnType<typeof setTimeout> | null = null
/** 取消 GS 标签开闭订阅（同屏避让首存引导）。 */
let stopGettingStartedTabOpen: (() => void) | null = null

function scheduleRefreshPageContextDomain(): void {
  if (pageContextDomainRefreshTimer !== null) {
    clearTimeout(pageContextDomainRefreshTimer)
  }
  pageContextDomainRefreshTimer = setTimeout(() => {
    pageContextDomainRefreshTimer = null
    void refreshPageContextDomain()
  }, 120)
}

function attachPageContextTabListeners(): void {
  if (stopPageContextTabNavigation) {
    return
  }
  stopPageContextTabNavigation = subscribeActiveTabNavigation(() => {
    scheduleRefreshPageContextDomain()
  })
}

function detachPageContextTabListeners(): void {
  stopPageContextTabNavigation?.()
  stopPageContextTabNavigation = null
  if (pageContextDomainRefreshTimer !== null) {
    clearTimeout(pageContextDomainRefreshTimer)
    pageContextDomainRefreshTimer = null
  }
}

watch(
  needsLivePageContextDomain,
  needed => {
    if (needed) {
      attachPageContextTabListeners()
      void refreshPageContextDomain()
      return
    }
    detachPageContextTabListeners()
  },
  { immediate: true }
)

/** 递增以丢弃过期找回响应，避免慢请求覆盖新线索结果。 */
let recallRequestId = 0

/** 消费语音快捷键交接（start_dictation / show_result / restore_clue）；一次性，防重复。 */
async function applyVoiceRecallHandoff(payload: VoiceRecallHandoffPayload): Promise<void> {
  if (payload.kind === 'start_dictation') {
    armVoiceRecallAutoFlags()
    await nextTick()
    const started = clueInputRef.value?.startVoiceDictation?.() === true
    // 不支持 / 面板忙：立即清零，绝不留下自动提交/开页标志
    settleStartDictationAttempt(started)
    return
  }
  if (payload.kind === 'restore_clue') {
    // Recall 失败退路：原文进 composer，可改再发；不 seed 空结果
    clue.value = payload.clue
    await nextTick()
    clueInputRef.value?.focus()
    return
  }
  if (payload.kind === 'show_result') {
    await commitSendTurn(payload.clue, { seedResult: payload.result })
    if (payload.restoreComposerClue) {
      // 零候选：结果区已诚实空态；线索填回 composer 供改写重试（commitSendTurn 会清空）
      clue.value = payload.clue
      await nextTick()
      clueInputRef.value?.focus()
    }
  }
}

/** session 写入语音 handoff 时消费（面板已开时通知点击不会 remount）。 */
function handleVoiceRecallHandoffStorageChanged(
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string
): void {
  if (areaName !== 'session') {
    return
  }
  const change = changes[VOICE_RECALL_HANDOFF_SESSION_KEY]
  if (!change || change.newValue == null) {
    return
  }
  void (async () => {
    try {
      const payload = await consumeVoiceRecallHandoff()
      if (!payload) {
        return
      }
      await applyVoiceRecallHandoff(payload)
    } catch {
      // 忽略：交接失败不阻塞主路径
    }
  })()
}

/** Side Panel 共用的 storage.onChanged：session 预填 + local 库成员信号 + 语音 handoff + captcha 失败态。 */
function handleSidePanelStorageChanged(
  changes: Record<string, chrome.storage.StorageChange>,
  areaName: string
): void {
  handleRecallPrefillStorageChanged(changes, areaName)
  handleVaultMembershipStorageChanged(changes, areaName)
  handleVoiceRecallHandoffStorageChanged(changes, areaName)
  if (areaName === 'local' && TURNSTILE_CAPTCHA_STATE_STORAGE_KEY in changes) {
    void loadGreetingIdentity()
  }
  if (areaName === 'local' && DEVICE_SESSION_STORAGE_KEY in changes) {
    const nextSession = changes[DEVICE_SESSION_STORAGE_KEY]?.newValue
    // 退登：仅 newValue 非空才拉称呼；清空路径同步抹 preferredName，禁止盲发 GET
    if (!isDeviceSessionNewValuePresent(nextSession)) {
      preferredName.value = ''
      return
    }
    // 先本机快照定态，再拉远端更正（不一致时覆盖）
    void hydratePreferredNameFromLocalSnapshot().then(() => {
      void loadPreferredName()
    })
  }
}

/** 清理冷却到期补触发定时器。 */
function clearCaptchaRetryTimer(): void {
  if (captchaRetryTimer !== null) {
    clearTimeout(captchaRetryTimer)
    captchaRetryTimer = null
  }
}

/**
 * failed 且 retryAt 在未来时设定时器；到期发一次 ensure。
 * 已到期（ms=0）立即触发；无效 ISO 跳过。
 */
function scheduleCaptchaRetryIfNeeded(): void {
  clearCaptchaRetryTimer()
  if (cloudPreparationStatus.value !== 'failed') {
    return
  }
  const retryAt = turnstileCaptchaRetryAt.value
  if (!retryAt) {
    return
  }
  const ms = msUntilCaptchaRetry(retryAt, Date.now())
  if (ms === null) {
    return
  }
  captchaRetryTimer = setTimeout(() => {
    captchaRetryTimer = null
    void ensureTrialTokenBackground().catch(() => {
      // 忽略：后台触发失败不挡主路径
    })
  }, ms)
}

/** Panel 已卸载：代际重试 / 迟到响应不得写 ref。 */
let sidePanelUnmounted = false

/** 读取账号称呼供空态问候；未登录不盲发；代际失效有界重试 1 次。 */
async function loadPreferredName(): Promise<void> {
  // 已确认退登：清空且不盲发
  if (signedIn.value === false) {
    preferredName.value = ''
    return
  }
  // 鉴权未 settle：保留本机快照，不盲发 GET_PREFERRED_NAME
  if (signedIn.value !== true || sidePanelUnmounted) {
    return
  }
  try {
    const response = await fetchPreferredNameWithGenerationRetry({
      isStillEligible: () => signedIn.value === true && !sidePanelUnmounted
    })
    if (!response.ok) {
      // invalidated 耗尽或其它失败：保留本机快照，不装空成功
      return
    }
    preferredName.value = response.preferredName?.trim() ?? ''
  } catch {
    // 失败不覆盖已有展示
  }
}

/**
 * 本机 device + binding 先定登录拓扑（与 GET_AUTH_STATE 同口径：两者皆有才算已登录）。
 * handoff 后 epoch bump 窗口内 GET 可能瞬时失败；不得把已落盘会话抹成未登录。
 */
async function hydrateGreetingIdentityFromLocal(): Promise<void> {
  try {
    const [device, binding] = await Promise.all([getDeviceSession(), getAccountBinding()])
    if (device && binding) {
      signedIn.value = true
      extensionAccountId.value = binding.accountId.trim() || null
      extensionSignedInFormal.value = true
      return
    }
    signedIn.value = false
    extensionAccountId.value = null
    extensionSignedInFormal.value = false
  } catch {
    // 读失败不猜；留给 GET_AUTH_STATE 或保留现值
  }
}

/** 读取鉴权态（登录 / 匿名 / captcha）；与称呼解耦。失败不阻塞主路径。 */
async function loadGreetingIdentity(): Promise<void> {
  await hydrateGreetingIdentityFromLocal()
  try {
    const response = await fetchAuthState()
    if (!response.ok) {
      // 保留本机快照定态；代际/瞬时读失败不得抹成未登录
      turnstileCaptchaRetryNeeded.value = false
      turnstileCaptchaFailureReason.value = null
      turnstileCaptchaRetryAt.value = null
      trialTokenPending.value = false
      clearCaptchaRetryTimer()
      void refreshWebsiteConnectBanner(signedIn.value === true)
      void refreshSignOutRemapNotice()
      return
    }
    signedIn.value = response.signedIn
    extensionAccountId.value = response.binding?.accountId?.trim() || null
    extensionSignedInFormal.value = response.signedIn === true
    turnstileCaptchaRetryNeeded.value = response.turnstileCaptchaRetryNeeded === true
    turnstileCaptchaFailureReason.value =
      response.turnstileCaptchaFailureReason === 'timeout' ||
      response.turnstileCaptchaFailureReason === 'unreachable'
        ? response.turnstileCaptchaFailureReason
        : null
    turnstileCaptchaRetryAt.value = response.turnstileCaptchaRetryAt?.trim() || null
    trialTokenPending.value = response.trialTokenPending === true
    scheduleCaptchaRetryIfNeeded()
    void refreshWebsiteConnectBanner(response.signedIn)
    void refreshWebsiteAccountMismatch(response.signedIn)
    void refreshSignOutRemapNotice()
    if (response.signedIn) {
      void refreshLoginMigrationGate()
      try {
        await clearSignOutRemapNotice()
        signOutRemapNotice.value = null
      } catch {
        // 忽略
      }
    }
  } catch {
    // 保留本机快照；不因抛错把已登录抹 null
    turnstileCaptchaRetryNeeded.value = false
    turnstileCaptchaFailureReason.value = null
    turnstileCaptchaRetryAt.value = null
    trialTokenPending.value = false
    showWebsiteAccountMismatch.value = false
    clearCaptchaRetryTimer()
  }
}

/** 试用额度用尽：打开官网登录，并清掉会话里残留的登录提示。 */
async function handleRequestSignInFromRecall(): Promise<void> {
  conversationTurns.value = conversationTurns.value.map(turn => {
    if (turn.role !== 'assistant' || turn.showTrialSignInPrompt !== true) {
      return turn
    }
    const { showTrialSignInPrompt: _cleared, ...rest } = turn
    return rest
  })
  try {
    await authSignIn()
  } catch {
    // 打开登录页失败不挡主路径
  }
  await loadGreetingIdentity()
}

async function refreshSignOutRemapNotice(): Promise<void> {
  try {
    signOutRemapNotice.value = await readSignOutRemapNotice()
  } catch {
    signOutRemapNotice.value = null
  }
}

async function refreshWebsiteAccountMismatch(extensionSignedIn: boolean): Promise<void> {
  try {
    const ui = await readWebsiteAuthUiState()
    const websiteId = ui?.signedIn ? ui.userId?.trim() : ''
    showWebsiteAccountMismatch.value = isWebsiteAccountMismatch({
      extensionSignedIn,
      extensionAccountId: extensionAccountId.value,
      websiteUserId: websiteId || null
    })
  } catch {
    showWebsiteAccountMismatch.value = false
  }
}

async function dismissSignOutRemapNotice(): Promise<void> {
  signOutRemapNotice.value = null
  try {
    await clearSignOutRemapNotice()
  } catch {
    // 忽略
  }
}

async function exportAfterSignOutRemap(): Promise<void> {
  if (signOutRemapExportBusy.value) {
    return
  }
  signOutRemapExportBusy.value = true
  try {
    // 动态 import：避免 application/IDB 进入 Side Panel 首帧闭包
    const { assembleCurrentOwnerLocalMemoryBackup } =
      await import('@/application/capture/assemble-local-memory-export')
    const payload = await assembleCurrentOwnerLocalMemoryBackup()
    downloadLocalMemoryBackup({
      filename: localMemoryBackupFilename('yiveno-memory-export'),
      ownerId: payload.ownerId,
      items: payload.items,
      memoryNotes: payload.memoryNotes,
      memoryNotesMeta: payload.memoryNotesMeta,
      preferences: payload.preferences,
      portraitFacts: payload.portraitFacts,
      portraitTombstones: payload.portraitTombstones
    })
  } catch {
    showToastError(t('sidepanel_sign_out_remap_export_failed'))
  } finally {
    signOutRemapExportBusy.value = false
  }
}

/**
 * 扩展未登录时：官网已登录则询问是否 Connect 到本扩展。
 * settle 后有横幅才挂区；探针期不插骨架槽（零跳动）。
 * dismiss 持久绑定官网账号键；同账号忽略后不再重现，换账号再提示。
 */
async function refreshWebsiteConnectBanner(extensionSignedIn: boolean): Promise<void> {
  try {
    if (extensionSignedIn) {
      showWebsiteConnectBanner.value = false
      return
    }
    // 优先 UI 桥 session 态；无桥行再 probe（打开 Panel 兜底）
    const ui = await readWebsiteAuthUiState()
    if (ui) {
      if (!ui.signedIn) {
        showWebsiteConnectBanner.value = false
        return
      }
      const userKey = resolveWebsiteConnectDismissUserKey({
        signedIn: true,
        userId: ui.userId ?? null
      })
      if (await isWebsiteConnectBannerDismissedFor(userKey)) {
        showWebsiteConnectBanner.value = false
        return
      }
      showWebsiteConnectBanner.value = true
      return
    }
    const probe = await probeWebsiteSignedIn()
    const probeSignedIn = probe.ok && probe.websiteSignedIn
    if (!probeSignedIn) {
      showWebsiteConnectBanner.value = false
      return
    }
    const probeKey = resolveWebsiteConnectDismissUserKey({ signedIn: true, userId: null })
    if (await isWebsiteConnectBannerDismissedFor(probeKey)) {
      showWebsiteConnectBanner.value = false
      return
    }
    showWebsiteConnectBanner.value = true
  } catch {
    showWebsiteConnectBanner.value = false
  } finally {
    websiteConnectProbeSettled.value = true
  }
}

async function connectWebsiteSessionFromBanner(): Promise<void> {
  if (websiteConnectBusy.value) {
    return
  }
  websiteConnectBusy.value = true
  websiteConnectError.value = ''
  try {
    // 软条出现 = 官网已登录 → Connect 专用路径（桥零导航 / 账户页），禁止砸 /login
    const response = await authConnectWebsite()
    if (response.ok) {
      showWebsiteConnectBanner.value = false
      await loadGreetingIdentity()
      return
    }
    const failedKey = resolveWebsiteConnectFailedMessageKey(response)
    if (!failedKey) {
      // cancelled：恢复条，不报错
      return
    }
    websiteConnectError.value = t(failedKey)
  } catch {
    websiteConnectError.value = t('sidepanel_website_connect_failed')
  } finally {
    websiteConnectBusy.value = false
  }
}

/**
 * 持久忽略 website_connect：写 local 并绑定当前官网账号键。
 * 换账号（userKey 变）后 refresh 会再提示。
 */
async function closeWebsiteConnectBanner(): Promise<void> {
  showWebsiteConnectBanner.value = false
  websiteConnectError.value = ''
  try {
    const ui = await readWebsiteAuthUiState()
    const userKey =
      ui != null
        ? resolveWebsiteConnectDismissUserKey({
            signedIn: ui.signedIn,
            userId: ui.userId ?? null
          })
        : resolveWebsiteConnectDismissUserKey({ signedIn: true, userId: null })
    if (userKey) {
      await writeWebsiteConnectBannerDismiss(userKey)
    }
  } catch {
    // 持久化失败不挡关闭；下次仍可能再出现
  }
}

/** 官网 UI 桥变化时：Connect 条 + 账号不一致提示 */
async function refreshWebsiteUiDerivedBanners(): Promise<void> {
  const extensionSignedIn = signedIn.value === true
  await refreshWebsiteConnectBanner(extensionSignedIn)
  await refreshWebsiteAccountMismatch(extensionSignedIn)
}

async function runRecall(
  trimmedClue: string,
  options?: { seedResult?: RecallResult }
): Promise<void> {
  const trimmed = trimmedClue.trim()
  if (!trimmed) {
    isRecallRefreshing.value = false
    clearRecallVisibleProgressUi()
    errorMessage.value = ''
    return
  }

  const requestId = ++recallRequestId
  // recallId 用于 SW 端 activeRecallId 追踪；同 source 新 recall 自动覆盖，旧 in-flight 早退。
  // 与 requestId 共用同一递增计数器（语义一致：UI 端「当前 recall」= SW 端「活动 recall」）。
  const recallId = `sp-${requestId}`
  const progressRequestId = `sp-${requestId}-${Date.now()}`
  // 显式 cancel 旧 in-flight（同 clue 重复 Enter / 改 clue 提交 / Side Panel 关闭）。
  // SW 端 setActiveRecall 已覆盖，但主动 cancel 让旧 LLM 在 guard 处更早返回。
  if (requestId > 1) {
    void cancelRecall({ source: 'sidepanel', recallId: `sp-${requestId - 1}` }).catch(() => {})
  }
  errorMessage.value = ''
  /** 改发前先拍上一轮等待快照（startRecallVisibleProgressUi 会清进度态）。 */
  const supersedeWaitProgress =
    recallProgressStartedAt.value > 0 ? snapshotWaitProgress() : undefined
  isRecallRefreshing.value = true
  // 新一轮：换 SANE 守卫（过期补位丢弃）；与进度 id 同值但生命周期独立
  saneFusionGuardId.value = progressRequestId
  lastSaneTelemetryKey = null
  startRecallVisibleProgressUi(progressRequestId)
  const seedResult = options?.seedResult

  const priorUserUtterances = [...dialogState.value.priorUserUtterances]
  // 跟进轮次：必须剥 Vue Proxy，否则 sendMessage structuredClone → DataCloneError
  const accumulated = dialogState.value.accumulated
    ? toCloneableAccumulated(dialogState.value.accumulated)
    : null
  const dismissedIds = [...dialogState.value.dismissedIds]
  const priorConditions = [...dialogState.value.conditions]
  const behaviorShownCount = dialogState.value.behaviorShownCount ?? 0
  const contextStatusFields = continuingContextStatus(
    priorUserUtterances,
    accumulated,
    dismissedIds
  )

  const priorCluePreview =
    priorUserUtterances.length > 0 ? priorUserUtterances[priorUserUtterances.length - 1] : undefined
  recallTelemetry.beginClue({
    clue: trimmed,
    ...(priorUserUtterances.length > 0 && priorCluePreview ? { priorCluePreview } : {}),
    ...(supersedeWaitProgress ? { supersedeWaitProgress } : {})
  })

  const activePageContextMode = pageContextMode.value
  if (activePageContextMode !== 'none') {
    // 发送瞬间再读当前 Tab，避免开关展示的 host 已过期
    await refreshPageContextDomain()
  }
  const hasDialogContext =
    priorUserUtterances.length > 0 ||
    accumulated ||
    dismissedIds.length > 0 ||
    priorConditions.length > 0 ||
    behaviorShownCount > 0
  const hasPageContext = activePageContextMode !== 'none'
  const hasSourceScope = recallSourceScope.value !== 'all'
  try {
    const response = seedResult
      ? { ok: true as const, result: seedResult }
      : await recallWithClue({
          clue: trimmed,
          source: 'sidepanel',
          recallId,
          progressRequestId,
          ...(hasDialogContext || hasPageContext || hasSourceScope
            ? {
                context: {
                  ...(priorUserUtterances.length > 0 ? { priorUserUtterances } : {}),
                  ...(accumulated ? { accumulated } : {}),
                  ...(dismissedIds.length > 0 ? { dismissedIds } : {}),
                  ...(priorConditions.length > 0 ? { conditions: priorConditions } : {}),
                  ...(behaviorShownCount > 0 ? { behaviorShownCount } : {}),
                  ...(dialogState.value.activeReplyLanguage
                    ? { activeReplyLanguage: dialogState.value.activeReplyLanguage }
                    : {}),
                  ...(hasPageContext
                    ? {
                        pageContextMode: activePageContextMode,
                        ...(pageContextDomain.value
                          ? { currentTabDomain: pageContextDomain.value }
                          : {})
                      }
                    : {}),
                  ...(hasSourceScope ? { sourceScope: recallSourceScope.value } : {})
                }
              }
            : {})
        })
    if (requestId !== recallRequestId) {
      return
    }
    /** finish 会清进度态；出结果前先拍快照供体验度量。 */
    const completedWaitProgress = snapshotWaitProgress()
    finishRecallVisibleProgressUi()
    if (requestId !== recallRequestId) {
      return
    }
    isRecallRefreshing.value = false
    if (!response.ok) {
      // SW 返回 RECALL_FAILED：UI 侧能判离线则改用离线文案（handler 未必带 navigator）
      // 语音自动标志由 finally 清零
      errorMessage.value = resolveRecallFailedResponseCopy({
        errorCode: response.errorCode,
        browserOnline: readBrowserOnline(),
        offlineMessage: t('popup_recall_failed_offline'),
        mappedErrorMessage: tRecallError(response.errorCode)
      })
      conversationTurns.value.push(
        createAssistantTurn({
          id: nextTurnId(),
          tone: 'error',
          text: errorMessage.value,
          retryClue: trimmed,
          ...contextStatusFields
        })
      )
      return
    }

    // 成功且有合并 parsed 时推进会话（噪音拒绝 / 非召回无 parsed，不污染 prior）
    // markRaw：避免 topic.embedding（Float32Array）被 deep reactive，跟进轮次才能 sendMessage
    const nonRecallEmptyKind =
      response.result.emptyKind === 'chitchat' ||
      response.result.emptyKind === 'rejected_noise' ||
      response.result.emptyKind === 'crisis_support' ||
      response.result.emptyKind === 'portrait_inspect'
    if (response.result.parsed && !nonRecallEmptyKind) {
      // exhausted：保留计数，下一句「换一个」重复到顶文案（不循环回头）；其它行为空态仍清零
      // 已展示位数 = 本轮起点 + 本轮实际展示张数（下一批从其后接着，不按 +1 滑窗）
      const behaviorShownThisRound =
        (response.result.topPick ? 1 : 0) + response.result.alsoPossible.length
      const nextBehaviorShownCount = response.result.behaviorPreference
        ? response.result.behaviorPreference.shownOffset + behaviorShownThisRound
        : response.result.emptyKind === 'behavior_exhausted'
          ? (dialogState.value.behaviorShownCount ?? 0)
          : response.result.emptyKind === 'behavior_not_imported' ||
              response.result.emptyKind === 'behavior_empty' ||
              response.result.emptyKind === 'behavior_topic_unsupported'
            ? 0
            : (dialogState.value.behaviorShownCount ?? 0)
      // 主题切换：prior 只留本轮句，避免旧线索继续拼进下一轮
      const nextPriors = response.result.threadTopicSwitched
        ? [trimmed]
        : [...priorUserUtterances, trimmed].slice(-5)
      const nextReplyLang = response.result.threadTopicSwitched
        ? (response.result.replyLanguageSticky ?? undefined)
        : (response.result.replyLanguageSticky ?? dialogState.value.activeReplyLanguage)
      dialogState.value = {
        priorUserUtterances: nextPriors,
        accumulated: markAccumulatedForDialogState(response.result.parsed),
        dismissedIds,
        conditions: response.result.conditions ?? [],
        ...(nextBehaviorShownCount > 0 ? { behaviorShownCount: nextBehaviorShownCount } : {}),
        ...(nextReplyLang ? { activeReplyLanguage: nextReplyLang } : {})
      }
    } else if (response.result.replyLanguageSticky) {
      // 非召回 / 危机等未写 accumulated：仍钉会话语言
      dialogState.value = {
        ...dialogState.value,
        activeReplyLanguage: response.result.replyLanguageSticky
      }
    }

    const highlightClue = response.result.effectiveClue ?? response.result.clue
    const resultIds = collectResultIdsFromRecall(response.result)
    /** 试用配额用尽：登录入口；与 deeperReadingTip 互斥 */
    const showTrialSignInPrompt =
      response.result.understandSource === 'rules_fallback' &&
      (response.result.understandErrorKind === 'trial_quota_exhausted' ||
        response.result.understandErrorKind === 'anonymous_quota_exhausted')
    /** rules_fallback 结果轻提示；按失败 kind 诚实归因；断网 omit LLM（source=rules）不叠 */
    const deeperReadingTip =
      response.result.understandSource === 'rules_fallback' && !showTrialSignInPrompt
        ? resolveDeeperReadingTip(
            response.result.understandErrorKind ?? 'unknown',
            t,
            response.result.understandQuota,
            response.result.understandAuthSurface === 'trial' ? { authSurface: 'trial' } : undefined
          )
        : null
    const deeperReadingTipFields = deeperReadingTip !== null ? { deeperReadingTip } : {}
    const trialSignInFields = showTrialSignInPrompt ? { showTrialSignInPrompt: true as const } : {}
    /** 超长线索截断轻提示；与 deeperReadingTip 可叠加 */
    const clueTruncatedTipFields =
      response.result.clueTruncated === true
        ? { clueTruncatedTip: t('sidepanel_recall_clue_truncated') }
        : {}

    if (response.result.outcome === 'top_pick' || response.result.outcome === 'need_a_clue') {
      consecutiveRecallMissCount.value = 0
      outcomeSession.value = {
        ...outcomeSession.value,
        effectiveClue: highlightClue,
        resultIds,
        // 新候选短名单出现后，清掉「待处理 dismiss」，避免后续找着了仍被 sticky none 盖住
        dismissedPending: false,
        sawNoMatchFinal: false
      }
    } else if (
      response.result.emptyKind === 'chitchat' ||
      response.result.emptyKind === 'crisis_support' ||
      response.result.emptyKind === 'portrait_inspect' ||
      response.result.emptyKind === 'vault_empty' ||
      response.result.emptyKind === 'rejected_noise'
    ) {
      // 闲聊 / 危机 / 画像 / 空库 / 噪音：不是一次没找到的 recall，不计入连续无命中
      outcomeSession.value = {
        ...outcomeSession.value,
        effectiveClue: highlightClue,
        resultIds,
        dismissedPending: false
      }
    } else {
      consecutiveRecallMissCount.value += 1
      outcomeSession.value = {
        ...outcomeSession.value,
        effectiveClue: highlightClue,
        resultIds,
        sawNoMatchFinal: true,
        dismissedPending: false
      }
      void commitRecallOutcomeLazy({
        state: outcomeSession.value,
        reason: 'no_match'
      })
        .then(result => {
          if (result.settleWritten) {
            outcomeSession.value = {
              ...outcomeSession.value,
              settleWriteDone: true
            }
          }
          recallTelemetry.recordUserConfirmed({
            label: result.event.label,
            source: result.event.source,
            ...(result.event.confidence ? { confidence: result.event.confidence } : {}),
            ...(result.event.targetId ? { memoryItemId: result.event.targetId } : {})
          })
        })
        .catch(() => {
          // 忽略
        })
    }

    if (response.result.outcome === 'top_pick') {
      const rankedCards = [
        ...(response.result.topPick
          ? [toMatchCard(response.result.topPick, highlightClue, { rank: 0 })]
          : []),
        ...response.result.alsoPossible.map((match, index) =>
          toMatchCard(match, highlightClue, {
            rank: (response.result.topPick ? 1 : 0) + index
          })
        )
      ]
      const total = response.result.totalRankedCount || rankedCards.length
      const visibleCount = Math.min(RECALL_RESULT_PAGE_SIZE, rankedCards.length)
      const envOrLlmFollowUp = response.result.assistantFollowUp
      const understandingEcho = resolveUnderstandingEchoChips(response.result.parsed)
      const excludedEcho = resolveExcludedEchoChips(response.result.parsed)
      const listReply = resolveListReplyText(
        response.result,
        total,
        visibleCount,
        formatRankedReplyText(total, visibleCount, 'top_pick'),
        { omitUnderstood: Boolean(understandingEcho), omitCounts: rankedCards.length > 0 }
      )
      conversationTurns.value.push(
        createAssistantTurn({
          id: nextTurnId(),
          tone: 'confident',
          text: listReply.text,
          ...contextStatusFields,
          ...deeperReadingTipFields,
          ...trialSignInFields,
          ...clueTruncatedTipFields,
          ...(understandingEcho ? { understandingEcho } : {}),
          ...(excludedEcho ? { excludedEcho } : {}),
          candidateCards: rankedCards,
          visibleCount,
          rankedTotalCount: total,
          ...(listReply.recallFramingFacts !== undefined
            ? { recallFramingFacts: listReply.recallFramingFacts }
            : {}),
          ...(envOrLlmFollowUp?.suggestions?.length
            ? { suggestions: envOrLlmFollowUp.suggestions }
            : {}),
          ...(response.result.composerNarrowExamples?.length
            ? { composerNarrowExamples: response.result.composerNarrowExamples }
            : {}),
          ...(response.result.behaviorPreference && !response.result.behaviorPreference.exhausted
            ? { behaviorTryAnotherHint: t('behavior_pref_try_another_hint') }
            : {}),
          ...(() => {
            const saneSlots = resolveSanePendingPlaceholders(response.result)
            return saneSlots.pending
              ? {
                  saneFusionPending: true,
                  sanePlaceholderCount: saneSlots.placeholderCount
                }
              : {}
          })(),
          allowDismiss: rankedCards.length > 0 && !response.result.behaviorPreference
        })
      )
      // Getting Started Step 2：邻域出现即算「召回到信息」，不必再点开结果
      void markFirstRecallOpenDone().catch(() => {
        // 忽略：引导标记失败不影响结果展示
      })
    } else if (response.result.outcome === 'need_a_clue') {
      const llmFollowUp = response.result.assistantFollowUp
      const candidateCards = response.result.alsoPossible.map((match, index) =>
        toMatchCard(match, highlightClue, { rank: index })
      )
      const total = response.result.totalRankedCount || candidateCards.length
      const visibleCount = Math.min(RECALL_RESULT_PAGE_SIZE, candidateCards.length)
      const understandingEcho = resolveUnderstandingEchoChips(response.result.parsed)
      const excludedEcho = resolveExcludedEchoChips(response.result.parsed)
      const listReply = resolveListReplyText(
        response.result,
        total,
        visibleCount,
        formatRankedReplyText(total, visibleCount, 'need_a_clue'),
        { omitUnderstood: Boolean(understandingEcho), omitCounts: candidateCards.length > 0 }
      )
      conversationTurns.value.push(
        createAssistantTurn({
          id: nextTurnId(),
          tone: 'uncertain',
          text: listReply.text,
          ...contextStatusFields,
          ...deeperReadingTipFields,
          ...trialSignInFields,
          ...clueTruncatedTipFields,
          ...(understandingEcho ? { understandingEcho } : {}),
          ...(excludedEcho ? { excludedEcho } : {}),
          candidateCards,
          visibleCount,
          rankedTotalCount: total,
          ...(listReply.recallFramingFacts !== undefined
            ? { recallFramingFacts: listReply.recallFramingFacts }
            : {}),
          ...(llmFollowUp?.suggestions?.length ? { suggestions: llmFollowUp.suggestions } : {}),
          ...(response.result.composerNarrowExamples?.length
            ? { composerNarrowExamples: response.result.composerNarrowExamples }
            : {}),
          ...(() => {
            const saneSlots = resolveSanePendingPlaceholders(response.result)
            return saneSlots.pending
              ? {
                  saneFusionPending: true,
                  sanePlaceholderCount: saneSlots.placeholderCount
                }
              : {}
          })(),
          allowDismiss: candidateCards.length > 0
        })
      )
    } else if (
      response.result.emptyKind === 'portrait_inspect' &&
      response.result.portraitSummary
    ) {
      const portraitSummary = response.result.portraitSummary
      const portraitView = buildPortraitSummaryViewModel(portraitSummary, t)
      const turnId = nextTurnId()
      conversationTurns.value.push(
        createAssistantTurn({
          id: turnId,
          tone: 'confident',
          text: portraitView.empty ? portraitView.emptyText : portraitView.introText,
          ...contextStatusFields,
          ...deeperReadingTipFields,
          ...trialSignInFields,
          ...clueTruncatedTipFields,
          portraitSummaryView: portraitView,
          allowDismiss: false
        })
      )
      const portraitReplyLocale =
        response.result.replyLanguageSticky === 'zh'
          ? ('zh_CN' as const)
          : response.result.replyLanguageSticky === 'en'
            ? ('en' as const)
            : undefined
      portraitPanelRef.value?.schedulePortraitClusterThenNarrative(
        turnId,
        portraitSummary,
        portraitView,
        portraitReplyLocale
      )
    } else {
      const relatedGuess = response.result.relatedGuess ?? null
      const usedRulesFallback = response.result.understandSource === 'rules_fallback'
      const degradedReason = resolveRecallDegradedReason({
        source: response.result.understandSource,
        mode: response.result.understandMode,
        signedIn: signedIn.value,
        aiFeaturesEnabled: aiFeaturesEnabled.value
      })
      const missTypeAnchor =
        response.result.parsed?.typeAnchor ?? response.result.parsed?.objectTypes?.[0]
      const missFallback = resolveMissAssistantCopy({
        ...(response.result.emptyKind !== undefined
          ? { emptyKind: response.result.emptyKind }
          : {}),
        hasRelatedGuess: relatedGuess !== null,
        vault: vaultState.value,
        clue: highlightClue,
        usedRulesFallback,
        ...(response.result.assistantReply !== undefined
          ? { assistantReply: response.result.assistantReply }
          : {}),
        ...(degradedReason ? { degradedReason } : {}),
        ...(missTypeAnchor ? { typeAnchor: missTypeAnchor } : {}),
        hasTimeConstraint: Boolean(response.result.parsed?.timeRange)
      })
      const understandingEcho = resolveUnderstandingEchoChips(response.result.parsed)
      const excludedEcho = resolveExcludedEchoChips(response.result.parsed)
      const omitUnderstood = Boolean(understandingEcho)
      const missFacts = response.result.recallFraming?.facts
      // 可点深链（空库燃料 / 类型空出口等）优先，避免 Framing 盖掉
      const missActionSegments = missFallback.textSegments
      const preferSegmentCopy = Boolean(missActionSegments)
      // rules_fallback 空结果：优先用「简化理解后仍无邻域」正文，避免 Framing/默认 miss 盖掉诚实归因
      let missReply: {
        text: string
        textSegments?: typeof missActionSegments
        recallFramingFacts?: NonNullable<typeof missFacts>
      } = preferSegmentCopy
        ? missFallback
        : usedRulesFallback
          ? missFallback
          : missFacts !== undefined
            ? {
                text: renderRecallFraming(missFacts, t, { omitUnderstood }),
                recallFramingFacts: missFacts
              }
            : response.result.recallFraming?.text.trim() && !omitUnderstood
              ? {
                  text: response.result.recallFraming.text,
                  recallFramingFacts: response.result.recallFraming.facts
                }
              : missFallback
      // 连续两轮真实无命中：主动问是否换新查找 + 可点出口
      if (consecutiveRecallMissCount.value >= 2) {
        const newFindLabel = t('popup_miss_exit_start_new_find')
        const consecutiveBody = t('popup_reply_miss_consecutive')
        const segments = [
          ...(missReply.textSegments ?? [{ kind: 'text' as const, text: `${missReply.text} ` }]),
          { kind: 'text' as const, text: ` ${consecutiveBody} ` },
          { kind: 'start_new_find' as const, text: newFindLabel }
        ]
        missReply = {
          text: segments.map(s => s.text).join(''),
          textSegments: segments,
          ...('recallFramingFacts' in missReply && missReply.recallFramingFacts !== undefined
            ? { recallFramingFacts: missReply.recallFramingFacts }
            : {})
        }
      }
      const relatedGuessCard = relatedGuess
        ? toMatchCard(relatedGuess, highlightClue, { rank: 0 })
        : null
      const missEmptyKind = response.result.emptyKind
      const missNarrowBlocked =
        missEmptyKind === 'missing_topic' ||
        missEmptyKind === 'rejected_noise' ||
        missEmptyKind === 'chitchat' ||
        missEmptyKind === 'vault_empty' ||
        missEmptyKind === 'portrait_inspect'
      const missNarrowWords =
        relatedGuessCard && !missNarrowBlocked
          ? extractMissNarrowExamples({
              guessCard: relatedGuessCard,
              clueText: highlightClue,
              ...(response.result.parsed?.topic?.terms
                ? { topicTerms: response.result.parsed.topic.terms }
                : {})
            })
          : []
      const missNarrowSuggestions =
        missNarrowWords.length > 0
          ? missNarrowWords.map((word, index) => ({
              id: `miss-narrow-${index}`,
              label: t('popup_miss_narrow_chip', word),
              value: `${highlightClue} ${word}`
            }))
          : undefined
      conversationTurns.value.push(
        createAssistantTurn({
          id: nextTurnId(),
          tone: 'miss',
          text: missReply.text,
          ...(missReply.textSegments ? { textSegments: missReply.textSegments } : {}),
          ...contextStatusFields,
          ...deeperReadingTipFields,
          ...trialSignInFields,
          ...clueTruncatedTipFields,
          ...(understandingEcho ? { understandingEcho } : {}),
          ...(excludedEcho ? { excludedEcho } : {}),
          ...('recallFramingFacts' in missReply && missReply.recallFramingFacts !== undefined
            ? { recallFramingFacts: missReply.recallFramingFacts }
            : {}),
          ...(relatedGuessCard
            ? {
                relatedGuessCard,
                relatedGuessLabel: t('popup_related_guess_label')
              }
            : {}),
          ...(missNarrowSuggestions ? { suggestions: missNarrowSuggestions } : {})
        })
      )
    }

    const renderedCount =
      response.result.outcome === 'no_match'
        ? response.result.relatedGuess
          ? 1
          : 0
        : response.result.totalRankedCount
    recallTelemetry.recordResultRendered({
      outcome: response.result.outcome,
      resultCount: renderedCount,
      ...(response.result.pipelineTiming ? { pipelineTiming: response.result.pipelineTiming } : {}),
      waitProgress: completedWaitProgress
    })
    // SANE：A0 交付记 pending/skipped/fallback；A1 终端态另记（去重键防同态双记）
    if (response.result.saneFusion) {
      const saneMeta = response.result.saneFusion
      const telemetryKey = `${progressRequestId}:${saneMeta.status}`
      if (lastSaneTelemetryKey !== telemetryKey) {
        lastSaneTelemetryKey = telemetryKey
        recallTelemetry.recordSaneFusion({
          triggered: saneMeta.status === 'pending' || saneMeta.status === 'applied',
          status: saneMeta.status,
          mode: saneMeta.mode ?? null,
          abstain: false,
          keywordLeaderProtected: Boolean(saneMeta.keywordLeaderProtected),
          latencyMs: saneMeta.latencyMs ?? null,
          latencyBucket: saneMeta.latencyBucket ?? null,
          fallbackReason: saneMeta.fallbackReason ?? null
        })
      }
    }

    // Dreaming Phase 4：命题命中遥测（只记渲染到的卡；rank 按渲染顺序，topPick 为 0）。
    // noteId 即命题行 id，不含命题文本。现有 Recall 指标的触发条件不变。
    const renderedMatches = [
      ...(response.result.topPick ? [response.result.topPick] : []),
      ...response.result.alsoPossible
    ]
    renderedMatches.forEach((match, index) => {
      const provenance = match.noteProvenance
      if (!provenance) {
        return
      }
      recallTelemetry.recordDreamingNoteHit({
        noteId: provenance.noteId,
        sourceMemoryItemId: provenance.sourceMemoryItemId,
        rank: index,
        matchedTermsCount: provenance.matchedTerms.length,
        soleCorroboration: provenance.soleCorroboration,
        matchKind: provenance.matchKind ?? 'literal',
        ...(provenance.matchKind === 'semantic' && provenance.semanticScore != null
          ? { semanticScoreBucket: bucketSemanticNoteScore(provenance.semanticScore) }
          : {})
      })
    })

    // 语音快捷键面板 fallback：仅过信度/分差门才纯导航打开（禁 open_confirm / 画像晋升）
    // 标志在 finally 清零；此处先读快照再开页
    if (voiceOpenAutoOpenAfterResult.value) {
      if (shouldAutoOpenRecallResult(response.result) && response.result.topPick) {
        const topCard = toMatchCard(response.result.topPick, highlightClue, { rank: 0 })
        if (topCard.url) {
          void navigateActiveTab({
            url: topCard.url,
            disposition: 'newForegroundTab'
          }).catch(() => {})
          void recordMemoryOpen({ id: topCard.id }).catch(() => {})
        }
      }
    }

    void probeMemoryVault()
    void nextTick(() => {
      clueInputRef.value?.focus()
    })
  } catch {
    if (requestId !== recallRequestId) {
      return
    }
    finishRecallVisibleProgressUi()
    if (requestId !== recallRequestId) {
      return
    }
    isRecallRefreshing.value = false
    // catch 路径：sendMessage 抛错；能判离线则说离线，否则收紧后的通用服务失败
    // 语音自动标志由 finally 清零（含 requestId 过期早退）
    errorMessage.value = resolveRecallThrownCopy({
      browserOnline: readBrowserOnline(),
      offlineMessage: t('popup_recall_failed_offline'),
      onlineFailedMessage: t('popup_recall_failed')
    })
    conversationTurns.value.push(
      createAssistantTurn({
        id: nextTurnId(),
        tone: 'error',
        text: errorMessage.value,
        retryClue: trimmed,
        ...contextStatusFields
      })
    )
    void nextTick(() => {
      clueInputRef.value?.focus()
    })
  } finally {
    // 单一清零入口（finally）：成功开页 / 失败 / 过期早退均清，防污染后续手动输入
    clearVoiceRecallAutoFlags()
  }
}

/**
 * 失败轮重试：不经 commitSendTurn（避免重复用户气泡）；旧失败轮保留作历史。
 */
async function handleRetryTurn(payload: { clue: string }): Promise<void> {
  const clueText = payload.clue.trim()
  if (!clueText) {
    return
  }
  stickToBottom.value = true
  lastSentClue.value = clueText
  lastSubmitAtMs.value = Date.now()
  await runRecall(clueText)
}

/** 导航失败：走 toast，不写 errorMessage（留给 Recall 失败轮）。 */
function handleNavigateError(message: string) {
  showToastError(message)
}

async function openDailyReview(): Promise<void> {
  if (dailyReviewBusy.value) {
    return
  }
  dailyReviewBusy.value = true
  try {
    await openExtensionReviewPage()
  } catch {
    handleNavigateError(t('error_open_review'))
  } finally {
    dailyReviewBusy.value = false
  }
}

/** 类型空出口：看全部收藏 → 金库 */
async function handleOpenVaultFromMiss(): Promise<void> {
  try {
    await openExtensionVaultPage()
  } catch {
    handleNavigateError(t('error_open_vault'))
  }
}

/** 类型空出口：去掉类型锚，用剩余内容词再找 */
function handleClearTypeRetry(): void {
  const acc = dialogState.value.accumulated
  const terms = (acc?.contentTerms ?? []).filter(Boolean)
  const nextClue =
    terms.length > 0
      ? terms.join(' ')
      : (outcomeSession.value.effectiveClue || lastSentClue.value || '').trim()
  if (!nextClue) {
    return
  }
  if (acc) {
    const { typeAnchor: _dropAnchor, objectTypes: _dropTypes, ...rest } = acc
    dialogState.value = {
      ...dialogState.value,
      accumulated: markAccumulatedForDialogState({
        ...rest,
        contentTerms: terms.length > 0 ? terms : acc.contentTerms
      })
    }
  }
  autoSubmitPrefillClue(nextClue)
}

async function handleSendTurn(
  overrideClue?: string,
  options?: { skipPivotCheck?: boolean }
): Promise<void> {
  const trimmed = (overrideClue ?? clue.value).trim()
  if (!trimmed) {
    return
  }
  // 提交线索时收起首次有数据鼓励（只出现一次；storage 已 mark）
  dismissFirstDataEncouragement()
  // 出口条开着时先按 skip 结算并重置会话，再继续本轮发送（线索不丢）
  if (showOutcomeExitStrip.value) {
    await completeNewFindSession('exit_skip')
  }

  // 危机优先于一切交互条：命中则直接发送，不弹 / 不暂存 ThreadPivot
  if (!options?.skipPivotCheck && detectCrisisInput(trimmed)) {
    if (showThreadPivotStrip.value) {
      clearThreadPivotStrip()
    }
    await commitSendTurn(trimmed)
    return
  }

  // 确认条已开：再发送只更新暂存线索，仍等用户点选（语音自动提交被截断 → 清标志）
  if (showThreadPivotStrip.value && !options?.skipPivotCheck) {
    pendingPivotClue.value = trimmed
    clue.value = ''
    clearVoiceRecallAutoFlags()
    return
  }

  if (!options?.skipPivotCheck && hasActiveFindSession.value) {
    const anchorTerms = collectThreadAnchorTerms({
      contentTerms: dialogState.value.accumulated?.contentTerms ?? [],
      priorUserUtterances: dialogState.value.priorUserUtterances
    })
    if (
      shouldOfferThreadPivotConfirm({
        clue: trimmed,
        anchorTerms,
        lastSubmitAtMs: lastSubmitAtMs.value,
        nowMs: Date.now()
      })
    ) {
      pendingPivotClue.value = trimmed
      showThreadPivotStrip.value = true
      clue.value = ''
      clearVoiceRecallAutoFlags()
      return
    }
  }

  await commitSendTurn(trimmed)
}

autoSubmitPrefillClue = (clueText: string) => {
  void handleSendTurn(clueText, { skipPivotCheck: true })
}

/** 真正推入用户气泡并召回（已过软岔路口或芯片跳过）。 */
async function commitSendTurn(
  trimmedClue: string,
  options?: { seedResult?: RecallResult }
): Promise<void> {
  const trimmed = trimmedClue.trim()
  if (!trimmed) {
    return
  }

  lastSentClue.value = trimmed
  lastSubmitAtMs.value = Date.now()

  // 发送后强制黏底，保证看见待回复与结果
  stickToBottom.value = true

  conversationTurns.value.push({
    id: nextTurnId(),
    role: 'user',
    text: trimmed
  })

  // 发送后清空输入，避免 no_match 文案仍依赖输入态
  clue.value = ''

  // 发送瞬间钉回编辑器，便于改发；出口条 early-return 不走此路径
  void nextTick(() => {
    clueInputRef.value?.focus()
  })

  expandedDuplicateGroupId.value = null
  await runRecall(trimmed, options)
}

/** 软岔路口：继续 refine 当前线程。 */
function handleThreadPivotContinue(): void {
  const pending = pendingPivotClue.value?.trim() ?? ''
  clearThreadPivotStrip()
  if (!pending) {
    return
  }
  void commitSendTurn(pending)
}

/** 软岔路口：开新找后再以暂存线索首轮召回（跳过出口条，避免打断发送）。 */
async function handleThreadPivotNew(): Promise<void> {
  const pending = pendingPivotClue.value?.trim() ?? ''
  clearThreadPivotStrip()
  await completeNewFindSession('thread_pivot_new')
  if (!pending) {
    return
  }
  await commitSendTurn(pending)
}

/** 软岔路口：把暂存线索放回输入框，不发送。 */
function handleThreadPivotEdit(): void {
  const pending = pendingPivotClue.value ?? ''
  clearThreadPivotStrip()
  clue.value = pending
  void nextTick(() => {
    clueInputRef.value?.focus()
  })
}

/** 软岔路口：丢弃暂存，不发送。 */
function handleThreadPivotDismiss(): void {
  clearThreadPivotStrip()
}

/**
 * 追问芯片 / 回声纠错：填回 composer，不自动发送。
 * 空输入框直接填入；非空则空格拼接到现有文本后。
 */
function handleUseSuggestion(value: string): void {
  const trimmed = value.trim()
  if (!trimmed) {
    return
  }
  const existing = clue.value
  clue.value = existing.trim().length === 0 ? trimmed : `${existing.trimEnd()} ${trimmed}`
  void nextTick(() => {
    clueInputRef.value?.focus()
  })
}

/**
 * 理解回声纠错（时间/类型 Replace）：合成英文 refine → 填回 composer，不自动发送。
 * 内容词排除走 handleExcludeUnderstandingTerm（立刻重跑）。
 */
function handleCorrectUnderstanding(value: string): void {
  handleUseSuggestion(value)
}

/**
 * 理解回声内容词排除：合成 `not the …` 立刻 refine 发送（跳过软岔路口），不填 composer。
 * 检索侧仍走 excludeContentTerms 硬过滤既有链。
 */
function handleExcludeUnderstandingTerm(term: string): void {
  const clueText = synthesizeEchoContentTermExcludeClue(term)
  if (!clueText) {
    return
  }
  void handleSendTurn(clueText, { skipPivotCheck: true })
}

/**
 * 已排除 chip ×：从 accumulated 去掉该排除词并恢复正词，立刻静默重跑（不填 composer、不伪造用户气泡）。
 */
function handleRestoreExcludedTerm(term: string): void {
  const trimmed = term.trim()
  if (!trimmed) {
    return
  }
  const acc = dialogState.value.accumulated
  if (!acc) {
    return
  }
  const nextAccumulated = restoreExcludedContentTermInParsed(acc, trimmed)
  dialogState.value = {
    ...dialogState.value,
    accumulated: markAccumulatedForDialogState(nextAccumulated)
  }
  const nextClue =
    nextAccumulated.contentTerms.filter(Boolean).join(' ').trim() ||
    (outcomeSession.value.effectiveClue || lastSentClue.value || '').trim()
  if (!nextClue) {
    return
  }
  stickToBottom.value = true
  lastSentClue.value = nextClue
  lastSubmitAtMs.value = Date.now()
  void runRecall(nextClue)
}

/**
 * 关 Side Panel：静默结算 Outcome（不跨次打开补问出口条）。
 * Chrome 无法拦截原生关闭；跨次问「上次找没找到」无上下文、易错愕。
 */
async function handlePanelCloseOutcome(): Promise<void> {
  if (!markOutcomeCloseHandled()) {
    return
  }
  recordVisibleProgressWaitAbandoned('panel_close')
  finalizeOpenDwell()
  await flushOutcomeSession('panel_close', true)
}

/** 取消登录态 storage 订阅。 */
let stopWatchAuthSession: (() => void) | null = null
/** 取消称呼信封订阅（Settings 保存 → 问候即时更新）。 */
let stopWatchPreferredName: (() => void) | null = null
/** 取消官网登录 UI 态（Connect）订阅。 */
let stopWatchWebsiteAuthUi: (() => void) | null = null
/** 取消浏览器 online/offline 订阅。 */
let stopBrowserOnline: (() => void) | null = null

/** Panel 可见时再刷 Connect / 问候身份（ADR-019 可见性门禁）。 */
function handleSidePanelVisibilityChange(): void {
  if (document.visibilityState !== 'visible') {
    return
  }
  // 回前台补读首存库存 + GS 同屏避让（P1-17）
  void loadFirstSaveState()
  void refreshGettingStartedTabOpen()
  void (async () => {
    await loadGreetingIdentity()
    await hydratePreferredNameFromLocalSnapshot()
    // 与 mount 同口径：先鉴权再决定是否拉称呼
    void loadPreferredName()
  })()
  void refreshPageContextDomain()
  void refreshBookmarkSyncSetting()
  void refreshBookmarkImportSkipped()
  void probeMemoryVault()
}

function handleRecallVisibleProgressPush(message: unknown): void {
  const parsed = parseRecallVisibleProgressMessage(message)
  if (!parsed) {
    return
  }
  if (parsed.payload.progressRequestId !== recallProgressRequestId.value) {
    return
  }
  enqueueRecallVisibleProgressStage(parsed.payload.stage)
}

/** SANE A1 异步补位：按独立守卫过滤（不被进度 finish 清零误杀）；过期轮次仍丢弃。 */
function handleRecallSaneFusionUpdatePush(message: unknown): void {
  const parsed = parseRecallSaneFusionUpdateMessage(message)
  if (!parsed) {
    return
  }
  if (!shouldAcceptSaneFusionUpdate(saneFusionGuardId.value, parsed.payload.progressRequestId)) {
    // DEV：证明推送到达但被守卫丢弃（不记 clue）
    void recordSaneFusionDevDecision({ uiPush: 'discarded_guard' })
    return
  }
  const result = parsed.payload.result
  const meta = result.saneFusion
  if (meta && meta.status !== 'pending') {
    const telemetryKey = `${parsed.payload.progressRequestId}:${meta.status}`
    if (lastSaneTelemetryKey !== telemetryKey) {
      lastSaneTelemetryKey = telemetryKey
      recallTelemetry.recordSaneFusion({
        triggered: meta.status !== 'skipped',
        status: meta.status,
        mode: meta.mode ?? null,
        abstain: meta.mode === 'abstain_empty' || meta.mode === 'abstain_keep_top1',
        keywordLeaderProtected: Boolean(meta.keywordLeaderProtected),
        latencyMs: meta.latencyMs ?? null,
        latencyBucket: meta.latencyBucket ?? null,
        fallbackReason: meta.fallbackReason ?? null
      })
    }
  }
  // fallback 且邻域未变：清 pending，保留容器几何（不卸 ol / 不骤坍）
  const turns = conversationTurns.value
  let patched = false
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const turn = turns[i]
    if (!turn || turn.role !== 'assistant' || !turn.saneFusionPending) {
      continue
    }
    if (meta?.status === 'fallback') {
      turns[i] = {
        ...turn,
        saneFusionPending: false,
        // 不留灰块；几何由 CSS min-height 承接，避免 fallback 坍缩跳动
        sanePlaceholderCount: 0,
        saneGeometryRetain: true
      }
    } else {
      turns[i] = {
        ...applySaneFusionTurnUpdate(turn, result, (match, rank) =>
          toMatchCard(match, result.effectiveClue ?? result.clue, { rank })
        ),
        saneGeometryRetain: true
      }
    }
    patched = true
    break
  }
  if (patched) {
    conversationTurns.value = [...turns]
    void recordSaneFusionDevDecision({
      status: meta?.status ?? 'applied',
      mode: meta?.mode ?? null,
      rankedCountAfter: result.totalRankedCount,
      latencyMs: meta?.latencyMs ?? null,
      fallbackReason: meta?.fallbackReason ?? null,
      keywordLeaderProtected: Boolean(meta?.keywordLeaderProtected),
      uiPush: 'accepted'
    })
  } else {
    void recordSaneFusionDevDecision({ uiPush: 'discarded_no_pending_turn' })
  }
  // 本轮补位已消费：清守卫，后续迟到推送丢弃
  saneFusionGuardId.value = null
}

/** Gate 放行（跳过 / 自然完成）后把焦点交回 composer */
watch(showColdStartGate, (blocked, wasBlocked) => {
  if (wasBlocked && !blocked) {
    void nextTick(() => {
      clueInputRef.value?.focus()
    })
  }
})

onMounted(() => {
  sidePanelUnmounted = false
  chrome.runtime.onMessage.addListener(handleRecallVisibleProgressPush)
  chrome.runtime.onMessage.addListener(handleRecallSaneFusionUpdatePush)
  chrome.storage.onChanged.addListener(handleSidePanelStorageChanged)
  isBrowserOnline.value = readBrowserOnline()
  stopBrowserOnline = subscribeBrowserOnline(online => {
    const wasOnline = isBrowserOnline.value
    isBrowserOnline.value = online
    // 仅 false→true 跃迁 toast；初值已在订阅前读入，不会误弹
    if (!wasOnline && online) {
      showToastSuccess(t('sidepanel_back_online'))
    }
  })
  void nextTick(() => {
    // Gate 挂载时子组件先 focus；勿抢回 composer
    if (showColdStartGate.value) {
      return
    }
    clueInputRef.value?.focus()
  })
  // 暗线贡献：Side Panel 打开时按门禁检查一次（失败静默）
  void maybeUploadDualThreadSketch().catch(() => {
    // 忽略：上传失败不挡找东西
  })
  void (async () => {
    await hydratePreferredNameFromLocalSnapshot()
    await loadGreetingIdentity()
    // 鉴权 settle 后再决定是否远端拉称呼（未登录不盲发）
    void loadPreferredName()
    // pending 或失败态：挂载补触发后台匿名会话（每挂载至多一次；冷却由 provider 把关）
    if (
      (trialTokenPending.value || turnstileCaptchaRetryNeeded.value) &&
      !ensureTrialBackgroundOnce.value
    ) {
      ensureTrialBackgroundOnce.value = true
      void ensureTrialTokenBackground().catch(() => {
        // 忽略：后台触发失败不挡主路径；状态行仍可由 GET_AUTH_STATE 刷新
      })
    }
  })()
  stopWatchAuthSession = watchAuthSessionStorage(() => {
    scheduleSidePanelAuthSessionReprobe({
      clearClueUrlChipTitleCache,
      loadGreetingIdentity,
      loadPreferredName: () => {
        void loadPreferredName()
      },
      probeMemoryVault,
      refreshEmptyVaultCloudSync
    })
  })
  // 称呼信封 = 单一数据源；Settings 保存成功后问候/空态文案即时跟
  stopWatchPreferredName = watchPreferredNameStorage(name => {
    preferredName.value = name
  })
  stopWatchWebsiteAuthUi = watchWebsiteAuthUiStorage(() => {
    if (document.visibilityState !== 'visible') {
      return
    }
    // 仅刷新官网 UI 派生横幅；被动接通已退役，不再扇出 GET_AUTH_STATE
    void refreshWebsiteUiDerivedBanners()
  })
  document.addEventListener('visibilitychange', handleSidePanelVisibilityChange)
  stopGettingStartedTabOpen = subscribeGettingStartedTabOpen(() => {
    void refreshGettingStartedTabOpen()
  })
  void (async () => {
    try {
      // 语音快捷键交接优先于普通 prefill（mount 时；运行中靠 storage.onChanged）
      const voiceHandoff = await consumeVoiceRecallHandoff()
      if (voiceHandoff) {
        await applyVoiceRecallHandoff(voiceHandoff)
        return
      }
      // Getting Started / Omnibox / 选区预填：写 session 与开壳可能竞态，短窗重试
      const payload = await consumeRecallPrefillWithRetry()
      if (!payload) {
        return
      }
      applyRecallPrefillClue(payload.clue, { autoSubmit: payload.autoSubmit })
    } catch {
      // 忽略：无预填不阻塞 Side Panel
    }
  })()
  void loadFirstSaveState()
  void refreshGettingStartedTabOpen()
  void probeMemoryVault()
  void refreshBookmarkSyncSetting()
  void refreshBookmarkImportSkipped()
  void refreshPageContextDomain()
  startImportPolling()
  startColdStartPolling()
  void hydrateColdStartPostReleaseDismissed()
})

onUnmounted(() => {
  sidePanelUnmounted = true
  chrome.runtime.onMessage.removeListener(handleRecallVisibleProgressPush)
  chrome.runtime.onMessage.removeListener(handleRecallSaneFusionUpdatePush)
  chrome.storage.onChanged.removeListener(handleSidePanelStorageChanged)
  clearCaptchaRetryTimer()
  clearRecallVisibleProgressUi()
  clearColdStartPostReleaseBannerExpiry()
  void handlePanelCloseOutcome()
  recallTelemetry.clearActiveTask()
  recallRequestId += 1
  stopImportPolling()
  stopColdStartPolling()
  stopWatchAuthSession?.()
  stopWatchAuthSession = null
  stopWatchPreferredName?.()
  stopWatchPreferredName = null
  stopWatchWebsiteAuthUi?.()
  stopWatchWebsiteAuthUi = null
  document.removeEventListener('visibilitychange', handleSidePanelVisibilityChange)
  stopGettingStartedTabOpen?.()
  stopGettingStartedTabOpen = null
  detachPageContextTabListeners()
  stopBrowserOnline?.()
  stopBrowserOnline = null
})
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
        @navigate-error="handleNavigateError"
        @new-find="startNewFindSession"
      />
      <!-- DEF-16：合法容器（禁 p 包 div）；入口行定高，Portrait 异步挂载不推挤 -->
      <div class="recall-review-entry">
        <AppButton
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

      <!--
        横幅栈（容器原则）：0 横幅不挂载、不占高；有横幅按实高渲染，同屏 cap=2，
        超上限内部滚动；「更多」行仅 overflow 时挂载（非恒在空槽）。
      -->
      <div
        v-if="renderedBannerIds.length > 0"
        class="recall-banner-stack"
        data-testid="recall-banner-stack"
        :data-banner-count="renderedBannerIds.length"
      >
        <div class="recall-banner-stack__body">
          <section
            v-if="isBannerRendered('offline')"
            class="recall-website-connect recall-website-connect--offline"
            role="status"
            aria-live="polite"
            :aria-label="t('sidepanel_offline_banner_aria')"
          >
            <AppIcon class="recall-offline-icon" name="wifi_off" size="18px" aria-hidden="true" />
            <div class="recall-offline-copy">
              <p class="recall-website-connect-label">{{ t('sidepanel_offline_banner') }}</p>
              <p class="recall-offline-mode-chip">{{ t('sidepanel_offline_mode_chip') }}</p>
            </div>
          </section>

          <section
            v-if="isBannerRendered('website_mismatch')"
            class="recall-website-connect recall-website-connect--mismatch"
            role="status"
            aria-live="polite"
          >
            <p class="recall-website-connect-label">
              {{ t('sidepanel_account_website_mismatch') }}
            </p>
          </section>

          <section
            v-if="isBannerRendered('sign_out_remap') && signOutRemapNotice"
            class="recall-website-connect recall-website-connect--remap"
            role="status"
            aria-live="polite"
          >
            <AppIconButton
              class="recall-website-connect-close"
              type="button"
              :title="t('sidepanel_sign_out_remap_dismiss_aria')"
              :aria-label="t('sidepanel_sign_out_remap_dismiss_aria')"
              @click="dismissSignOutRemapNotice"
            >
              <AppIcon name="close" size="16px" />
            </AppIconButton>
            <p class="recall-website-connect-label">
              {{
                signOutRemapNotice.flushOk
                  ? t('sidepanel_sign_out_remap_flush_ok')
                  : t('sidepanel_sign_out_remap_flush_failed')
              }}
            </p>
            <AppIconButton
              v-if="!signOutRemapNotice.flushOk"
              type="button"
              class="recall-website-connect-cta"
              :disabled="signOutRemapExportBusy"
              :aria-busy="signOutRemapExportBusy ? 'true' : undefined"
              :title="
                signOutRemapExportBusy
                  ? t('settings_privacy_working')
                  : t('sidepanel_sign_out_remap_export')
              "
              :aria-label="t('sidepanel_sign_out_remap_export')"
              @click="exportAfterSignOutRemap"
            >
              <AppIcon name="download" size="18px" />
            </AppIconButton>
          </section>

          <!-- website_connect：探针 settle 后才填内容；槽本身始终在栈内 -->
          <section
            v-if="websiteConnectProbeSettled && isBannerRendered('website_connect')"
            class="recall-website-connect"
            role="status"
            aria-live="polite"
          >
            <AppIconButton
              class="recall-website-connect-close"
              type="button"
              :title="t('sidepanel_website_connect_dismiss_aria')"
              :aria-label="t('sidepanel_website_connect_dismiss_aria')"
              @click="closeWebsiteConnectBanner"
            >
              <AppIcon name="close" size="16px" />
            </AppIconButton>
            <p class="recall-website-connect-label">{{ t('sidepanel_website_connect_banner') }}</p>
            <AppButton
              type="button"
              variant="text"
              class="recall-website-connect-cta"
              :busy="websiteConnectBusy"
              :busy-label="t('sidepanel_website_connect_cta_busy')"
              :title="t('sidepanel_website_connect_cta')"
              :aria-label="t('sidepanel_website_connect_cta_aria')"
              @click="connectWebsiteSessionFromBanner"
            >
              <AppIcon name="account_circle" size="18px" />
              <span>{{ t('sidepanel_website_connect_cta') }}</span>
            </AppButton>
            <p v-if="websiteConnectError" class="recall-website-connect-error" role="alert">
              {{ websiteConnectError }}
            </p>
          </section>

          <section
            v-if="isBannerRendered('post_release')"
            class="recall-post-release"
            role="status"
            aria-live="polite"
          >
            <div class="recall-post-release-main">
              <p class="recall-post-release-label">{{ coldStartPostReleaseBannerLabel }}</p>
              <AppLinearProgress
                v-if="showColdStartEnrichmentProgressBar"
                class="recall-post-release-bar"
                :value="coldStartEnrichmentProgressRatio"
                :sheen="true"
                :aria-label="t('cold_start_post_release_progress_aria')"
              />
            </div>
            <AppIconButton
              type="button"
              class="recall-post-release-dismiss"
              :title="t('cold_start_post_release_dismiss_aria')"
              :aria-label="t('cold_start_post_release_dismiss_aria')"
              @click="dismissColdStartPostReleaseBanner"
            >
              <AppIcon name="close" size="16px" />
            </AppIconButton>
          </section>
        </div>

        <!-- 「更多」行：仅有 overflow 时挂载；0 overflow 不占高 -->
        <div
          v-if="showBannerMoreRow"
          class="recall-banner-more-slot"
          data-testid="recall-banner-more-slot"
        >
          <button
            type="button"
            class="recall-banner-more"
            :title="t('sidepanel_banner_more_hints', String(bannerOverflowCount))"
            :aria-label="t('sidepanel_banner_more_hints', String(bannerOverflowCount))"
            @click="expandBannerStack"
          >
            <AppIcon name="chevrons_down" size="14px" aria-hidden="true" />
            <span>{{ t('sidepanel_banner_more_hints', String(bannerOverflowCount)) }}</span>
          </button>
        </div>
      </div>
    </header>

    <div class="recall-scroll-region">
      <div
        ref="recallBodyRef"
        class="recall-body"
        :class="{ 'recall-body--empty': conversationTurns.length === 0 }"
        @scroll="recallShellScrollListener"
      >
        <section v-if="conversationTurns.length === 0" class="recall-empty" aria-live="polite">
          <!-- 问候槽单行定高（36.4px）：unknown 不猜业务文案；ready 填充，称呼变更不折行 -->
          <div class="recall-greeting-slot">
            <p v-if="vaultState === 'ready' && !firstSaveGuidanceMode" class="recall-greeting">
              {{ idleGreeting }}
            </p>
            <p
              v-else-if="vaultState === 'unknown'"
              class="ui-visually-hidden recall-visually-hidden"
              role="status"
            >
              {{ t('popup_vault_unknown_title') }}
            </p>
          </div>
          <div class="recall-empty-main">
            <!-- AUD-14：空态迁 AppEmptyState；问候槽仍在上方独立定高 -->
            <AppEmptyState
              v-if="vaultState === 'error'"
              icon="triangle_alert"
              :title="t('popup_vault_probe_failed_title')"
              :description="t('popup_vault_probe_failed_body')"
            >
              <template #action>
                <AppIconButton
                  type="button"
                  :title="t('action_retry')"
                  :aria-label="t('action_retry')"
                  @click="probeMemoryVault"
                >
                  <AppIcon name="refresh" size="18px" />
                </AppIconButton>
              </template>
            </AppEmptyState>
            <!-- unknown：同几何占位，禁止猜欢迎语 / 提前挂 CTA -->
            <AppEmptyState
              v-else-if="vaultState === 'unknown'"
              class="recall-empty--vault-pending"
              icon="inbox"
              title=""
              role="status"
            >
              <template #description>
                <div class="recall-empty-copy recall-empty-copy--pending" aria-hidden="true" />
              </template>
            </AppEmptyState>
            <AppEmptyState v-else icon="inbox" :title="idleEmptyDisplay.title">
              <template #description>
                <!-- AUD-15：内联链不得嵌在 p 内 → div -->
                <div class="recall-empty-copy">
                  <template
                    v-if="
                      !idleEmptyDisplay.suppressBookmarkCta &&
                      idleEmptyDisplay.bodySegments &&
                      idleEmptyDisplay.bodySegments.length > 0
                    "
                  >
                    <template v-for="(segment, segmentIndex) in idleEmptyDisplay.bodySegments">
                      <button
                        v-if="segment.kind === 'open_bookmark_sync_settings'"
                        :key="`bookmark-${segmentIndex}`"
                        type="button"
                        class="recall-empty-inline-link ui-focus-ring--radius-2px"
                        :title="t('popup_empty_import_bookmarks_aria')"
                        :aria-label="t('popup_empty_import_bookmarks_aria')"
                        @click="handleOpenBookmarkIngestSettings"
                      >
                        {{ segment.text }}
                      </button>
                      <button
                        v-else-if="segment.kind === 'open_ai_settings'"
                        :key="`ai-${segmentIndex}`"
                        type="button"
                        class="recall-empty-inline-link ui-focus-ring--radius-2px"
                        :title="segment.text"
                        :aria-label="segment.text"
                        @click="handleOpenAiSettings"
                      >
                        {{ segment.text }}
                      </button>
                      <button
                        v-else-if="segment.kind === 'open_account_settings'"
                        :key="`account-${segmentIndex}`"
                        type="button"
                        class="recall-empty-inline-link ui-focus-ring--radius-2px"
                        :title="segment.text"
                        :aria-label="segment.text"
                        @click="handleOpenAccountSettings"
                      >
                        {{ segment.text }}
                      </button>
                      <button
                        v-else-if="segment.kind === 'open_help_settings'"
                        :key="`help-${segmentIndex}`"
                        type="button"
                        class="recall-empty-inline-link ui-focus-ring--radius-2px"
                        :title="segment.text"
                        :aria-label="segment.text"
                        @click="handleOpenHelpSettings"
                      >
                        {{ segment.text }}
                      </button>
                      <span v-else :key="`text-${segmentIndex}`">{{ segment.text }}</span>
                    </template>
                  </template>
                  <template v-else>{{ idleEmptyDisplay.body }}</template>
                </div>
                <AppLinearProgress
                  v-if="idleEmptyDisplay.showProgressBar && idleEmptyDisplay.progressRatio !== null"
                  class="recall-empty-cloud-pull-bar"
                  :value="idleEmptyDisplay.progressRatio"
                  :sheen="true"
                  :aria-label="idleEmptyDisplay.title"
                />
                <AppSpinner
                  v-else-if="idleEmptyDisplay.showSpinner"
                  class="recall-empty-cloud-pull-spinner"
                  size="var(--text-title)"
                  :aria-label="idleEmptyDisplay.title"
                />
                <p
                  v-if="showCloudFailureInEmpty"
                  class="recall-empty-cloud-status recall-empty-cloud-status--failed"
                  role="status"
                >
                  {{ t(cloudPrepFailedCopyKey) }}
                </p>
              </template>
              <template
                v-if="
                  idleEmptyDisplay.showRetry ||
                  (!idleEmptyDisplay.suppressBookmarkCta && showEmptyImportCta) ||
                  (!idleEmptyDisplay.suppressBookmarkCta && showEmptyBookmarkSettingsCta)
                "
                #action
              >
                <AppIconButton
                  v-if="idleEmptyDisplay.showRetry"
                  type="button"
                  :disabled="cloudPullRetryBusy"
                  :title="t('action_retry')"
                  :aria-label="t('action_retry')"
                  @click="retryCloudPull"
                >
                  <AppIcon name="refresh" size="18px" />
                </AppIconButton>
                <AppButton
                  v-else-if="showEmptyImportCta"
                  type="button"
                  variant="tonal"
                  :title="t('popup_empty_import_bookmarks')"
                  :aria-label="t('popup_empty_import_bookmarks')"
                  @click="handleOpenBookmarkIngestSettings"
                >
                  {{ t('popup_empty_import_bookmarks') }}
                </AppButton>
                <AppButton
                  v-else
                  type="button"
                  variant="tonal"
                  :title="t('popup_open_bookmark_settings')"
                  :aria-label="t('popup_open_bookmark_settings')"
                  @click="handleOpenBookmarkIngestSettings"
                >
                  <AppIcon name="bookmark" size="18px" />
                  <span>{{ t('popup_open_bookmark_settings') }}</span>
                </AppButton>
              </template>
            </AppEmptyState>
          </div>
        </section>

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
          @open-vault="handleOpenVaultFromMiss"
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

      <!-- ChatGPT 式浮底：叠在会话滚动之上；半透明壳下可隐约看见内容 -->
      <div class="recall-float-dock">
        <div
          v-if="showOutcomeExitStrip"
          class="recall-outcome-exit"
          role="group"
          :aria-label="outcomeExitPromptText"
        >
          <div class="recall-outcome-exit__header">
            <p class="recall-outcome-exit__prompt">
              {{ outcomeExitPromptText }}
            </p>
            <AppIconButton
              type="button"
              :title="t('popup_outcome_exit_close')"
              :aria-label="t('popup_outcome_exit_close')"
              @click="handleOutcomeExitSkip"
            >
              <AppIcon name="close" size="16px" />
            </AppIconButton>
          </div>
          <div
            v-if="showOutcomeExitPickList"
            class="recall-outcome-exit__picks"
            role="listbox"
            :aria-label="t('popup_outcome_exit_pick_prompt')"
            @keydown="handleOutcomeExitPicksKeyDown"
          >
            <button
              v-for="(candidate, index) in outcomeExitDisplayCandidates"
              :key="candidate.id"
              type="button"
              class="recall-outcome-exit__pick list-selection-item"
              :class="{ 'list-selection-item--selected': selectedExitFoundId === candidate.id }"
              role="option"
              :aria-selected="selectedExitFoundId === candidate.id"
              :tabindex="index === outcomeExitTabbableIndex ? 0 : -1"
              @click="selectedExitFoundId = candidate.id"
            >
              {{ candidate.title }}
            </button>
          </div>
          <AppButtonGroup class="recall-outcome-exit__actions">
            <AppButton
              type="button"
              variant="filled"
              @click="
                handleOutcomeExitFound(
                  showOutcomeExitPickList
                    ? (selectedExitFoundId ?? undefined)
                    : outcomeExitDisplayCandidates.length === 1
                      ? outcomeExitDisplayCandidates[0]?.id
                      : undefined
                )
              "
            >
              {{ t('popup_outcome_exit_found') }}
            </AppButton>
            <AppButton type="button" variant="outlined" @click="handleOutcomeExitNone">
              {{ t('popup_outcome_exit_none') }}
            </AppButton>
            <AppButton type="button" variant="text" @click="handleOutcomeExitSkip">
              {{ t('popup_outcome_exit_skip') }}
            </AppButton>
          </AppButtonGroup>
        </div>

        <div
          v-if="showThreadPivotStrip"
          class="recall-thread-pivot"
          role="group"
          :aria-label="
            threadFindTitleDisplay
              ? t('popup_thread_pivot_prompt', threadFindTitle || '')
              : t('popup_thread_pivot_prompt_no_title')
          "
        >
          <p class="recall-thread-pivot__prompt">
            {{
              threadFindTitleDisplay
                ? t('popup_thread_pivot_prompt', threadFindTitleDisplay)
                : t('popup_thread_pivot_prompt_no_title')
            }}
          </p>
          <pre v-if="pendingPivotClue" class="recall-thread-pivot__pending">{{
            pendingPivotClue
          }}</pre>
          <AppButtonGroup class="recall-thread-pivot__actions">
            <AppButton type="button" variant="filled" @click="handleThreadPivotContinue">
              {{ t('popup_thread_pivot_continue') }}
            </AppButton>
            <AppButton type="button" variant="outlined" @click="handleThreadPivotNew">
              {{ t('popup_thread_pivot_new') }}
            </AppButton>
            <AppButton type="button" variant="outlined" @click="handleThreadPivotEdit">
              {{ t('popup_thread_pivot_edit') }}
            </AppButton>
            <AppButton type="button" variant="text" @click="handleThreadPivotDismiss">
              {{ t('popup_thread_pivot_dismiss') }}
            </AppButton>
          </AppButtonGroup>
        </div>

        <div class="recall-bottom-chrome">
          <!-- 离线 composer 提示：在线不挂载（容器原则）；离线才占高，dock clearance 由 RO 实测 -->
          <p
            v-if="showOfflineBanner"
            class="recall-offline-composer-hint"
            role="status"
            data-testid="recall-offline-composer-hint-slot"
          >
            {{ t('sidepanel_offline_composer_hint') }}
          </p>
          <div class="recall-composer-dock">
            <RecallComposer
              ref="clueInputRef"
              v-model="clue"
              :ariaLabel="t('popup_clue_input_aria')"
              :placeholder="composerPlaceholder"
              :sendLabel="t('popup_submit')"
              :voiceStartLabel="t('sidepanel_voice_start')"
              :voiceStopLabel="t('sidepanel_voice_stop')"
              :voiceUnavailableLabel="t('sidepanel_voice_unavailable')"
              :prominent="isComposerProminent"
              :autoSubmitOnSilence="voiceDictationAutoSubmit"
              @send="handleSendTurn"
              @voice-auto-flags-clear="clearVoiceRecallAutoFlags"
            >
              <template #leading>
                <RecallPageContextControls
                  :domain="pageContextDomain"
                  :mode="pageContextMode"
                  :source-scope="recallSourceScope"
                  :expanded="pageContextExpanded"
                  :toggle-label="t('sidepanel_recall_settings_toggle')"
                  :dismiss-label="t('sidepanel_recall_settings_dismiss')"
                  :context-group-label="t('sidepanel_page_context_group')"
                  :source-group-label="t('sidepanel_recall_source_group')"
                  :none-label="t('sidepanel_page_context_none')"
                  :combine-label="t('sidepanel_page_context_combine')"
                  :combine-hint="t('sidepanel_page_context_combine_hint')"
                  :only-site-label="t('sidepanel_page_context_only_site')"
                  :only-site-hint="t('sidepanel_page_context_only_site_hint')"
                  :no-site-hint="t('sidepanel_page_context_no_site_hint')"
                  :source-all-label="t('sidepanel_recall_source_all')"
                  :source-all-hint="t('sidepanel_recall_source_all_hint')"
                  :source-excerpts-label="t('sidepanel_recall_source_excerpts')"
                  :source-excerpts-hint="t('sidepanel_recall_source_excerpts_hint')"
                  :source-bookmarks-label="t('sidepanel_recall_source_bookmarks')"
                  :source-bookmarks-hint="t('sidepanel_recall_source_bookmarks_hint')"
                  @update:expanded="handlePageContextExpanded"
                  @update:mode="pageContextMode = $event"
                  @update:source-scope="recallSourceScope = $event"
                />
              </template>
            </RecallComposer>
          </div>
        </div>
      </div>
    </div>
  </main>
</template>

<style scoped>
@keyframes recall-greeting-in {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .recall-greeting {
    animation: none;
  }
}

:global(html),
:global(body) {
  width: 100%;
  max-width: 100%;
  height: 100%;
  max-height: 100%;
  margin: 0;

  /* Edge Side Panel：禁止文档被 focus/textarea 长高滚出视口（整页下移） */
  overflow: hidden;
  overflow-anchor: none;
  overscroll-behavior: none;
}

:global(:where(#app)) {
  height: 100%;
  max-height: 100%;
  overflow: hidden;
}

.recall-shell {
  position: relative;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  height: 100%;
  min-height: 0;
  max-height: 100%;

  /* 底边距交给浮底 dock；左右 gutter 对称（身份胶囊不再贴边出血） */
  padding: var(--space-sm) var(--space-md) 0;
  color: var(--on-surface);
  background: var(--surface);
  overflow: hidden;
  overflow-anchor: none;
}

/* 浮在会话滚动之上；四周留白。勿在壳外再铺实色/渐变遮罩——半透明只在 composer 壳上。 */
.recall-float-dock {
  /* 会话底垫 / AppScrollJump 避让吃 anchor-size(--recall-float-dock height) */
  anchor-name: --recall-float-dock;

  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: calc(var(--z-base) + 3);
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  box-sizing: border-box;

  /* 与 shell 左右 gutter 对齐后再略内收，滚动条可贴面板右缘 */
  padding: 0 calc(var(--space-md) + var(--space-xs)) var(--space-md);
  pointer-events: none;
}

.recall-float-dock > * {
  pointer-events: auto;
}

/*
 * 底栏 chrome：composer 壳定高承接空/输入/听写；outcome/pivot/离线 hint 按需叠加以上，
 * 不卸挂 composer。min-height = 壳 chrome（与 --recall-composer-chrome-min 同算式）。
 */
.recall-bottom-chrome {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  gap: var(--space-sm);
  min-width: 0;
  min-height: calc(var(--space-sm) + var(--space-xs) + 22px + var(--space-2xs) + 36px);
}

.recall-outcome-exit {
  display: grid;
  flex-shrink: 0;
  gap: var(--space-xs);
  margin: 0;
  padding: var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--surface-chrome) 88%, transparent);
  backdrop-filter: blur(10px);
}

.recall-outcome-exit__header {
  display: flex;
  align-items: flex-start;
  gap: var(--space-xs);
  min-width: 0;
}

.recall-outcome-exit__header .recall-outcome-exit__prompt {
  flex: 1 1 auto;
  min-width: 0;
}

.recall-outcome-exit__picks {
  display: grid;
  gap: var(--space-2xs);
  min-width: 0;
}

.recall-outcome-exit__pick {
  box-sizing: border-box;
  width: 100%;
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  font-family: inherit;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  text-align: left;
  color: var(--on-surface);
  background: color-mix(in srgb, var(--on-surface) 3%, transparent);
  cursor: pointer;
  overflow-wrap: anywhere;
}

.recall-outcome-exit__pick.list-selection-item--selected {
  border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
  background: var(--list-selection-fill);
}

/* 焦点 outline：list-selection-item */

.recall-thread-pivot {
  display: grid;
  flex-shrink: 0;
  gap: var(--space-xs);
  margin: 0;
  padding: var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--surface-card) 88%, transparent);
  backdrop-filter: blur(10px);
}

.recall-thread-pivot__prompt {
  min-width: 0;
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface);
  overflow-wrap: anywhere;
}

.recall-thread-pivot__pending {
  box-sizing: border-box;
  max-height: 7.2em;
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  font-family: inherit;
  font-size: var(--text-caption);
  line-height: var(--leading-relaxed);
  white-space: pre-wrap;
  color: var(--on-surface-muted);
  background: color-mix(in srgb, var(--on-surface) 4%, transparent);
  overflow: auto;
  overscroll-behavior: contain;
  overflow-wrap: anywhere;
}

.recall-outcome-exit__prompt {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface);
}

.recall-header {
  flex-shrink: 0;
  min-width: 0;
  margin-bottom: var(--space-xs);
}

.recall-review-entry {
  /* 次行 text 钮 meta 密度（--app-button-text-*，禁 :deep） */
  --app-button-text-min-height: 32px;
  --app-button-text-padding: 0 var(--space-2xs);
  --app-button-text-font-size: var(--text-meta);

  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 var(--space-2xs);

  /* DEF-16：入口行定高（对齐 text 钮 32px），Portrait 异步挂载不推标题下内容 */
  min-height: 32px;
  margin: 0;
}

/*
 * 顶栏工具行收紧：图标间距压到 0（热区仍 40×40 叠边）；
 * 经 --app-page-header-nav-gap（tools column-gap 与组件默认同值，旧 :deep 已删）。
 */
.recall-header-top {
  --app-page-header-nav-gap: 0;

  margin-bottom: 0;
}

/* 页头 icon 跟 AppIconButton 默认 accent（批 V6；勿再盖中性色） */

/**
 * 横幅栈（容器原则）：0 横幅不挂载；有横幅按实高，同屏 cap 2。
 * 行高按含 CTA 按钮的实高 62px（禁止 caption 单行 42.8 级错误预算）。
 */
.recall-banner-stack {
  --recall-banner-row-height: 62px;
  --recall-banner-more-height: calc(
    (var(--space-2xs) * 2) + (var(--text-caption) * var(--leading-snug))
  );

  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  max-height: calc(
    (var(--recall-banner-row-height) * 2) + var(--space-xs) + var(--recall-banner-more-height)
  );
  margin-top: var(--space-xs);
  overflow: hidden;
}

.recall-banner-stack__body {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  gap: var(--space-xs);
  min-height: 0;
  overflow: hidden auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable both-edges;
}

.recall-banner-more-slot {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  box-sizing: border-box;
  min-height: var(--recall-banner-more-height);
}

.recall-website-connect {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-sm);
  margin-top: 0;
  margin-bottom: 0;
  padding: var(--space-sm) var(--space-xl) var(--space-sm) var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-card);
}

/* 断网薄适配条（ADR-021）：本机提示加强；非故障红、非整壳换肤、非离线产品；中性底不跟 Accent */
.recall-website-connect--offline {
  align-items: flex-start;
  padding-right: var(--space-sm);
  border-color: var(--border-strong);
  background: var(--surface-raised);
}

.recall-offline-icon {
  flex: 0 0 auto;
  margin-top: 1px;

  /* 状态提示 icon 仍走 accent（非 danger/warning 语义色；批 V6） */
  color: var(--accent);
}

.recall-offline-copy {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  gap: var(--space-3xs);
  min-width: 0;
}

.recall-website-connect--offline .recall-website-connect-label {
  white-space: normal;
  color: var(--on-surface);
  overflow: visible;
  text-overflow: unset;
}

.recall-offline-mode-chip {
  margin: 0;
  font-size: var(--text-caption);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-tight);
  letter-spacing: 0.01em;
  color: var(--on-surface-muted);
}

.recall-offline-composer-hint {
  flex-shrink: 0;
  box-sizing: border-box;
  margin: 0 var(--space-2xs);
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

/* 横幅折叠：更多提示（不计入同屏 2 条上限） */
.recall-banner-more {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2xs);
  width: 100%;
  margin: 0;
  padding: var(--space-2xs) var(--space-sm);
  border: none;
  border-radius: var(--radius-sm);
  font: inherit;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  text-align: left;
  color: var(--on-surface-muted);
  background: transparent;
  cursor: pointer;
}

.recall-banner-more:hover {
  color: var(--on-surface);
  background: color-mix(in srgb, var(--on-surface) 6%, transparent);
}

.recall-banner-more:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
  color: var(--on-surface);
  background: color-mix(in srgb, var(--on-surface) 6%, transparent);
}

.recall-composer-dock {
  position: relative;
  z-index: calc(var(--z-base) + 2);
  flex-shrink: 0;
  /* 与 shell --recall-composer-chrome-min 同算式：态切换只填充，不把 dock 顶缘顶走 */
  min-height: calc(var(--space-sm) + var(--space-xs) + 22px + var(--space-2xs) + 36px);
}

/*
 * 底栏 chrome 的 gap 已管纵向节奏；去掉 composer 内额外上边距避免叠距。
 * .recall-form 在 RecallComposer 根上 → 子根可无 :deep 命中。
 */
.recall-bottom-chrome .recall-composer-dock .recall-form {
  margin-top: 0;
  padding-top: 0;
}

.recall-website-connect-label {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  white-space: nowrap;
  color: var(--on-surface-muted);
  overflow: hidden;
  text-overflow: ellipsis;
}

.recall-website-connect-cta {
  flex: 0 0 auto;
  margin: 0;
}

.recall-website-connect-error {
  flex: 1 1 100%;
  margin: 0;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--danger);
}

.recall-website-connect-close {
  position: absolute;
  top: var(--space-3xs);
  right: var(--space-3xs);
  width: 28px;
  height: 28px;
}

.recall-post-release {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--space-sm);
  margin-top: 0;
  margin-bottom: 0;
  padding: var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-card);
}

.recall-post-release-main {
  display: grid;
  flex: 1 1 auto;
  gap: var(--space-2xs);
  min-width: 0;
}

.recall-post-release-label {
  min-width: 0;
  margin: 0;
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
  overflow-wrap: anywhere;
  text-wrap: pretty;
}

.recall-post-release-bar {
  max-width: 100%;
}

.recall-post-release-dismiss {
  flex: 0 0 auto;
  margin: -2px 0 0;
}

/* 会话滚动区铺满；左右负边距让滚动条贴面板右缘；浮底 composer 叠在上方。 */
.recall-scroll-region {
  /*
   * 浮底间隙：CSS anchor-size（无 RO）；fallback 96px = 在线常态理论总高下限。
   */
  --recall-dock-clearance: max(96px, calc(anchor-size(--recall-float-dock height, 84px) + 12px));

  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  margin-right: calc(-1 * var(--space-md));
  margin-left: calc(-1 * var(--space-md));
}

.recall-body {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  min-width: 0;
  min-height: 0;
  padding-right: var(--space-md);
  padding-bottom: var(--recall-dock-clearance);
  padding-left: var(--space-md);
  overflow: hidden auto;
  /*
   * 六轮：允许子树锚定（默认 auto）。
   * 定高 ol 自带 overflow-anchor:none；三槽 data-cls-chrome-anchor + auto 承接释放收敛，
   * 禁再整树 none（否则子锚失效，释放时三槽 CLS 回退）。
   */
  overscroll-behavior: contain;
  scroll-behavior: smooth;
  /* both-edges：与等宽 padding 叠加后左右视觉间距仍相等 */
  scrollbar-gutter: stable both-edges;
}

@media (prefers-reduced-motion: reduce) {
  .recall-body {
    scroll-behavior: auto;
  }
}

.recall-body--empty {
  padding-bottom: max(var(--recall-dock-clearance), var(--space-md));
}

.recall-empty {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  gap: var(--space-md);
  width: 100%;
  min-height: 0;
  padding: var(--space-2xs) var(--space-2xs) var(--space-md);
  text-align: left;
  background: transparent;
}

/*
 * 问候单行定高：text-display × leading-tight = 36.4px；
 * 称呼长短只改字面（ellipsis），盒高恒等。
 */
.recall-greeting-slot {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  box-sizing: border-box;
  height: calc(var(--text-display) * var(--leading-tight));
  min-height: calc(var(--text-display) * var(--leading-tight));
  max-height: calc(var(--text-display) * var(--leading-tight));
  padding: 0;
}

.recall-greeting {
  width: 100%;
  max-width: 100%;
  height: calc(var(--text-display) * var(--leading-tight));
  margin: 0;
  font-size: var(--text-display);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-tight);
  letter-spacing: -0.03em;
  white-space: nowrap;
  color: var(--on-surface);
  animation: recall-greeting-in var(--motion-duration-medium) var(--motion-easing-emphasized) both;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* unknown 库态：与 AppEmptyState 标题行同几何（--app-empty-state-title-min-height） */
.recall-empty--vault-pending {
  --app-empty-state-title-min-height: calc(var(--text-body) * var(--leading-snug));
}

.recall-empty-copy--pending {
  min-height: calc(var(--text-meta) * var(--leading-relaxed) * 2);
}

.recall-empty-main {
  display: grid;
  flex: 1 1 auto;
  justify-items: start;
  flex-shrink: 0;
  gap: var(--space-xs);
  width: 100%;
  max-width: 44ch;
}

.recall-empty-copy {
  max-width: 32ch;
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
  text-wrap: pretty;
}

.recall-empty-cloud-status {
  display: grid;
  gap: var(--space-2xs);
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

.recall-empty-cloud-status--failed {
  color: var(--on-surface);
}

.recall-empty-inline-link {
  display: inline;
  margin: 0;
  padding: 0;
  border: none;
  font-family: inherit;
  line-height: inherit;
  text-decoration: underline;
  color: var(--accent);
  background: none;
  cursor: pointer;
  text-underline-offset: 0.12em;
}

.recall-empty-inline-link:hover,
.recall-empty-inline-link:focus-visible {
  outline: none;
  opacity: 0.85;
}

/*
 * Side Panel：随侧栏宽度伸缩；竖向占满可视高度以承载持续对话。
 * 勿再锁 360px（那是旧 Action Popup 约束）。
 */
</style>
