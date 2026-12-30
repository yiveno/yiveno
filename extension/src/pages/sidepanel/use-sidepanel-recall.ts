/**
 * Side Panel Recall 查询/结果域：dialog、Outcome、发送、runRecall、SANE 推送。
 * 成功路径见 apply-sidepanel-recall-success；经 DI，零行为。
 */
import { computed, nextTick, ref, type Ref } from 'vue'
import { markAccumulatedForDialogState } from '@/pages/sidepanel/cloneable-recall-dialog-accumulated'
import { resolveThreadFindTitle } from '@/core/recall/resolve-thread-anchor-label'
import { formatCluePlainForUserDisplay } from '@/core/recall/clue-plain-url'
import { parseRecallVisibleProgressMessage } from '@/core/messaging/ui-messages'
import { t } from '@/infrastructure/i18n/t'
import type { ConversationTurn } from '@/pages/sidepanel/recall-conversation-types'
import type { RecallDialogState } from '@/core/recall/merge-recall-dialog-turn'
import { shouldOfferRecallOutcomeExitPrompt } from '@/core/recall/recall-outcome-session'
import { createRecallTelemetryRecorder } from '@/infrastructure/analytics/recall-telemetry-recorder'
import { useRecallVisibleProgress } from '@/pages/sidepanel/use-recall-visible-progress'
import { useRecallOutcomeSession } from '@/pages/sidepanel/use-recall-outcome-session'
import { useRecallResultCards } from '@/pages/sidepanel/use-recall-result-cards'
import { useSidepanelOutcomeExitUi } from '@/pages/sidepanel/use-sidepanel-outcome-exit-ui'
import { createSidepanelRunRecall } from '@/pages/sidepanel/execute-sidepanel-run-recall'
import { createSidepanelRecallSend } from '@/pages/sidepanel/create-sidepanel-recall-send'
import { handleSidepanelSaneFusionUpdatePush } from '@/pages/sidepanel/handle-sidepanel-sane-fusion-push'
import type { PageContextMode } from '@/core/recall/page-context-mode'
import type { RecallSourceScope } from '@/core/recall/recall-source-scope'
import type {
  RecallShellBookmarkFuel,
  RecallShellVaultState
} from '@/core/recall/recall-shell-empty-copy'
import type { PortraitPanelExposed } from '@/pages/sidepanel/portrait-panel-api'
import type RecallComposer from '@/pages/sidepanel/components/RecallComposer.vue'

export type UseSidepanelRecallOptions = {
  conversationTurns: Ref<ConversationTurn[]>
  dialogState: Ref<RecallDialogState>
  isRecallRefreshing: Ref<boolean>
  errorMessage: Ref<string>
  clue: Ref<string>
  clueInputRef: Ref<InstanceType<typeof RecallComposer> | null>
  lastSentClue: Ref<string>
  pageContextDomain: Ref<string | null>
  pageContextExpanded: Ref<boolean>
  pageContextMode: Ref<PageContextMode>
  recallSourceScope: Ref<RecallSourceScope>
  stickToBottom: Ref<boolean>
  bookmarkFuel: Ref<RecallShellBookmarkFuel>
  bookmarkCount: Ref<number | null>
  unsyncedBookmarkCount: Ref<number | null>
  signedIn: Ref<boolean | null>
  aiFeaturesEnabled: Ref<boolean | null>
  vaultState: Ref<RecallShellVaultState>
  voiceOpenAutoOpenAfterResult: Ref<boolean>
  clearVoiceRecallAutoFlags: () => void
  /** New find：作废在途语音 handoff apply（防跨会话污染） */
  bumpHandoffConsumerGeneration: () => void
  portraitPanelRef: Ref<PortraitPanelExposed | null>
  refreshPageContextDomain: () => Promise<void>
  resetComposerSessionFields: () => void
  dismissFirstDataEncouragement: () => void
  probeMemoryVault: () => void | Promise<void>
  showToastSuccess?: (message: string) => void
  /** 预填自动提交占位；assembler 在 handleSendTurn 就绪后改写。 */
  autoSubmitPrefillClueBox: { current: (clueText: string) => void }
}

