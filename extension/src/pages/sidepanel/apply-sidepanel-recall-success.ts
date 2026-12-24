/**
 * Side Panel runRecall 成功路径：推进 dialog / Outcome / 助手气泡 / 遥测。
 * 从 use-sidepanel-page 机械抽出；经注入 refs/回调突变，零行为。
 */
import { RECALL_RESULT_PAGE_SIZE } from '@/core/recall/build-recall-result'
import { extractMissNarrowExamples } from '@/core/recall/extract-composer-narrow-examples'
import { renderRecallFraming } from '@/core/recall/render-recall-framing'
import { resolveDeeperReadingTip } from '@/core/recall/resolve-deeper-reading-tip'
import { resolveRecallDegradedReason } from '@/core/recall/resolve-recall-degraded-reason'
import { shouldAutoOpenRecallResult } from '@/core/recall/recall-auto-open'
import type { RecallResult } from '@/core/recall/recall-result'
import type { RecallDialogState } from '@/core/recall/merge-recall-dialog-turn'
import { bucketSemanticNoteScore } from '@/core/recall/semantic-note-score-bucket'
import { markAccumulatedForDialogState } from '@/pages/sidepanel/cloneable-recall-dialog-accumulated'
import { createAssistantTurn } from '@/pages/sidepanel/build-assistant-turn'
import type { ConversationTurn } from '@/pages/sidepanel/recall-conversation-types'
import { commitRecallOutcomeLazy } from '@/pages/sidepanel/recall-outcome-lazy'
import {
  formatRankedReplyText,
  resolveExcludedEchoChips,
  resolveUnderstandingEchoChips,
  resolveListReplyText,
  toMatchCard
} from '@/pages/sidepanel/recall-result-card-helpers'
import { resolveSanePendingPlaceholders } from '@/pages/sidepanel/apply-sane-fusion-turn-update'
import type { PortraitPanelExposed } from '@/pages/sidepanel/portrait-panel-api'
import { buildPortraitSummaryViewModel } from '@/core/portrait/render-portrait-summary'
import { t } from '@/infrastructure/i18n/t'
import { markFirstRecallOpenDone } from '@/infrastructure/storage/first-recall-onboarding-storage'
import { navigateActiveTab, recordMemoryOpen } from '@/infrastructure/messaging/background-client'
import type { createRecallTelemetryRecorder } from '@/infrastructure/analytics/recall-telemetry-recorder'
import type { RecallWaitProgressSnapshot } from '@/core/recall/recall-telemetry-model'
import type { RecallOutcomeSessionState } from '@/core/recall/recall-outcome-session'
import type {
  RecallShellVaultState,
  RecallShellTextSegment
} from '@/core/recall/recall-shell-empty-copy'
import type { RecallDegradedReason } from '@/core/recall/resolve-recall-degraded-reason'
import type { Ref } from 'vue'

export type ApplySidepanelRecallSuccessDeps = {
  result: RecallResult
  trimmed: string
  priorUserUtterances: string[]
  dismissedIds: string[]
  contextStatusFields: { contextStatus?: string }
  progressRequestId: string
  completedWaitProgress: RecallWaitProgressSnapshot
  dialogState: Ref<RecallDialogState>
  consecutiveRecallMissCount: Ref<number>
  outcomeSession: Ref<RecallOutcomeSessionState>
  conversationTurns: Ref<ConversationTurn[]>
  signedIn: Ref<boolean | null>
  aiFeaturesEnabled: Ref<boolean | null>
  vaultState: Ref<RecallShellVaultState>
  voiceOpenAutoOpenAfterResult: Ref<boolean>
  portraitPanelRef: Ref<PortraitPanelExposed | null>
  recallTelemetry: ReturnType<typeof createRecallTelemetryRecorder>
  collectResultIdsFromRecall: (result: {
    topPick: RecallResult['topPick']
    alsoPossible: RecallResult['alsoPossible']
  }) => string[]
  resolveMissAssistantCopy: (input: {
    emptyKind?: string
    hasRelatedGuess: boolean
    vault: RecallShellVaultState
    clue: string
    usedRulesFallback?: boolean
    assistantReply?: string
    degradedReason?: RecallDegradedReason
    typeAnchor?: string
    hasTimeConstraint?: boolean
  }) => { text: string; textSegments?: RecallShellTextSegment[] }
  nextTurnId: () => string
  getLastSaneTelemetryKey: () => string | null
  setLastSaneTelemetryKey: (key: string | null) => void
}

