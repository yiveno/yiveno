<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  markAccumulatedForDialogState,
  toCloneableAccumulated
} from '@/pages/sidepanel/cloneable-recall-dialog-accumulated'
import AppButton from '@/infrastructure/ui/AppButton.vue'
import AppIconButton from '@/infrastructure/ui/AppIconButton.vue'
import AppLinearProgress from '@/infrastructure/ui/AppLinearProgress.vue'
import AppIcon from '@/infrastructure/ui/icons/AppIcon.vue'

import { resolveCloudPreparationStatus } from '@/core/identity/anonymous-captcha-retry'
import { ANONYMOUS_CAPTCHA_STATE_STORAGE_KEY } from '@/core/identity/pending-anonymous-session'
import { isWebsiteAccountMismatch } from '@/core/identity/website-account-mismatch'
import { watchAuthSessionStorage } from '@/infrastructure/auth/watch-auth-session-storage'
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
import { parseRecallVisibleProgressMessage } from '@/core/messaging/ui-messages'
import { tChromeBookmarkImportError, tRecallError } from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import { commitRecallOutcome } from '@/application/recall/commit-recall-outcome'
import { generatePortraitClusters } from '@/application/portrait/generate-portrait-clusters'
import { generatePortraitNarrative } from '@/application/portrait/generate-portrait-narrative'
import {
  collectPendingItemsFromPortraitSummary,
  replacePortraitSummaryClusters,
  type PortraitSummary
} from '@/core/portrait/build-portrait-summary'
import {
  applyPortraitApproveClusterToView,
  applyPortraitApproveToView,
  applyPortraitDeclineClusterToView,
  applyPortraitDeclineToView,
  buildPortraitSummaryViewModel,
  type PortraitSummaryViewModel
} from '@/core/portrait/render-portrait-summary'
import { getEffectiveUiLocale } from '@/infrastructure/i18n/t'
import {
  authConnectWebsite,
  cancelRecall,
  exportLocalMemory,
  fetchAuthState,
  getRecallPageContext,
  maybeUploadDualThreadSketch,
  portraitApproveFact,
  portraitDeclineFact,
  probeWebsiteSignedIn,
  recallWithClue,
  retryAnonymousCaptcha,
  ensureAnonymousSessionBackground
} from '@/infrastructure/messaging/background-client'
import {
  clearSignOutRemapNotice,
  readSignOutRemapNotice,
  type SignOutRemapNotice
} from '@/infrastructure/storage/sign-out-remap-notice-storage'
import {
  consumeRecallPrefillWithRetry,
  markFirstRecallOpenDone
} from '@/infrastructure/storage/first-recall-onboarding-storage'
import {
  consumeVoiceRecallHandoff,
  VOICE_RECALL_HANDOFF_SESSION_KEY,
  type VoiceRecallHandoffPayload
} from '@/infrastructure/storage/voice-recall-handoff-storage'
import { pickVoiceRecallOpenCandidate } from '@/application/recall/voice-recall-open'
import type { RecallResult } from '@/core/recall/recall-result'
import { openExtensionReviewPage } from '@/infrastructure/browser/extension-pages'
import { readBrowserOnline, subscribeBrowserOnline } from '@/infrastructure/browser/browser-online'
import { subscribeActiveTabNavigation } from '@/infrastructure/browser/subscribe-active-tab-navigation'
import AppPageHeader from '@/infrastructure/ui/AppPageHeader.vue'
import DetailExportBar from '@/infrastructure/ui/DetailExportBar.vue'
import DetailExportBarDock from '@/infrastructure/ui/DetailExportBarDock.vue'
import AppToastHost from '@/infrastructure/ui/AppToastHost.vue'
import { useAppToast } from '@/infrastructure/ui/use-app-toast'
import LoginMigrationDialog from '@/pages/shared/LoginMigrationDialog.vue'
import {
  resolveSidepanelBannerStack,
  shouldShowCloudCheckBanner,
  splitSidepanelBannerStack,
  type SidepanelBannerId
} from '@/pages/sidepanel/sidepanel-banner-stack'
import { useLoginMigrationDialog } from '@/pages/shared/use-login-migration-dialog'
import RecallConversation from '@/pages/sidepanel/components/RecallConversation.vue'
import RecallComposer from '@/pages/sidepanel/components/RecallComposer.vue'
import RecallPageContextControls from '@/pages/sidepanel/components/RecallPageContextControls.vue'
import ColdStartGate from '@/pages/sidepanel/components/ColdStartGate.vue'
import type { PageContextMode } from '@/core/recall/page-context-mode'
import type { RecallSourceScope } from '@/core/recall/recall-source-scope'
import { createAssistantTurn } from '@/pages/sidepanel/build-assistant-turn'
import type { ConversationTurn, AssistantTurn } from '@/pages/sidepanel/recall-conversation-types'
import { useRecallShellScroll } from '@/pages/sidepanel/use-recall-shell-scroll'
import type { RecallDialogState } from '@/core/recall/merge-recall-dialog-turn'
import { shouldOfferRecallOutcomeExitPrompt } from '@/application/recall/commit-recall-outcome'
import { createRecallTelemetryRecorder } from '@/infrastructure/analytics/recall-telemetry-recorder'
import { bucketSemanticNoteScore } from '@/core/recall/semantic-note-score-bucket'
import { useRecallVisibleProgress } from '@/pages/sidepanel/use-recall-visible-progress'
import { useSidepanelColdStart } from '@/pages/sidepanel/use-sidepanel-cold-start'
import { useRecallOutcomeSession } from '@/pages/sidepanel/use-recall-outcome-session'
import { useDetailExport } from '@/pages/sidepanel/use-detail-export'
import { useRecallResultCards } from '@/pages/sidepanel/use-recall-result-cards'
import { resolveWebsiteConnectFailedMessageKey } from '@/pages/sidepanel/resolve-website-connect-failed-copy'
import {
  formatRankedReplyText,
  resolveUnderstandingEchoChips,
  resolveListReplyText,
  toMatchCard
} from '@/pages/sidepanel/recall-result-card-helpers'

defineOptions({ name: 'SidePanelPage' })

const {
  dismissDeleteAfterExport,
  dismissLoginMigration,
  loginMigrationBookmarkCount,
  loginMigrationDeleteAfterExportOpen,
  loginMigrationError,
  loginMigrationExcerptCount,
  loginMigrationLoading,
  loginMigrationOpen,
  refreshLoginMigrationGate,
  runLoginMigrationDelete,
  runLoginMigrationExport,
  runLoginMigrationImport
} = useLoginMigrationDialog()

const clue = ref('')
const clueInputRef = ref<InstanceType<typeof RecallComposer> | null>(null)
/** 语音快捷键面板 fallback：静默停后自动提交 */
const voiceDictationAutoSubmit = ref(false)
/** 语音快捷键面板 fallback：结果过门则自动新开标签 */
const voiceOpenAutoOpenAfterResult = ref(false)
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
  enqueueMissingVisibleProgressStages,
  finishRecallVisibleProgressUi,
  snapshotWaitProgress,
  recordVisibleProgressWaitAbandoned
} = useRecallVisibleProgress({
  isRecallRefreshing,
  recordWaitAbandoned: input => {
    recallTelemetry.recordWaitAbandoned(input)
  }
})

