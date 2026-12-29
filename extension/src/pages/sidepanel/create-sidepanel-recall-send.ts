/**
 * Side Panel 发送 / 软岔路口 / 理解回声（从 use-sidepanel-recall 抽出；零行为）。
 */
import { nextTick, type ComputedRef, type Ref } from 'vue'
import { detectCrisisInput } from '@/core/recall/l0-pre-router/detect-crisis-input'
import {
  collectThreadAnchorTerms,
  shouldOfferThreadPivotConfirm
} from '@/core/recall/should-offer-thread-pivot-confirm'
import { markAccumulatedForDialogState } from '@/pages/sidepanel/cloneable-recall-dialog-accumulated'
import { restoreExcludedContentTermInParsed } from '@/core/recall/exclude-content-terms'
import { synthesizeEchoContentTermExcludeClue } from '@/core/recall/synthesize-echo-correction-clue'
import type { ConversationTurn } from '@/pages/sidepanel/recall-conversation-types'
import type { RecallDialogState } from '@/core/recall/merge-recall-dialog-turn'
import type { RecallResult } from '@/core/recall/recall-result'
import type { RecallOutcomeSessionState } from '@/core/recall/recall-outcome-session'
import { t } from '@/infrastructure/i18n/t'
import type RecallComposer from '@/pages/sidepanel/components/RecallComposer.vue'

export type CreateSidepanelRecallSendDeps = {
  clue: Ref<string>
  clueInputRef: Ref<InstanceType<typeof RecallComposer> | null>
  lastSentClue: Ref<string>
  lastSubmitAtMs: Ref<number | null>
  stickToBottom: Ref<boolean>
  conversationTurns: Ref<ConversationTurn[]>
  dialogState: Ref<RecallDialogState>
  outcomeSession: Ref<RecallOutcomeSessionState>
  showOutcomeExitStrip: Ref<boolean>
  showThreadPivotStrip: Ref<boolean>
  pendingPivotClue: Ref<string | null>
  hasActiveFindSession: ComputedRef<boolean>
  expandedDuplicateGroupId: Ref<string | null>
  clearVoiceRecallAutoFlags: () => void
  dismissFirstDataEncouragement: () => void
  clearThreadPivotStrip: () => void
  completeNewFindSession: (reason: string) => Promise<void>
  nextTurnId: () => string
  runRecall: (trimmedClue: string, options?: { seedResult?: RecallResult }) => Promise<void>
  autoSubmitPrefillClueBox: { current: (clueText: string) => void }
}