/** 应用一轮成功 Recall 结果到会话 UI / Outcome / 遥测（含语音自动开页）。 */
export function applySidepanelRecallSuccess(deps: ApplySidepanelRecallSuccessDeps): void {
  const {
    result,
    trimmed,
    priorUserUtterances,
    dismissedIds,
    contextStatusFields,
    progressRequestId,
    completedWaitProgress,
    dialogState,
    consecutiveRecallMissCount,
    outcomeSession,
    conversationTurns,
    signedIn,
    aiFeaturesEnabled,
    vaultState,
    voiceOpenAutoOpenAfterResult,
    portraitPanelRef,
    recallTelemetry,
    collectResultIdsFromRecall,
    resolveMissAssistantCopy,
    nextTurnId,
    getLastSaneTelemetryKey,
    setLastSaneTelemetryKey
  } = deps

  // 成功且有合并 parsed 时推进会话（噪音拒绝 / 非召回无 parsed，不污染 prior）
  // markRaw：避免 topic.embedding（Float32Array）被 deep reactive，跟进轮次才能 sendMessage
  const nonRecallEmptyKind =
    result.emptyKind === 'chitchat' ||
    result.emptyKind === 'rejected_noise' ||
    result.emptyKind === 'crisis_support' ||
    result.emptyKind === 'portrait_inspect'
  if (result.parsed && !nonRecallEmptyKind) {
    // exhausted：保留计数，下一句「换一个」重复到顶文案（不循环回头）；其它行为空态仍清零
    // 已展示位数 = 本轮起点 + 本轮实际展示张数（下一批从其后接着，不按 +1 滑窗）
    const behaviorShownThisRound = (result.topPick ? 1 : 0) + result.alsoPossible.length
    const nextBehaviorShownCount = result.behaviorPreference
      ? result.behaviorPreference.shownOffset + behaviorShownThisRound
      : result.emptyKind === 'behavior_exhausted'
        ? (dialogState.value.behaviorShownCount ?? 0)
        : result.emptyKind === 'behavior_not_imported' ||
            result.emptyKind === 'behavior_empty' ||
            result.emptyKind === 'behavior_topic_unsupported'
          ? 0
          : (dialogState.value.behaviorShownCount ?? 0)
    // 主题切换：prior 只留本轮句，避免旧线索继续拼进下一轮
    const nextPriors = result.threadTopicSwitched
      ? [trimmed]
      : [...priorUserUtterances, trimmed].slice(-5)
    const nextReplyLang = result.threadTopicSwitched
      ? (result.replyLanguageSticky ?? undefined)
      : (result.replyLanguageSticky ?? dialogState.value.activeReplyLanguage)
    dialogState.value = {
      priorUserUtterances: nextPriors,
      accumulated: markAccumulatedForDialogState(result.parsed),
      dismissedIds,
      conditions: result.conditions ?? [],
      ...(nextBehaviorShownCount > 0 ? { behaviorShownCount: nextBehaviorShownCount } : {}),
      ...(nextReplyLang ? { activeReplyLanguage: nextReplyLang } : {})
    }
  } else if (result.replyLanguageSticky) {
    // 非召回 / 危机等未写 accumulated：仍钉会话语言
    dialogState.value = {
      ...dialogState.value,
      activeReplyLanguage: result.replyLanguageSticky
    }
  }

  const highlightClue = result.effectiveClue ?? result.clue
  const resultIds = collectResultIdsFromRecall(result)
  /** 试用配额用尽：登录入口；与 deeperReadingTip 互斥 */
  const showTrialSignInPrompt =
    result.understandSource === 'rules_fallback' &&
    (result.understandErrorKind === 'trial_quota_exhausted' ||
      result.understandErrorKind === 'anonymous_quota_exhausted')
  /** rules_fallback 结果轻提示；按失败 kind 诚实归因；断网 omit LLM（source=rules）不叠 */
  const deeperReadingTip =
    result.understandSource === 'rules_fallback' && !showTrialSignInPrompt
      ? resolveDeeperReadingTip(
          result.understandErrorKind ?? 'unknown',
          t,
          result.understandQuota,
          result.understandAuthSurface === 'trial' ? { authSurface: 'trial' } : undefined
        )
      : null
  const deeperReadingTipFields = deeperReadingTip !== null ? { deeperReadingTip } : {}
  const trialSignInFields = showTrialSignInPrompt ? { showTrialSignInPrompt: true as const } : {}
  /** 超长线索截断轻提示；与 deeperReadingTip 可叠加 */
  const clueTruncatedTipFields =
    result.clueTruncated === true ? { clueTruncatedTip: t('sidepanel_recall_clue_truncated') } : {}

  if (result.outcome === 'top_pick' || result.outcome === 'need_a_clue') {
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
    result.emptyKind === 'chitchat' ||
    result.emptyKind === 'crisis_support' ||
    result.emptyKind === 'portrait_inspect' ||
    result.emptyKind === 'vault_empty' ||
    result.emptyKind === 'rejected_noise'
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
      .then(settleResult => {
        if (settleResult.settleWritten) {
          outcomeSession.value = {
            ...outcomeSession.value,
            settleWriteDone: true
          }
        }
        recallTelemetry.recordUserConfirmed({
          label: settleResult.event.label,
          source: settleResult.event.source,
          ...(settleResult.event.confidence ? { confidence: settleResult.event.confidence } : {}),
          ...(settleResult.event.targetId ? { memoryItemId: settleResult.event.targetId } : {})
        })
      })
      .catch(() => {
        // 忽略
      })
  }

  if (result.outcome === 'top_pick') {
    const rankedCards = [
      ...(result.topPick ? [toMatchCard(result.topPick, highlightClue, { rank: 0 })] : []),
      ...result.alsoPossible.map((match, index) =>
        toMatchCard(match, highlightClue, {
          rank: (result.topPick ? 1 : 0) + index
        })
      )
    ]
    const total = result.totalRankedCount || rankedCards.length
    const visibleCount = Math.min(RECALL_RESULT_PAGE_SIZE, rankedCards.length)
    const envOrLlmFollowUp = result.assistantFollowUp
    const understandingEcho = resolveUnderstandingEchoChips(result.parsed)
    const excludedEcho = resolveExcludedEchoChips(result.parsed)
    const listReply = resolveListReplyText(
      result,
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
        ...(result.composerNarrowExamples?.length
          ? { composerNarrowExamples: result.composerNarrowExamples }
          : {}),
        ...(result.behaviorPreference && !result.behaviorPreference.exhausted
          ? { behaviorTryAnotherHint: t('behavior_pref_try_another_hint') }
          : {}),
        ...(() => {
          const saneSlots = resolveSanePendingPlaceholders(result)
          return saneSlots.pending
            ? {
                saneFusionPending: true,
                sanePlaceholderCount: saneSlots.placeholderCount
              }
            : {}
        })(),
        allowDismiss: rankedCards.length > 0 && !result.behaviorPreference
      })
    )
    // Getting Started Step 2：邻域出现即算「召回到信息」，不必再点开结果
    void markFirstRecallOpenDone().catch(() => {
      // 忽略：引导标记失败不影响结果展示
    })
  } else if (result.outcome === 'need_a_clue') {
    const llmFollowUp = result.assistantFollowUp
    const candidateCards = result.alsoPossible.map((match, index) =>
      toMatchCard(match, highlightClue, { rank: index })
    )
    const total = result.totalRankedCount || candidateCards.length
    const visibleCount = Math.min(RECALL_RESULT_PAGE_SIZE, candidateCards.length)
    const understandingEcho = resolveUnderstandingEchoChips(result.parsed)
    const excludedEcho = resolveExcludedEchoChips(result.parsed)
    const listReply = resolveListReplyText(
      result,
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
        ...(result.composerNarrowExamples?.length
          ? { composerNarrowExamples: result.composerNarrowExamples }
          : {}),
        ...(() => {
          const saneSlots = resolveSanePendingPlaceholders(result)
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
  } else if (result.emptyKind === 'portrait_inspect' && result.portraitSummary) {
    const portraitSummary = result.portraitSummary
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
      result.replyLanguageSticky === 'zh'
        ? ('zh_CN' as const)
        : result.replyLanguageSticky === 'en'
          ? ('en' as const)
          : undefined
    portraitPanelRef.value?.schedulePortraitClusterThenNarrative(
      turnId,
      portraitSummary,
      portraitView,
      portraitReplyLocale
    )
  } else {
    const relatedGuess = result.relatedGuess ?? null
    const usedRulesFallback = result.understandSource === 'rules_fallback'
    const degradedReason = resolveRecallDegradedReason({
      source: result.understandSource,
      mode: result.understandMode,
      signedIn: signedIn.value,
      aiFeaturesEnabled: aiFeaturesEnabled.value
    })
    const missTypeAnchor = result.parsed?.typeAnchor ?? result.parsed?.objectTypes?.[0]
    const missFallback = resolveMissAssistantCopy({
      ...(result.emptyKind !== undefined ? { emptyKind: result.emptyKind } : {}),
      hasRelatedGuess: relatedGuess !== null,
      vault: vaultState.value,
      clue: highlightClue,
      usedRulesFallback,
      ...(result.assistantReply !== undefined ? { assistantReply: result.assistantReply } : {}),
      ...(degradedReason ? { degradedReason } : {}),
      ...(missTypeAnchor ? { typeAnchor: missTypeAnchor } : {}),
      hasTimeConstraint: Boolean(result.parsed?.timeRange)
    })
    const understandingEcho = resolveUnderstandingEchoChips(result.parsed)
    const excludedEcho = resolveExcludedEchoChips(result.parsed)
    const omitUnderstood = Boolean(understandingEcho)
    const missFacts = result.recallFraming?.facts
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
          : result.recallFraming?.text.trim() && !omitUnderstood
            ? {
                text: result.recallFraming.text,
                recallFramingFacts: result.recallFraming.facts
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
    const missEmptyKind = result.emptyKind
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
            ...(result.parsed?.topic?.terms ? { topicTerms: result.parsed.topic.terms } : {})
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
    result.outcome === 'no_match' ? (result.relatedGuess ? 1 : 0) : result.totalRankedCount
  recallTelemetry.recordResultRendered({
    outcome: result.outcome,
    resultCount: renderedCount,
    ...(result.pipelineTiming ? { pipelineTiming: result.pipelineTiming } : {}),
    waitProgress: completedWaitProgress
  })
  // SANE：A0 交付记 pending/skipped/fallback；A1 终端态另记（去重键防同态双记）
  if (result.saneFusion) {
    const saneMeta = result.saneFusion
    const telemetryKey = `${progressRequestId}:${saneMeta.status}`
    if (getLastSaneTelemetryKey() !== telemetryKey) {
      setLastSaneTelemetryKey(telemetryKey)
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
  const renderedMatches = [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible]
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
    if (shouldAutoOpenRecallResult(result) && result.topPick) {
      const topCard = toMatchCard(result.topPick, highlightClue, { rank: 0 })
      if (topCard.url) {
        void navigateActiveTab({
          url: topCard.url,
          disposition: 'newForegroundTab'
        }).catch(() => {})
        void recordMemoryOpen({ id: topCard.id }).catch(() => {})
      }
    }
  }
}