/** Side Panel Recall：会话态、发送、runRecall、Outcome 出口、SANE。 */
export function useSidepanelRecall(options: UseSidepanelRecallOptions) {
  const {
    conversationTurns,
    dialogState,
    isRecallRefreshing,
    errorMessage,
    clue,
    clueInputRef,
    lastSentClue,
    pageContextDomain,
    pageContextExpanded: _pageContextExpanded,
    pageContextMode,
    recallSourceScope,
    stickToBottom,
    bookmarkFuel,
    bookmarkCount,
    unsyncedBookmarkCount,
    signedIn,
    aiFeaturesEnabled,
    vaultState,
    voiceOpenAutoOpenAfterResult,
    clearVoiceRecallAutoFlags,
    bumpHandoffConsumerGeneration,
    portraitPanelRef,
    refreshPageContextDomain,
    resetComposerSessionFields,
    dismissFirstDataEncouragement,
    probeMemoryVault,
    showToastSuccess,
    autoSubmitPrefillClueBox
  } = options
  void _pageContextExpanded.value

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

  /** 出口条多开时当前选中的认领 id（默认最后一次 open）。 */
  const selectedExitFoundId = ref<string | null>(null)

  const {
    outcomeExitCandidates,
    outcomeExitDisplayCandidates,
    outcomeExitPromptText,
    showOutcomeExitPickList,
    outcomeExitTabbableIndex,
    handleOutcomeExitPicksKeyDown
  } = useSidepanelOutcomeExitUi({
    conversationTurns,
    outcomeSession,
    selectedExitFoundId
  })

  let turnSeq = 0
  function nextTurnId(): string {
    turnSeq += 1
    return String(turnSeq)
  }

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

  const {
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
    confirmCardDelete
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
    nextTurnId,
    ...(showToastSuccess ? { showToastSuccess } : {})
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

  /** 递增以丢弃过期找回响应，避免慢请求覆盖新线索结果。 */
  let recallRequestId = 0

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
    // 作废在途 handoff apply，防跨会话串台
    bumpHandoffConsumerGeneration()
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
    resetComposerSessionFields()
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

  /**
   * 扩展未登录时：官网已登录则询问是否 Connect 到本扩展。
   * settle 后有横幅才挂区；探针期不插骨架槽（零跳动）。
   * dismiss 持久绑定官网账号键；同账号忽略后不再重现，换账号再提示。
   */
  const runRecall = createSidepanelRunRecall({
    isRecallRefreshing,
    errorMessage,
    dialogState,
    conversationTurns,
    consecutiveRecallMissCount,
    outcomeSession,
    signedIn,
    aiFeaturesEnabled,
    vaultState,
    voiceOpenAutoOpenAfterResult,
    clearVoiceRecallAutoFlags,
    portraitPanelRef,
    pageContextDomain,
    pageContextMode,
    recallSourceScope,
    clueInputRef,
    recallProgressStartedAt,
    recallTelemetry,
    clearRecallVisibleProgressUi,
    startRecallVisibleProgressUi,
    finishRecallVisibleProgressUi,
    snapshotWaitProgress,
    continuingContextStatus,
    collectResultIdsFromRecall,
    resolveMissAssistantCopy,
    nextTurnId,
    refreshPageContextDomain,
    probeMemoryVault,
    getRecallRequestId: () => recallRequestId,
    bumpRecallRequestId: () => {
      recallRequestId += 1
      return recallRequestId
    },
    saneFusionGuardId,
    getLastSaneTelemetryKey: () => lastSaneTelemetryKey,
    setLastSaneTelemetryKey: key => {
      lastSaneTelemetryKey = key
    }
  })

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
    autoSubmitPrefillClueBox.current(nextClue)
  }

  const {
    handleSendTurn,
    commitSendTurn,
    handleThreadPivotContinue,
    handleThreadPivotNew,
    handleThreadPivotEdit,
    handleThreadPivotDismiss,
    handleExcludeUnderstandingTerm,
    handleRestoreExcludedTerm
  } = createSidepanelRecallSend({
    clue,
    clueInputRef,
    lastSentClue,
    lastSubmitAtMs,
    stickToBottom,
    conversationTurns,
    dialogState,
    outcomeSession,
    showOutcomeExitStrip,
    showThreadPivotStrip,
    pendingPivotClue,
    hasActiveFindSession,
    expandedDuplicateGroupId,
    clearVoiceRecallAutoFlags,
    dismissFirstDataEncouragement,
    clearThreadPivotStrip,
    completeNewFindSession,
    nextTurnId,
    runRecall,
    autoSubmitPrefillClueBox
  })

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
    handleSidepanelSaneFusionUpdatePush(message, {
      conversationTurns,
      saneFusionGuardId,
      recallTelemetry,
      getLastSaneTelemetryKey: () => lastSaneTelemetryKey,
      setLastSaneTelemetryKey: key => {
        lastSaneTelemetryKey = key
      }
    })
  }

  /** 卸载时递增 requestId，丢弃 in-flight。 */
  function bumpRecallRequestIdOnUnmount(): void {
    recallRequestId += 1
  }

  return {
    recallTelemetry,
    recallProgressRequestId,
    recallProgressStartedAt,
    recallPendingSteps,
    recallPendingLabel,
    clearRecallVisibleProgressUi,
    startRecallVisibleProgressUi,
    enqueueRecallVisibleProgressStage,
    finishRecallVisibleProgressUi,
    snapshotWaitProgress,
    recordVisibleProgressWaitAbandoned,
    saneFusionGuardId,
    consecutiveRecallMissCount,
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
    resetOutcomeSession,
    showThreadPivotStrip,
    pendingPivotClue,
    lastSubmitAtMs,
    selectedExitFoundId,
    outcomeExitCandidates,
    outcomeExitDisplayCandidates,
    outcomeExitPromptText,
    showOutcomeExitPickList,
    outcomeExitTabbableIndex,
    handleOutcomeExitPicksKeyDown,
    nextTurnId,
    hasActiveFindSession,
    threadFindTitle,
    threadFindTitleDisplay,
    showHeaderFindTitle,
    threadTitleAria,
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
    continuingContextStatus,
    clearThreadPivotStrip,
    startNewFindSession,
    completeNewFindSession,
    runRecall,
    handleRetryTurn,
    handleClearTypeRetry,
    handleSendTurn,
    commitSendTurn,
    handleThreadPivotContinue,
    handleThreadPivotNew,
    handleThreadPivotEdit,
    handleThreadPivotDismiss,
    handleExcludeUnderstandingTerm,
    handleRestoreExcludedTerm,
    handlePanelCloseOutcome,
    handleRecallVisibleProgressPush,
    handleRecallSaneFusionUpdatePush,
    bumpRecallRequestIdOnUnmount
  }
}