/** 构造发送链与软岔路口 / 回声动作。 */
export function createSidepanelRecallSend(deps: CreateSidepanelRecallSendDeps) {
  async function handleSendTurn(
    overrideClue?: string,
    sendOptions?: { skipPivotCheck?: boolean }
  ): Promise<void> {
    const trimmed = (overrideClue ?? deps.clue.value).trim()
    if (!trimmed) {
      return
    }
    // 提交线索时收起首次有数据鼓励（只出现一次；storage 已 mark）
    deps.dismissFirstDataEncouragement()
    // 出口条开着时先按 skip 结算并重置会话，再继续本轮发送（线索不丢）
    if (deps.showOutcomeExitStrip.value) {
      await deps.completeNewFindSession('exit_skip')
    }

    // 危机优先于一切交互条：命中则直接发送，不弹 / 不暂存 ThreadPivot
    if (!sendOptions?.skipPivotCheck && detectCrisisInput(trimmed)) {
      if (deps.showThreadPivotStrip.value) {
        deps.clearThreadPivotStrip()
      }
      await commitSendTurn(trimmed)
      return
    }

    // 确认条已开：再发送只更新暂存线索，仍等用户点选（语音自动提交被截断 → 清标志）
    if (deps.showThreadPivotStrip.value && !sendOptions?.skipPivotCheck) {
      deps.pendingPivotClue.value = trimmed
      deps.clue.value = ''
      deps.clearVoiceRecallAutoFlags()
      return
    }

    if (!sendOptions?.skipPivotCheck && deps.hasActiveFindSession.value) {
      const anchorTerms = collectThreadAnchorTerms({
        contentTerms: deps.dialogState.value.accumulated?.contentTerms ?? [],
        priorUserUtterances: deps.dialogState.value.priorUserUtterances
      })
      if (
        shouldOfferThreadPivotConfirm({
          clue: trimmed,
          anchorTerms,
          lastSubmitAtMs: deps.lastSubmitAtMs.value,
          nowMs: Date.now()
        })
      ) {
        deps.pendingPivotClue.value = trimmed
        deps.showThreadPivotStrip.value = true
        deps.clue.value = ''
        deps.clearVoiceRecallAutoFlags()
        return
      }
    }

    await commitSendTurn(trimmed)
  }

  deps.autoSubmitPrefillClueBox.current = (clueText: string) => {
    void handleSendTurn(clueText, { skipPivotCheck: true })
  }

  /** 真正推入用户气泡并召回（已过软岔路口或芯片跳过）。 */
  async function commitSendTurn(
    trimmedClue: string,
    commitOptions?: { seedResult?: RecallResult }
  ): Promise<void> {
    const trimmed = trimmedClue.trim()
    if (!trimmed) {
      return
    }

    deps.lastSentClue.value = trimmed
    deps.lastSubmitAtMs.value = Date.now()

    // 发送后强制黏底，保证看见待回复与结果
    deps.stickToBottom.value = true

    deps.conversationTurns.value.push({
      id: deps.nextTurnId(),
      role: 'user',
      text: trimmed
    })

    // 发送后清空输入，避免 no_match 文案仍依赖输入态
    deps.clue.value = ''

    // 发送瞬间钉回编辑器，便于改发；出口条 early-return 不走此路径
    void nextTick(() => {
      deps.clueInputRef.value?.focus()
    })

    deps.expandedDuplicateGroupId.value = null
    await deps.runRecall(trimmed, commitOptions)
  }

  /** 软岔路口：继续 refine 当前线程。 */
  function handleThreadPivotContinue(): void {
    const pending = deps.pendingPivotClue.value?.trim() ?? ''
    deps.clearThreadPivotStrip()
    if (!pending) {
      return
    }
    void commitSendTurn(pending)
  }

  /** 软岔路口：开新找后再以暂存线索首轮召回（跳过出口条，避免打断发送）。 */
  async function handleThreadPivotNew(): Promise<void> {
    const pending = deps.pendingPivotClue.value?.trim() ?? ''
    deps.clearThreadPivotStrip()
    await deps.completeNewFindSession('thread_pivot_new')
    if (!pending) {
      return
    }
    await commitSendTurn(pending)
  }

  /** 软岔路口：把暂存线索放回输入框，不发送。 */
  function handleThreadPivotEdit(): void {
    const pending = deps.pendingPivotClue.value ?? ''
    deps.clearThreadPivotStrip()
    deps.clue.value = pending
    void nextTick(() => {
      deps.clueInputRef.value?.focus()
    })
  }

  /** 软岔路口：丢弃暂存，不发送。 */
  function handleThreadPivotDismiss(): void {
    deps.clearThreadPivotStrip()
  }

  /**
   * 理解回声内容词排除：合成排除线索（i18n）立刻 refine 发送（跳过软岔路口），不填 composer。
   * 检索侧仍走 excludeContentTerms 硬过滤既有链。
   */
  function handleExcludeUnderstandingTerm(term: string): void {
    const clueText = synthesizeEchoContentTermExcludeClue(term, t)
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
    const acc = deps.dialogState.value.accumulated
    if (!acc) {
      return
    }
    const nextAccumulated = restoreExcludedContentTermInParsed(acc, trimmed)
    deps.dialogState.value = {
      ...deps.dialogState.value,
      accumulated: markAccumulatedForDialogState(nextAccumulated)
    }
    const nextClue =
      nextAccumulated.contentTerms.filter(Boolean).join(' ').trim() ||
      (deps.outcomeSession.value.effectiveClue || deps.lastSentClue.value || '').trim()
    if (!nextClue) {
      return
    }
    deps.stickToBottom.value = true
    deps.lastSentClue.value = nextClue
    deps.lastSubmitAtMs.value = Date.now()
    void deps.runRecall(nextClue)
  }

  return {
    handleSendTurn,
    commitSendTurn,
    handleThreadPivotContinue,
    handleThreadPivotNew,
    handleThreadPivotEdit,
    handleThreadPivotDismiss,
    handleExcludeUnderstandingTerm,
    handleRestoreExcludedTerm
  }
}