/** 官网已登录 → 是否同步连到本扩展 */
const showWebsiteConnectBanner = ref(false)
const websiteConnectBusy = ref(false)
/** Connect 失败/超时短提示（成功则条消失）。 */
const websiteConnectError = ref('')
/** Turnstile 失败 → 云端验证横幅（仅 failed，不含 pending） */
const anonymousCaptchaRetryNeeded = ref(false)
/** 未登录且尚无匿名会话（懒创建 pending） */
const anonymousSessionPending = ref(false)
/** 本挂载周期至多补触发一次后台匿名会话 */
const ensureAnonymousBackgroundOnce = ref(false)
const cloudCheckBusy = ref(false)
const cloudCheckError = ref('')
/** invalid 退登后：全量回迁提示（flush 成败分文案） */
const signOutRemapNotice = ref<SignOutRemapNotice | null>(null)
const signOutRemapExportBusy = ref(false)
/** 扩展已登录且官网 UI 桥为另一账号 */
const showWebsiteAccountMismatch = ref(false)
/** 壳级断网薄适配（ADR-021）：本机库可读、云端理解不可用（不可 dismiss；恢复在线自动隐） */
const isBrowserOnline = ref(readBrowserOnline())
const showOfflineBanner = computed(() => !isBrowserOnline.value)
/** header 横幅「更多提示」是否已展开（会话级）。 */
const bannerStackExpanded = ref(false)
const { error: showToastError, success: showToastSuccess } = useAppToast()
const lastSentClue = ref('')
/** 登录展示名；未登录或无名则空，问候退化为仅时段。 */
const accountDisplayName = ref('')
/** 扩展绑定账号 id（对照官网 UI 桥） */
const extensionAccountId = ref<string | null>(null)
/** 扩展当前是否匿名占位（异账号提示豁免） */
const extensionIsAnonymous = ref(false)

/** handleSendTurn 定义前占位；定义后改写，供预填自动提交。 */
let autoSubmitPrefillClue: (clueText: string) => void = () => {}

const {
  libraryState,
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
  importState,
  bookmarkImportDecision,
  coldStartImportStepState,
  bookmarkImportActionBusy,
  bookmarkImportActionError,
  agreeBookmarkImport,
  skipBookmarkImport,
  signedIn,
  aiFeaturesEnabled,
  unsyncedBookmarkCount,
  firstSaveGuidanceMode,
  gettingStartedTabOpen,
  idleEmptyCopy,
  showEmptyImportCta,
  showEmptyBookmarkSettingsCta,
  showFirstSaveHelpCta,
  idleGreeting,
  applyRecallPrefillClue,
  handleRecallPrefillStorageChanged,
  handleLibraryMembershipStorageChanged,
  loadFirstSaveState,
  refreshGettingStartedTabOpen,
  handleOpenBookmarkIngestSettings,
  handleOpenHelpSettings,
  dismissFirstDataEncouragement,
  handleOpenBehaviorImportSettings,
  handleOpenAiSettings,
  handleOpenAccountSettings,
  probeMemoryLibrary,
  refreshBookmarkIngestSetting,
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
  accountDisplayName,
  onAutoSubmitPrefill: clueText => {
    autoSubmitPrefillClue(clueText)
  }
})

/** 准备阶段云端验证状态行 */
const cloudPreparationStatus = computed(() =>
  resolveCloudPreparationStatus({
    signedIn: signedIn.value,
    anonymousSessionPending: anonymousSessionPending.value,
    anonymousCaptchaRetryNeeded: anonymousCaptchaRetryNeeded.value
  })
)
/** 门禁未挡 + 库未就绪时在首存空态展示 preparing/failed */
const showCloudPrepInEmpty = computed(() => {
  if (showColdStartGate.value || libraryState.value === 'ready') {
    return false
  }
  const status = cloudPreparationStatus.value
  return status === 'preparing' || status === 'failed'
})

/** header 横幅：按优先级有序；同屏最多 2 条，其余进展开行。 */
const activeBannerStack = computed(() =>
  resolveSidepanelBannerStack({
    offline: showOfflineBanner.value,
    website_mismatch: showWebsiteAccountMismatch.value,
    sign_out_remap: Boolean(signOutRemapNotice.value),
    website_connect: showWebsiteConnectBanner.value,
    // 准备阶段（库未就绪 / 冷启动门禁）抑制 cloud_check，避免与首存引导抢注意力
    cloud_check: shouldShowCloudCheckBanner({
      anonymousCaptchaRetryNeeded: anonymousCaptchaRetryNeeded.value,
      signedIn: signedIn.value,
      libraryState: libraryState.value,
      coldStartGateVisible: showColdStartGate.value
    }),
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
let turnSeq = 0

const {
  selectedDetailExportIds,
  detailExportMode,
  detailExportExporting,
  detailExportSelectedCount,
  showDetailExportBar,
  hasRecallResultCards,
  detailExportBulkAction,
  enterDetailExportMode,
  handleToggleDetailExportSelection,
  handleDetailExportBulk,
  clearDetailExportSelection,
  runDetailExportAction
} = useDetailExport({
  conversationTurns,
  outcomeSession
})

const recallBodyRef = ref<HTMLElement | null>(null)
/** 浮底 composer 栈（含出口条 / 导出条）；量高给会话区底 padding，内容可滚到半透明壳下。 */
const recallFloatDockRef = ref<HTMLElement | null>(null)
const recallScrollRegionRef = ref<HTMLElement | null>(null)

const {
  stickToBottom,
  scrollJumpDirection,
  scrollJumpLabel,
  recallShellScrollListener,
  handleScrollJump
} = useRecallShellScroll({
  recallBodyRef,
  recallFloatDockRef,
  recallScrollRegionRef,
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
  handleDismissCandidates,
  handleRecallResultOpen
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
  recordVisibleProgressWaitAbandoned('new_find')
  await flushOutcomeSession(reason, true)
  recallRequestId += 1
  isRecallRefreshing.value = false
  clearRecallVisibleProgressUi()
  dialogState.value = {
    priorUserUtterances: [],
    accumulated: null,
    dismissedIds: [],
    conditions: []
  }
  resetOutcomeSession()
  recallTelemetry.clearActiveTask()
  conversationTurns.value = []
  clue.value = ''
  lastSentClue.value = ''
  lastSubmitAtMs.value = null
  errorMessage.value = ''
  expandedDuplicateGroupId.value = null
  clearDetailExportSelection()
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

/** 消费语音快捷键交接（start_dictation / show_result）；一次性，防重复。 */
async function applyVoiceRecallHandoff(payload: VoiceRecallHandoffPayload): Promise<void> {
  if (payload.kind === 'start_dictation') {
    voiceDictationAutoSubmit.value = true
    voiceOpenAutoOpenAfterResult.value = true
    await nextTick()
    clueInputRef.value?.startVoiceDictation?.()
    return
  }
  if (payload.kind === 'show_result') {
    await commitSendTurn(payload.clue, { seedResult: payload.result })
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
  handleLibraryMembershipStorageChanged(changes, areaName)
  handleVoiceRecallHandoffStorageChanged(changes, areaName)
  if (areaName === 'local' && ANONYMOUS_CAPTCHA_STATE_STORAGE_KEY in changes) {
    void loadGreetingIdentity()
  }
}

/** 读取展示名供空态问候；无展示名时用邮箱本地段。失败不阻塞主路径。 */
async function loadGreetingIdentity(): Promise<void> {
  try {
    const response = await fetchAuthState()
    if (!response.ok) {
      signedIn.value = null
      accountDisplayName.value = ''
      extensionAccountId.value = null
      extensionIsAnonymous.value = false
      anonymousCaptchaRetryNeeded.value = false
      anonymousSessionPending.value = false
      showWebsiteAccountMismatch.value = false
      void refreshWebsiteConnectBanner(false)
      void refreshSignOutRemapNotice()
      return
    }
    signedIn.value = response.signedIn
    extensionAccountId.value = response.binding?.accountId?.trim() || null
    extensionIsAnonymous.value = response.isAnonymous === true
    anonymousCaptchaRetryNeeded.value = response.anonymousCaptchaRetryNeeded === true
    anonymousSessionPending.value = response.anonymousSessionPending === true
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
    const fromProfile = response.displayName?.trim() ?? ''
    if (fromProfile) {
      accountDisplayName.value = fromProfile
      return
    }
    const email = response.email?.trim() ?? ''
    const localPart = email.includes('@') ? email.slice(0, email.indexOf('@')).trim() : ''
    accountDisplayName.value = localPart
  } catch {
    signedIn.value = null
    accountDisplayName.value = ''
    extensionAccountId.value = null
    extensionIsAnonymous.value = false
    anonymousCaptchaRetryNeeded.value = false
    anonymousSessionPending.value = false
    showWebsiteAccountMismatch.value = false
  }
}

/** Side Panel：前景完成 Turnstile 验证（复用 RETRY_ANONYMOUS_CAPTCHA）。 */
async function completeCloudCheckFromBanner(): Promise<void> {
  if (cloudCheckBusy.value) {
    return
  }
  cloudCheckBusy.value = true
  cloudCheckError.value = ''
  try {
    const response = await retryAnonymousCaptcha()
    if (!response.ok) {
      cloudCheckError.value = t('settings_anonymous_captcha_retry_failed')
      return
    }
    if (response.outcome === 'created' || response.outcome === 'already') {
      await loadGreetingIdentity()
      return
    }
    cloudCheckError.value = t('settings_anonymous_captcha_retry_failed')
  } catch {
    cloudCheckError.value = t('settings_anonymous_captcha_retry_failed')
  } finally {
    cloudCheckBusy.value = false
  }
}

/** 绑定 OTP 成功：刷新账号态，并清掉会话里残留的试用尽提示。 */
async function handleAnonymousBound(_payload: { branch: 'promote' | 'claim' }): Promise<void> {
  await loadGreetingIdentity()
  conversationTurns.value = conversationTurns.value.map(turn => {
    if (turn.role !== 'assistant' || turn.showAnonymousPromote !== true) {
      return turn
    }
    const { showAnonymousPromote: _cleared, ...rest } = turn
    return rest
  })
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
      websiteUserId: websiteId || null,
      isAnonymous: extensionIsAnonymous.value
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
    const response = await exportLocalMemory()
    if (!response.ok) {
      return
    }
    const blob = new Blob(
      [
        JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            ownerId: response.ownerId,
            items: response.items,
            memoryNotes: response.memoryNotes,
            memoryNotesMeta: response.memoryNotesMeta
          },
          null,
          2
        )
      ],
      { type: 'application/json' }
    )
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `yiveno-memory-export-${new Date().toISOString().slice(0, 10)}.json`
    anchor.click()
    URL.revokeObjectURL(url)
  } catch {
    // 忽略：用户可再试
  } finally {
    signOutRemapExportBusy.value = false
  }
}

/**
 * 扩展未登录时：官网已登录则询问是否 Connect 到本扩展。
 */
async function refreshWebsiteConnectBanner(extensionSignedIn: boolean): Promise<void> {
  if (extensionSignedIn) {
    showWebsiteConnectBanner.value = false
    return
  }
  // 优先 UI 桥 session 态；无桥行再 probe（打开 Panel 兜底）
  try {
    const ui = await readWebsiteAuthUiState()
    if (ui) {
      showWebsiteConnectBanner.value = ui.signedIn
      return
    }
    const probe = await probeWebsiteSignedIn()
    showWebsiteConnectBanner.value = probe.ok && probe.websiteSignedIn
  } catch {
    showWebsiteConnectBanner.value = false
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

/** 仅隐藏当前软条；下次打开 Panel / 刷新探测仍可再出现。 */
function closeWebsiteConnectBanner(): void {
  showWebsiteConnectBanner.value = false
  websiteConnectError.value = ''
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
    if (response.ok) {
      enqueueMissingVisibleProgressStages(response.result.visibleProgressStages)
    }
    /** finish 会清进度态；出结果前先拍快照供体验度量。 */
    const completedWaitProgress = snapshotWaitProgress()
    await finishRecallVisibleProgressUi()
    if (requestId !== recallRequestId) {
      return
    }
    isRecallRefreshing.value = false
    if (!response.ok) {
      // SW 返回 RECALL_FAILED：UI 侧能判离线则改用离线文案（handler 未必带 navigator）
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

    // 成功且有合并 parsed 时推进会话（噪音拒绝无 parsed，不污染 prior）
    // markRaw：避免 topic.embedding（Float32Array）被 deep reactive，跟进轮次才能 sendMessage
    if (response.result.parsed) {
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
      dialogState.value = {
        priorUserUtterances: [...priorUserUtterances, trimmed].slice(-5),
        accumulated: markAccumulatedForDialogState(response.result.parsed),
        dismissedIds,
        conditions: response.result.conditions ?? [],
        ...(nextBehaviorShownCount > 0 ? { behaviorShownCount: nextBehaviorShownCount } : {})
      }
    }

    const highlightClue = response.result.effectiveClue ?? response.result.clue
    const resultIds = collectResultIdsFromRecall(response.result)
    /** 匿名试用配额用尽：绑定邮箱入口；与 deeperReadingTip 互斥 */
    const showAnonymousPromote =
      response.result.understandSource === 'rules_fallback' &&
      response.result.understandErrorKind === 'anonymous_quota_exhausted'
    /** rules_fallback 结果轻提示；按失败 kind 诚实归因；断网 omit LLM（source=rules）不叠 */
    const deeperReadingTip =
      response.result.understandSource === 'rules_fallback' && !showAnonymousPromote
        ? resolveDeeperReadingTip(
            response.result.understandErrorKind ?? 'unknown',
            t,
            response.result.understandQuota
          )
        : null
    const deeperReadingTipFields = deeperReadingTip !== null ? { deeperReadingTip } : {}
    const anonymousPromoteFields = showAnonymousPromote
      ? { showAnonymousPromote: true as const }
      : {}
    /** 超长线索截断轻提示；与 deeperReadingTip 可叠加 */
    const clueTruncatedTipFields =
      response.result.clueTruncated === true
        ? { clueTruncatedTip: t('sidepanel_recall_clue_truncated') }
        : {}

    if (response.result.outcome === 'top_pick' || response.result.outcome === 'need_a_clue') {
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
      response.result.emptyKind === 'portrait_inspect'
    ) {
      // 闲聊 / 画像可查性：不是一次没找到的 recall，不计入 no_match 结算
      outcomeSession.value = {
        ...outcomeSession.value,
        effectiveClue: highlightClue,
        resultIds,
        dismissedPending: false
      }
    } else {
      outcomeSession.value = {
        ...outcomeSession.value,
        effectiveClue: highlightClue,
        resultIds,
        sawNoMatchFinal: true,
        dismissedPending: false
      }
      void commitRecallOutcome({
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
          ...anonymousPromoteFields,
          ...clueTruncatedTipFields,
          ...(understandingEcho ? { understandingEcho } : {}),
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
          ...anonymousPromoteFields,
          ...clueTruncatedTipFields,
          ...(understandingEcho ? { understandingEcho } : {}),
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
          ...anonymousPromoteFields,
          ...clueTruncatedTipFields,
          portraitSummaryView: portraitView,
          allowDismiss: false
        })
      )
      schedulePortraitClusterThenNarrative(turnId, portraitSummary, portraitView)
    } else {
      const relatedGuess = response.result.relatedGuess ?? null
      const usedRulesFallback = response.result.understandSource === 'rules_fallback'
      const degradedReason = resolveRecallDegradedReason({
        source: response.result.understandSource,
        mode: response.result.understandMode,
        signedIn: signedIn.value,
        aiFeaturesEnabled: aiFeaturesEnabled.value
      })
      const missFallback = resolveMissAssistantCopy({
        ...(response.result.emptyKind !== undefined
          ? { emptyKind: response.result.emptyKind }
          : {}),
        hasRelatedGuess: relatedGuess !== null,
        library: libraryState.value,
        clue: highlightClue,
        usedRulesFallback,
        ...(response.result.assistantReply !== undefined
          ? { assistantReply: response.result.assistantReply }
          : {}),
        ...(degradedReason ? { degradedReason } : {})
      })
      const understandingEcho = resolveUnderstandingEchoChips(response.result.parsed)
      const omitUnderstood = Boolean(understandingEcho)
      const missFacts = response.result.recallFraming?.facts
      // 空库燃料文案含「导入」深链时优先，避免 Framing 盖掉可点链接
      const emptyFuelSegments = missFallback.textSegments
      const preferEmptyFuelCopy = Boolean(emptyFuelSegments)
      // rules_fallback 空结果：优先用「简化理解后仍无邻域」正文，避免 Framing/默认 miss 盖掉诚实归因
      const missReply = preferEmptyFuelCopy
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
      const relatedGuessCard = relatedGuess
        ? toMatchCard(relatedGuess, highlightClue, { rank: 0 })
        : null
      const missEmptyKind = response.result.emptyKind
      const missNarrowBlocked =
        missEmptyKind === 'missing_topic' ||
        missEmptyKind === 'rejected_noise' ||
        missEmptyKind === 'chitchat' ||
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
          ...(emptyFuelSegments && preferEmptyFuelCopy ? { textSegments: emptyFuelSegments } : {}),
          ...contextStatusFields,
          ...deeperReadingTipFields,
          ...anonymousPromoteFields,
          ...clueTruncatedTipFields,
          ...(understandingEcho ? { understandingEcho } : {}),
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

    // 语音快捷键面板 fallback：有候选即开首选（topPick ?? alsoPossible[0]；不设信度门）
    if (voiceOpenAutoOpenAfterResult.value) {
      voiceOpenAutoOpenAfterResult.value = false
      voiceDictationAutoSubmit.value = false
      const preferred = pickVoiceRecallOpenCandidate(response.result)
      if (preferred) {
        const topCard = toMatchCard(preferred, highlightClue, { rank: 0 })
        if (topCard.url) {
          handleRecallResultOpen(topCard.id, topCard.url, true, 0)
        }
      }
    }

    void probeMemoryLibrary()
    void nextTick(() => {
      clueInputRef.value?.focus()
    })
  } catch {
    if (requestId !== recallRequestId) {
      return
    }
    await finishRecallVisibleProgressUi()
    if (requestId !== recallRequestId) {
      return
    }
    isRecallRefreshing.value = false
    // catch 路径：sendMessage 抛错；能判离线则说离线，否则收紧后的通用服务失败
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
  try {
    await openExtensionReviewPage()
  } catch {
    handleNavigateError(t('error_open_review'))
  }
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

  // 确认条已开：再发送只更新暂存线索，仍等用户点选
  if (showThreadPivotStrip.value && !options?.skipPivotCheck) {
    pendingPivotClue.value = trimmed
    clue.value = ''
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

/** 理解回声纠错：合成英文 refine → 同追问路径（merge 覆盖/排除）。 */
function handleCorrectUnderstanding(value: string): void {
  handleUseSuggestion(value)
}

/**
 * 确定性摘要先上屏；异步语义聚类（失败回退共现）后再跑 LLM 叙事。
 */
function schedulePortraitClusterThenNarrative(
  turnId: string,
  summary: PortraitSummary,
  initialView: PortraitSummaryViewModel
): void {
  const { clusterItems } = collectPendingItemsFromPortraitSummary(summary)
  const locale = getEffectiveUiLocale()
  void (async () => {
    let view = initialView
    if (clusterItems.length > 0) {
      const clustered = await generatePortraitClusters({
        items: clusterItems.map(item => ({
          factId: item.factId,
          value: item.value,
          credibility: item.credibility,
          state: item.state,
          sourceNoteRefs: item.sourceNoteRefs
        })),
        locale
      })
      if (clustered.source === 'llm' || clustered.source === 'cache') {
        const nextSummary = replacePortraitSummaryClusters(summary, clustered.clusters)
        view = buildPortraitSummaryViewModel(nextSummary, t)
        conversationTurns.value = conversationTurns.value.map(turn => {
          if (turn.role !== 'assistant' || turn.id !== turnId || !turn.portraitSummaryView) {
            return turn
          }
          return {
            ...turn,
            text: view.empty ? view.emptyText : turn.text,
            portraitSummaryView: view
          }
        })
      }
    }
    schedulePortraitNarrativeRefresh(turnId, view)
  })()
}

/**
 * 确定性摘要先上屏；异步 LLM 叙事返回后替换 summaryText（失败静默保留兜底）。
 */
function schedulePortraitNarrativeRefresh(turnId: string, view: PortraitSummaryViewModel): void {
  if (view.empty || !view.summaryText) {
    return
  }
  const signature = view.factSignature
  void generatePortraitNarrative({
    view,
    locale: getEffectiveUiLocale()
  }).then(result => {
    if (result.source === 'deterministic') {
      return
    }
    conversationTurns.value = conversationTurns.value.map(turn => {
      if (turn.role !== 'assistant' || turn.id !== turnId || !turn.portraitSummaryView) {
        return turn
      }
      // 批准/忽略后签名已变 → 丢弃过期 LLM 文案
      if (turn.portraitSummaryView.factSignature !== signature) {
        return turn
      }
      return {
        ...turn,
        portraitSummaryView: {
          ...turn.portraitSummaryView,
          summaryText: result.text
        }
      }
    })
  })
}

/** 画像推断项：批准 → 本地视图移出 pending，行文案改 direct 措辞。 */
async function handlePortraitApprove(factId: string): Promise<void> {
  const response = await portraitApproveFact(factId).catch(() => null)
  if (!response?.ok) {
    return
  }
  let targetTurnId: string | null = null
  conversationTurns.value = conversationTurns.value.map(turn => {
    if (turn.role !== 'assistant' || !turn.portraitSummaryView) {
      return turn
    }
    targetTurnId = turn.id
    return {
      ...turn,
      portraitSummaryView: applyPortraitApproveToView(turn.portraitSummaryView, factId, t)
    }
  })
  const updated = conversationTurns.value.find(turn => turn.id === targetTurnId)
  if (updated?.role === 'assistant' && updated.portraitSummaryView) {
    schedulePortraitNarrativeRefresh(updated.id, updated.portraitSummaryView)
  }
}

/** 整簇批准：依次写库后一次性更新视图。 */
async function handlePortraitApproveCluster(factIds: string[]): Promise<void> {
  const okIds: string[] = []
  for (const factId of factIds) {
    const response = await portraitApproveFact(factId).catch(() => null)
    if (response?.ok) {
      okIds.push(factId)
    }
  }
  if (okIds.length === 0) {
    return
  }
  let targetTurnId: string | null = null
  conversationTurns.value = conversationTurns.value.map(turn => {
    if (turn.role !== 'assistant' || !turn.portraitSummaryView) {
      return turn
    }
    targetTurnId = turn.id
    return {
      ...turn,
      portraitSummaryView: applyPortraitApproveClusterToView(turn.portraitSummaryView, okIds, t)
    }
  })
  const updated = conversationTurns.value.find(turn => turn.id === targetTurnId)
  if (updated?.role === 'assistant' && updated.portraitSummaryView) {
    schedulePortraitNarrativeRefresh(updated.id, updated.portraitSummaryView)
  }
}

/** 画像推断项：忽略 → 本地视图移除。 */
async function handlePortraitDecline(factId: string): Promise<void> {
  const response = await portraitDeclineFact(factId).catch(() => null)
  if (!response?.ok) {
    return
  }
  let targetTurnId: string | null = null
  conversationTurns.value = conversationTurns.value.map(turn => {
    if (turn.role !== 'assistant' || !turn.portraitSummaryView) {
      return turn
    }
    targetTurnId = turn.id
    const nextView = applyPortraitDeclineToView(turn.portraitSummaryView, factId, t)
    return {
      ...turn,
      text: nextView.empty ? t('portrait_empty') : turn.text,
      portraitSummaryView: nextView
    }
  })
  const updated = conversationTurns.value.find(turn => turn.id === targetTurnId)
  if (
    updated?.role === 'assistant' &&
    updated.portraitSummaryView &&
    !updated.portraitSummaryView.empty
  ) {
    schedulePortraitNarrativeRefresh(updated.id, updated.portraitSummaryView)
  }
}

/** 整簇忽略。 */
async function handlePortraitDeclineCluster(factIds: string[]): Promise<void> {
  const okIds: string[] = []
  for (const factId of factIds) {
    const response = await portraitDeclineFact(factId).catch(() => null)
    if (response?.ok) {
      okIds.push(factId)
    }
  }
  if (okIds.length === 0) {
    return
  }
  let targetTurnId: string | null = null
  conversationTurns.value = conversationTurns.value.map(turn => {
    if (turn.role !== 'assistant' || !turn.portraitSummaryView) {
      return turn
    }
    targetTurnId = turn.id
    const nextView = applyPortraitDeclineClusterToView(turn.portraitSummaryView, okIds, t)
    return {
      ...turn,
      text: nextView.empty ? t('portrait_empty') : turn.text,
      portraitSummaryView: nextView
    }
  })
  const updated = conversationTurns.value.find(turn => turn.id === targetTurnId)
  if (
    updated?.role === 'assistant' &&
    updated.portraitSummaryView &&
    !updated.portraitSummaryView.empty
  ) {
    schedulePortraitNarrativeRefresh(updated.id, updated.portraitSummaryView)
  }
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
  void loadGreetingIdentity()
  void refreshPageContextDomain()
  void refreshBookmarkIngestSetting()
  void refreshBookmarkImportSkipped()
  void probeMemoryLibrary()
}

/** GS 标签开闭：同屏避让首存引导。 */
function handleGettingStartedTabCreated(): void {
  void refreshGettingStartedTabOpen()
}

function handleGettingStartedTabRemoved(): void {
  void refreshGettingStartedTabOpen()
}

/** onUpdated：仅 url 变化、GS url、或 status=complete 时刷新。 */
function handleGettingStartedTabUpdated(
  _tabId: number,
  changeInfo: { url?: string; status?: string },
  tab: chrome.tabs.Tab
): void {
  const urlChanged = typeof changeInfo.url === 'string'
  const isGettingStartedUrl =
    typeof tab.url === 'string' && tab.url.includes('getting-started.html')
  const loadComplete = changeInfo.status === 'complete'
  if (!urlChanged && !isGettingStartedUrl && !loadComplete) {
    return
  }
  void refreshGettingStartedTabOpen()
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

/** Gate 放行（跳过 / 自然完成）后把焦点交回 composer */
watch(showColdStartGate, (blocked, wasBlocked) => {
  if (wasBlocked && !blocked) {
    void nextTick(() => {
      clueInputRef.value?.focus()
    })
  }
})

onMounted(() => {
  chrome.runtime.onMessage.addListener(handleRecallVisibleProgressPush)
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
    await loadGreetingIdentity()
    // pending 时补触发后台匿名会话（每挂载至多一次；自动失败后再走前景 CTA）
    if (anonymousSessionPending.value && !ensureAnonymousBackgroundOnce.value) {
      ensureAnonymousBackgroundOnce.value = true
      void ensureAnonymousSessionBackground().catch(() => {
        // 忽略：后台触发失败不挡主路径；状态行仍可由 GET_AUTH_STATE 刷新
      })
    }
  })()
  stopWatchAuthSession = watchAuthSessionStorage(() => {
    void loadGreetingIdentity()
  })
  stopWatchWebsiteAuthUi = watchWebsiteAuthUiStorage(() => {
    if (document.visibilityState !== 'visible') {
      return
    }
    void refreshWebsiteUiDerivedBanners()
  })
  document.addEventListener('visibilitychange', handleSidePanelVisibilityChange)
  chrome.tabs.onCreated.addListener(handleGettingStartedTabCreated)
  chrome.tabs.onRemoved.addListener(handleGettingStartedTabRemoved)
  chrome.tabs.onUpdated.addListener(handleGettingStartedTabUpdated)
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
  void probeMemoryLibrary()
  void refreshBookmarkIngestSetting()
  void refreshBookmarkImportSkipped()
  void refreshPageContextDomain()
  startImportPolling()
  startColdStartPolling()
  void hydrateColdStartPostReleaseDismissed()
})

onUnmounted(() => {
  chrome.runtime.onMessage.removeListener(handleRecallVisibleProgressPush)
  chrome.storage.onChanged.removeListener(handleSidePanelStorageChanged)
  clearRecallVisibleProgressUi()
  clearColdStartPostReleaseBannerExpiry()
  void handlePanelCloseOutcome()
  recallTelemetry.clearActiveTask()
  recallRequestId += 1
  stopImportPolling()
  stopColdStartPolling()
  stopWatchAuthSession?.()
  stopWatchAuthSession = null
  stopWatchWebsiteAuthUi?.()
  stopWatchWebsiteAuthUi = null
  document.removeEventListener('visibilitychange', handleSidePanelVisibilityChange)
  chrome.tabs.onCreated.removeListener(handleGettingStartedTabCreated)
  chrome.tabs.onRemoved.removeListener(handleGettingStartedTabRemoved)
  chrome.tabs.onUpdated.removeListener(handleGettingStartedTabUpdated)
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
    :error="loginMigrationError"
    :excerpt-count="loginMigrationExcerptCount"
    :bookmark-count="loginMigrationBookmarkCount"
    :delete-after-export-open="loginMigrationDeleteAfterExportOpen"
    @import="runLoginMigrationImport"
    @export="runLoginMigrationExport"
    @delete="runLoginMigrationDelete"
    @later="dismissLoginMigration"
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
      @skip="skipColdStartGateForSession"
      @retry="retryColdStartStatusRefresh"
    />

    <header class="recall-header">
      <AppPageHeader
        class="recall-header-top"
        :show-brand="false"
        show-new-find
        :new-find-enabled="hasActiveFindSession && !isRecallRefreshing"
        :session-title="threadFindTitleDisplay"
        :session-title-label="threadFindTitleDisplay ? t('popup_thread_title_label') : null"
        :session-title-aria="threadTitleAria"
        :show-detail-export="
          hasRecallResultCards &&
          !detailExportMode &&
          !showOutcomeExitStrip &&
          !showThreadPivotStrip
        "
        :detail-export-enabled="!isRecallRefreshing"
        :detail-export-label="t('detail_export_start')"
        @navigate-error="handleNavigateError"
        @new-find="startNewFindSession"
        @detail-export="enterDetailExportMode"
      />
      <p class="recall-review-entry">
        <AppButton type="button" variant="text" @click="openDailyReview">
          {{ t('review_nav_open') }}
        </AppButton>
      </p>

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
        <p class="recall-website-connect-label">{{ t('sidepanel_account_website_mismatch') }}</p>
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
        <AppButton
          v-if="!signOutRemapNotice.flushOk"
          type="button"
          variant="text"
          class="recall-website-connect-cta"
          :disabled="signOutRemapExportBusy"
          :title="t('sidepanel_sign_out_remap_export')"
          :aria-label="t('sidepanel_sign_out_remap_export')"
          @click="exportAfterSignOutRemap"
        >
          {{ t('sidepanel_sign_out_remap_export') }}
        </AppButton>
      </section>

      <section
        v-if="isBannerRendered('website_connect')"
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
          :disabled="websiteConnectBusy"
          :title="
            websiteConnectBusy
              ? t('sidepanel_website_connect_cta_busy')
              : t('sidepanel_website_connect_cta')
          "
          :aria-label="
            websiteConnectBusy
              ? t('sidepanel_website_connect_cta_busy_aria')
              : t('sidepanel_website_connect_cta_aria')
          "
          @click="connectWebsiteSessionFromBanner"
        >
          {{
            websiteConnectBusy
              ? t('sidepanel_website_connect_cta_busy')
              : t('sidepanel_website_connect_cta')
          }}
        </AppButton>
        <p v-if="websiteConnectError" class="recall-website-connect-error" role="alert">
          {{ websiteConnectError }}
        </p>
      </section>

      <section
        v-if="isBannerRendered('cloud_check')"
        class="recall-website-connect"
        role="status"
        aria-live="polite"
      >
        <p class="recall-website-connect-label">{{ t('sidepanel_cloud_check_banner') }}</p>
        <AppButton
          type="button"
          variant="text"
          class="recall-website-connect-cta"
          :disabled="cloudCheckBusy"
          :title="
            cloudCheckBusy ? t('sidepanel_cloud_check_cta_busy') : t('sidepanel_cloud_check_cta')
          "
          :aria-label="
            cloudCheckBusy ? t('sidepanel_cloud_check_cta_busy') : t('sidepanel_cloud_check_cta')
          "
          @click="completeCloudCheckFromBanner"
        >
          {{
            cloudCheckBusy ? t('sidepanel_cloud_check_cta_busy') : t('sidepanel_cloud_check_cta')
          }}
        </AppButton>
        <p v-if="cloudCheckError" class="recall-website-connect-error" role="alert">
          {{ cloudCheckError }}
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
            :aria-label="t('cold_start_post_release_progress_aria')"
          />
        </div>
        <AppButton
          type="button"
          variant="text"
          class="recall-post-release-dismiss"
          :title="t('cold_start_post_release_dismiss')"
          :aria-label="t('cold_start_post_release_dismiss_aria')"
          @click="dismissColdStartPostReleaseBanner"
        >
          {{ t('cold_start_post_release_dismiss') }}
        </AppButton>
      </section>

      <button
        v-if="showBannerMoreRow"
        type="button"
        class="recall-banner-more"
        :title="t('sidepanel_banner_more_hints', String(bannerOverflowCount))"
        :aria-label="t('sidepanel_banner_more_hints', String(bannerOverflowCount))"
        @click="expandBannerStack"
      >
        {{ t('sidepanel_banner_more_hints', String(bannerOverflowCount)) }}
      </button>
    </header>

    <div ref="recallScrollRegionRef" class="recall-scroll-region">
      <div
        ref="recallBodyRef"
        class="recall-body"
        :class="{ 'recall-body--empty': conversationTurns.length === 0 }"
        @scroll="recallShellScrollListener"
      >
        <section v-if="conversationTurns.length === 0" class="recall-empty" aria-live="polite">
          <div
            v-if="libraryState === 'ready' && !firstSaveGuidanceMode"
            class="recall-greeting-slot"
          >
            <p class="recall-greeting">{{ idleGreeting }}</p>
          </div>
          <div class="recall-empty-main">
            <p class="recall-empty-title">
              {{ idleEmptyCopy?.title ?? t('popup_welcome_title') }}
            </p>
            <p class="recall-empty-copy">
              <template v-if="idleEmptyCopy?.bodySegments && idleEmptyCopy.bodySegments.length > 0">
                <template v-for="(segment, segmentIndex) in idleEmptyCopy.bodySegments">
                  <button
                    v-if="segment.kind === 'open_bookmark_ingest_settings'"
                    :key="`bookmark-${segmentIndex}`"
                    type="button"
                    class="recall-empty-inline-link"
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
                    class="recall-empty-inline-link"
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
                    class="recall-empty-inline-link"
                    :title="segment.text"
                    :aria-label="segment.text"
                    @click="handleOpenAccountSettings"
                  >
                    {{ segment.text }}
                  </button>
                  <span v-else :key="`text-${segmentIndex}`">{{ segment.text }}</span>
                </template>
              </template>
              <template v-else>{{ idleEmptyCopy?.body ?? t('popup_welcome_body') }}</template>
            </p>
            <div
              v-if="firstSaveGuidanceMode && !gettingStartedTabOpen"
              class="recall-bookmark-import-card"
            >
              <template v-if="bookmarkImportDecision === 'not_chosen'">
                <p class="recall-bookmark-import-card__title">
                  {{ t('sidepanel_bookmark_import_title') }}
                </p>
                <p class="recall-bookmark-import-card__body">
                  {{ t('sidepanel_bookmark_import_body') }}
                </p>
                <div class="recall-bookmark-import-card__actions">
                  <AppButton
                    type="button"
                    variant="filled"
                    :disabled="bookmarkImportActionBusy"
                    @click="agreeBookmarkImport"
                  >
                    {{ t('sidepanel_bookmark_import_agree') }}
                  </AppButton>
                  <AppButton
                    type="button"
                    variant="text"
                    :disabled="bookmarkImportActionBusy"
                    @click="skipBookmarkImport"
                  >
                    {{ t('sidepanel_bookmark_import_skip') }}
                  </AppButton>
                </div>
                <p
                  v-if="bookmarkImportActionError"
                  class="recall-bookmark-import-card__error"
                  role="alert"
                >
                  {{ t('sidepanel_bookmark_import_start_failed') }}
                </p>
              </template>
              <template v-else-if="bookmarkImportDecision === 'skipped'">
                <p class="recall-bookmark-import-card__body">
                  {{ t('sidepanel_bookmark_import_skipped') }}
                </p>
                <div class="recall-bookmark-import-card__actions">
                  <AppButton
                    type="button"
                    variant="tonal"
                    :disabled="bookmarkImportActionBusy"
                    @click="agreeBookmarkImport"
                  >
                    {{ t('sidepanel_bookmark_import_import_later') }}
                  </AppButton>
                </div>
              </template>
              <template v-else-if="bookmarkImportDecision === 'waiting'">
                <p class="recall-bookmark-import-card__body">
                  {{ t('sidepanel_bookmark_import_waiting') }}
                </p>
              </template>
              <template v-else-if="bookmarkImportDecision === 'importing'">
                <p class="recall-bookmark-import-card__body">
                  {{ t('sidepanel_bookmark_import_importing') }}
                </p>
                <AppLinearProgress
                  class="recall-bookmark-import-card__bar"
                  v-bind="
                    importState?.totalCount && importState.totalCount > 0
                      ? { value: importState.importedCount / importState.totalCount }
                      : {}
                  "
                  :aria-label="t('sidepanel_bookmark_import_progress_aria')"
                />
                <p
                  v-if="importState?.totalCount && importState.totalCount > 0"
                  class="recall-bookmark-import-card__detail"
                >
                  {{
                    t('sidepanel_bookmark_import_progress_detail', [
                      String(importState.importedCount),
                      String(importState.totalCount)
                    ])
                  }}
                </p>
              </template>
              <template v-else-if="bookmarkImportDecision === 'completed'">
                <p class="recall-bookmark-import-card__body">
                  {{
                    (importState?.importedCount ?? 0) > 0
                      ? t('sidepanel_bookmark_import_done', [
                          String(importState?.importedCount ?? 0)
                        ])
                      : t('sidepanel_bookmark_import_done_empty')
                  }}
                </p>
              </template>
              <template v-else-if="bookmarkImportDecision === 'failed'">
                <p class="recall-bookmark-import-card__body" role="alert">
                  {{
                    importState?.errorCode
                      ? tChromeBookmarkImportError(importState.errorCode)
                      : t('getting_started_consent_failed_body')
                  }}
                </p>
                <div class="recall-bookmark-import-card__actions">
                  <AppButton
                    type="button"
                    variant="tonal"
                    :disabled="bookmarkImportActionBusy"
                    @click="agreeBookmarkImport"
                  >
                    {{ t('sidepanel_bookmark_import_retry') }}
                  </AppButton>
                </div>
              </template>
            </div>
            <p
              v-if="showCloudPrepInEmpty && cloudPreparationStatus === 'preparing'"
              class="recall-empty-cloud-status"
              role="status"
            >
              {{ t('sidepanel_cloud_prep_preparing') }}
            </p>
            <div
              v-else-if="showCloudPrepInEmpty && cloudPreparationStatus === 'failed'"
              class="recall-empty-cloud-status recall-empty-cloud-status--failed"
              role="status"
            >
              <span>{{ t('sidepanel_cloud_prep_failed') }}</span>
              <button
                type="button"
                class="recall-empty-inline-link"
                :disabled="cloudCheckBusy"
                :title="
                  cloudCheckBusy
                    ? t('sidepanel_cloud_check_cta_busy')
                    : t('sidepanel_cloud_check_cta')
                "
                :aria-label="
                  cloudCheckBusy
                    ? t('sidepanel_cloud_check_cta_busy')
                    : t('sidepanel_cloud_check_cta')
                "
                @click="completeCloudCheckFromBanner"
              >
                {{
                  cloudCheckBusy
                    ? t('sidepanel_cloud_check_cta_busy')
                    : t('sidepanel_cloud_check_cta')
                }}
              </button>
              <p v-if="cloudCheckError" class="recall-empty-cloud-status-error" role="alert">
                {{ cloudCheckError }}
              </p>
            </div>
            <div v-if="showFirstSaveHelpCta" class="recall-empty-actions">
              <AppButton type="button" variant="tonal" @click="handleOpenHelpSettings">
                {{ t('popup_first_save_help') }}
              </AppButton>
            </div>
            <div v-else-if="showEmptyImportCta" class="recall-empty-actions">
              <AppButton type="button" variant="tonal" @click="handleOpenBookmarkIngestSettings">
                {{ t('popup_empty_import_bookmarks') }}
              </AppButton>
            </div>
            <div v-else-if="showEmptyBookmarkSettingsCta" class="recall-empty-actions">
              <AppButton type="button" variant="tonal" @click="handleOpenBookmarkIngestSettings">
                {{ t('popup_open_bookmark_settings') }}
              </AppButton>
            </div>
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
          :selected-detail-export-ids="selectedDetailExportIds"
          :detail-export-selection-active="detailExportMode"
          @open="handleCardOpen"
          @evidence-visible="handleEvidenceVisible"
          @toggle-detail-export-selection="handleToggleDetailExportSelection"
          @toggle-expand="toggleDuplicateGroup"
          @dismiss="handleDismissCandidates"
          @show-more="handleShowMoreMatches"
          @use-suggestion="handleUseSuggestion"
          @correct-understanding="handleCorrectUnderstanding"
          @portrait-approve="handlePortraitApprove"
          @portrait-decline="handlePortraitDecline"
          @portrait-approve-cluster="handlePortraitApproveCluster"
          @portrait-decline-cluster="handlePortraitDeclineCluster"
          @portrait-decline-hidden-all="handlePortraitDeclineCluster"
          @open-bookmark-ingest-settings="handleOpenBookmarkIngestSettings"
          @open-behavior-import-settings="handleOpenBehaviorImportSettings"
          @open-ai-settings="handleOpenAiSettings"
          @open-account-settings="handleOpenAccountSettings"
          @anonymous-bound="handleAnonymousBound"
          @retry-turn="handleRetryTurn"
        />
      </div>

      <div v-if="scrollJumpDirection" class="recall-scroll-jump">
        <AppIconButton
          class="recall-scroll-jump__btn"
          type="button"
          :title="scrollJumpLabel"
          :aria-label="scrollJumpLabel"
          @click="handleScrollJump"
        >
          <span
            class="recall-scroll-jump__glyph"
            :class="{ 'recall-scroll-jump__glyph--up': scrollJumpDirection === 'up' }"
            aria-hidden="true"
          >
            <AppIcon name="arrow_downward" size="18px" />
          </span>
        </AppIconButton>
      </div>

      <!-- ChatGPT 式浮底：叠在会话滚动之上；半透明壳下可隐约看见内容 -->
      <div ref="recallFloatDockRef" class="recall-float-dock">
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
          >
            <button
              v-for="candidate in outcomeExitDisplayCandidates"
              :key="candidate.id"
              type="button"
              class="recall-outcome-exit__pick"
              role="option"
              :aria-pressed="selectedExitFoundId === candidate.id"
              :aria-selected="selectedExitFoundId === candidate.id"
              @click="selectedExitFoundId = candidate.id"
            >
              {{ candidate.title }}
            </button>
          </div>
          <div class="recall-outcome-exit__actions">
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
          </div>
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
          <div class="recall-thread-pivot__actions">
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
          </div>
        </div>

        <div class="recall-bottom-chrome">
          <DetailExportBarDock :visible="showDetailExportBar">
            <DetailExportBar
              class="recall-detail-export-bar"
              :selected-count="detailExportSelectedCount"
              :exporting="detailExportExporting"
              show-bulk-action
              :bulk-action="detailExportBulkAction"
              @copy-json="runDetailExportAction('json', 'copy')"
              @copy-markdown="runDetailExportAction('markdown', 'copy')"
              @download-json="runDetailExportAction('json', 'download')"
              @download-markdown="runDetailExportAction('markdown', 'download')"
              @clear="clearDetailExportSelection"
              @bulk="handleDetailExportBulk"
            />
          </DetailExportBarDock>

          <p v-if="showOfflineBanner" class="recall-offline-composer-hint" role="status">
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
            >
              <template #leading>
                <RecallPageContextControls
                  :domain="pageContextDomain"
                  :mode="pageContextMode"
                  :source-scope="recallSourceScope"
                  :expanded="pageContextExpanded"
                  :toggle-label="t('sidepanel_recall_settings_toggle')"
                  :dismiss-label="t('sidepanel_recall_settings_dismiss')"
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

  /* 底边距交给浮底 dock；左右仍给顶栏对齐 */
  padding: var(--space-sm) var(--space-md) 0;
  color: var(--on-surface);
  background: var(--surface);
  overflow: hidden;
  overflow-anchor: none;
}

/* 浮在会话滚动之上；四周留白。勿在壳外再铺实色/渐变遮罩——半透明只在 composer 壳上。 */
.recall-float-dock {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 3;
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

.recall-bottom-chrome {
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  gap: var(--space-sm);
  min-width: 0;
}

.recall-detail-export-bar {
  flex-shrink: 0;
  margin: 0;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  box-shadow: 0 -4px 16px rgb(0 0 0 / 6%);
  overflow: visible;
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
  background: color-mix(in srgb, var(--ink) 3%, transparent);
  cursor: pointer;
  overflow-wrap: anywhere;
}

.recall-outcome-exit__pick[aria-pressed='true'] {
  border-color: color-mix(in srgb, var(--accent) 45%, var(--border));
  background: var(--yiveno-primary-alpha-10);
}

.recall-thread-pivot {
  display: grid;
  flex-shrink: 0;
  gap: var(--space-xs);
  margin: 0;
  padding: var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: color-mix(in srgb, var(--surface-white) 88%, transparent);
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
  background: color-mix(in srgb, var(--ink) 4%, transparent);
  overflow: auto;
  overflow-wrap: anywhere;
}

.recall-thread-pivot__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
}

.recall-outcome-exit__prompt {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface);
}

.recall-outcome-exit__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-xs);
}

.recall-header {
  flex-shrink: 0;
  min-width: 0;
  margin-bottom: var(--space-sm);
}

.recall-review-entry {
  margin: 0;
}

.recall-header-top {
  margin-bottom: 2px;
}

.recall-header-top:deep(.app-icon-button) {
  color: var(--on-surface-muted);
}

.recall-website-connect {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-sm);
  margin-top: var(--space-xs);
  margin-bottom: 0;
  padding: var(--space-sm) var(--space-xl) var(--space-sm) var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-white);
}

/* 断网薄适配条（ADR-021）：本机提示加强；非故障红、非整壳换肤、非离线产品 */
.recall-website-connect--offline {
  align-items: flex-start;
  padding-right: var(--space-sm);
  border-color: var(--border-strong);
  background: var(--surface-accent-soft);
}

.recall-offline-icon {
  flex: 0 0 auto;
  margin-top: 1px;
  color: var(--on-surface);
}

.recall-offline-copy {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  gap: 2px;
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
  margin: 0 var(--space-2xs);
  font-size: var(--text-caption);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
}

/* 横幅折叠：更多提示（不计入同屏 2 条上限） */
.recall-banner-more {
  display: block;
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

.recall-banner-more:hover,
.recall-banner-more:focus-visible {
  outline: none;
  color: var(--on-surface);
  background: color-mix(in srgb, var(--on-surface) 6%, transparent);
}

.recall-composer-dock {
  position: relative;
  z-index: 2;
  flex-shrink: 0;
}

/* 底栏 chrome 的 gap 已管纵向节奏；去掉 composer 内额外上边距避免叠距 */
.recall-bottom-chrome .recall-composer-dock :deep(.recall-form) {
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
  top: 2px;
  right: 2px;
  width: 28px;
  height: 28px;
}

.recall-post-release {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--space-sm);
  margin-top: var(--space-xs);
  margin-bottom: 0;
  padding: var(--space-sm);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-white);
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
  /* 由 syncRecallFloatDockClearance 写入；兜底避免首帧裁切 */
  --recall-dock-clearance: 120px;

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
  overscroll-behavior: contain;
  scroll-behavior: smooth;
}

.recall-body--empty {
  padding-bottom: max(var(--recall-dock-clearance), var(--space-md));
}

.recall-scroll-jump {
  position: absolute;
  right: 0;

  /* clearance 已含 dock 高 + 空隙；再略抬一点避开壳顶 */
  bottom: calc(var(--recall-dock-clearance) - var(--space-2xs));
  left: 0;
  z-index: 4;
  display: flex;
  justify-content: center;
  align-items: center;
  pointer-events: none;
}

/* 圆形图标钮：仅 arrow；文案只走 title / aria-label（产品文档 §7.0 交互 9） */
.recall-scroll-jump .recall-scroll-jump__btn {
  width: 36px;
  height: 36px;
  padding: 0;
  border: 1px solid color-mix(in srgb, var(--border) 80%, transparent);
  color: var(--on-surface);
  background: color-mix(in srgb, var(--surface-white) 82%, transparent);
  pointer-events: auto;
  box-shadow: 0 2px 10px rgb(0 0 0 / 10%);
  backdrop-filter: blur(10px);
}

.recall-scroll-jump .recall-scroll-jump__btn:hover:not(:disabled) {
  color: var(--on-surface);
  background: var(--surface-chrome);
}

.recall-scroll-jump .recall-scroll-jump__btn:active:not(:disabled) {
  background: var(--surface-chrome);
}

/* 方向态旋转（非 hover/focus）；↓ 为基态，↑ = 180° */
.recall-scroll-jump__glyph {
  display: inline-flex;
  transition: transform var(--motion-duration-fast) var(--motion-easing-standard);
}

.recall-scroll-jump__glyph--up {
  transform: rotate(180deg);
}

@media (prefers-reduced-motion: reduce) {
  .recall-scroll-jump__glyph {
    transition: none;
  }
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

/* 占满中间空白，问候垂直居中，成为空态主视觉 */
.recall-greeting-slot {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  min-height: 120px;
  padding: var(--space-xs) 0;
}

.recall-greeting {
  max-width: 18ch;
  margin: 0;
  font-size: clamp(var(--text-display), 7vw, 36px);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-tight);
  letter-spacing: -0.03em;
  color: var(--on-surface);
  animation: recall-greeting-in var(--motion-duration-medium) var(--motion-easing-emphasized) both;
  text-wrap: balance;
}

.recall-empty-main {
  display: grid;
  justify-items: start;
  flex-shrink: 0;
  gap: var(--space-xs);
  width: 100%;
  max-width: 44ch;
}

.recall-empty-title {
  margin: 0;
  font-size: var(--text-title);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-tight);
  letter-spacing: -0.02em;
  text-wrap: balance;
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

.recall-empty-cloud-status-error {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--error, var(--on-surface));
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

.recall-empty-inline-link:focus-visible {
  border-radius: 2px;
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}

.recall-bookmark-import-card {
  display: grid;
  gap: var(--space-sm);
  max-width: 32ch;
  margin-top: var(--space-sm);
  padding: var(--space-sm);
  border: 1px solid color-mix(in srgb, var(--on-surface) 12%, transparent);
  border-radius: var(--radius-md, 8px);
  background: color-mix(in srgb, var(--surface) 96%, var(--on-surface));
}

.recall-bookmark-import-card__title {
  margin: 0;
  font-size: var(--text-body);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
  color: var(--on-surface);
}

.recall-bookmark-import-card__body {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  color: var(--on-surface-muted);
}

.recall-bookmark-import-card__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2xs);
}

.recall-bookmark-import-card__bar {
  margin: 0;
}

.recall-bookmark-import-card__detail {
  margin: 0;
  font-size: var(--text-caption);
  font-variant-numeric: tabular-nums;
  color: var(--on-surface-muted);
}

.recall-bookmark-import-card__error {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--error, var(--on-surface));
}

.recall-empty-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-start;
  gap: var(--space-2xs) var(--space-xs);
  margin-top: var(--space-2xs);
}

/*
 * Side Panel：随侧栏宽度伸缩；竖向占满可视高度以承载持续对话。
 * 勿再锁 360px（那是旧 Action Popup 约束）。
 */
</style>
