/**
 * Side Panel 结果卡交互：Show more、重复组折叠、打开原文、证据可见、dismiss。
 * 从 SidePanel.vue 机械抽出；须读/写壳响应式态，故为组合函数（非纯 helper）。
 * 纯派生见 recall-result-card-helpers.ts。
 */

import { computed, nextTick, type ComputedRef, type Ref, ref } from 'vue'

import { RECALL_RESULT_PAGE_SIZE } from '@/core/recall/build-recall-result'
import {
  applyUserConfirmToConditions,
  applyUserRefuteToConditions
} from '@/core/recall/condition-credibility'
import { extractMissNarrowExamples } from '@/core/recall/extract-composer-narrow-examples'
import {
  resolveNextRecallVisibleCount,
  type RecallShowMoreMode
} from '@/core/recall/recall-result-visible-count'
import type { RecallDialogState } from '@/core/recall/merge-recall-dialog-turn'
import type { RecallOutcomeSessionState } from '@/core/recall/recall-outcome-session'
import {
  commitRecallOutcomeLazy,
  recordOpenConfirmOutcomePairLazy
} from '@/pages/sidepanel/recall-outcome-lazy'
import {
  deleteMemoryItem,
  navigateActiveTab,
  portraitPromoteOnConfirm,
  portraitRefuteOnDismiss,
  recordMemoryOpen,
  recordRecallDismiss
} from '@/infrastructure/messaging/background-client'
import { markFirstRecallOpenDone } from '@/infrastructure/storage/first-recall-onboarding-storage'
import { t } from '@/infrastructure/i18n/t'
import type { createRecallTelemetryRecorder } from '@/infrastructure/analytics/recall-telemetry-recorder'
import type { RecallCardModel } from '@/pages/sidepanel/RecallResultCard.vue'
import type { ConversationTurn, AssistantTurn } from '@/pages/sidepanel/recall-conversation-types'
import {
  formatRankedReplyText,
  renderFramingWithShownCount
} from '@/pages/sidepanel/recall-result-card-helpers'

export type UseRecallResultCardsOptions = {
  conversationTurns: Ref<ConversationTurn[]>
  dialogState: Ref<RecallDialogState>
  outcomeSession: Ref<RecallOutcomeSessionState>
  clue: Ref<string>
  errorMessage: Ref<string>
  clueInputRef: Ref<{ focus?: () => void } | null>
  threadFindTitleDisplay: ComputedRef<string | null>
  recallTelemetry: ReturnType<typeof createRecallTelemetryRecorder>
  finalizeOpenDwell: () => void
  nextTurnId: () => string
  showToastSuccess?: (message: string) => void
}

export type UseRecallResultCardsResult = {
  expandedDuplicateGroupId: Ref<string | null>
  handleShowMoreMatches: (turnId: string, mode?: RecallShowMoreMode) => void
  toggleDuplicateGroup: (cardId: string) => void
  handleCardOpen: (payload: {
    id: string
    url: string
    openInNewTab: boolean
    rank?: number
  }) => void
  handleEvidenceVisible: (payload: {
    memoryItemId: string
    rank: number
    ecs: number
    reasonCodes?: string[]
    anchor?: string
  }) => void
  handleDismissCandidates: () => Promise<void>
  handleRecallResultOpen: (
    memoryItemId: string,
    openUrl: string,
    openInNewTab?: boolean,
    rank?: number
  ) => void
  deleteConfirmOpen: ComputedRef<boolean>
  deleteConfirmLoading: Ref<boolean>
  deleteConfirmError: Ref<string>
  deleteConfirmTitle: ComputedRef<string>
  deleteConfirmBody: ComputedRef<string>
  deleteConfirmLabel: ComputedRef<string>
  handleCardRequestDelete: (card: RecallCardModel) => void
  closeCardDeleteConfirm: () => void
  confirmCardDelete: () => Promise<void>
}

/** Side Panel 结果卡交互（须 shell 响应式态）。 */
export function useRecallResultCards(
  options: UseRecallResultCardsOptions
): UseRecallResultCardsResult {
  const {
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
    showToastSuccess
  } = options

  /** 当前展开的重复组代表 id；同时只展开一组。 */
  const expandedDuplicateGroupId = ref<string | null>(null)
  /** 单卡悬停删除待确认条目。 */
  const pendingDeleteCard = ref<RecallCardModel | null>(null)
  const deleteConfirmLoading = ref(false)
  const deleteConfirmError = ref('')
  const deleteConfirmOpen = computed(() => pendingDeleteCard.value !== null)
  const deleteConfirmTitle = computed(() =>
    pendingDeleteCard.value?.itemKind === 'bookmark'
      ? t('recall_card_delete_bookmark_title')
      : t('detail_delete')
  )
  const deleteConfirmBody = computed(() =>
    pendingDeleteCard.value?.itemKind === 'bookmark'
      ? t('recall_card_delete_bookmark_confirm')
      : t('vault_delete_confirm')
  )
  const deleteConfirmLabel = computed(() =>
    pendingDeleteCard.value?.itemKind === 'bookmark'
      ? t('recall_card_delete_bookmark_title')
      : t('detail_delete')
  )

  function handleCardRequestDelete(card: RecallCardModel): void {
    if (deleteConfirmLoading.value) {
      return
    }
    deleteConfirmError.value = ''
    pendingDeleteCard.value = card
  }

  function closeCardDeleteConfirm(): void {
    if (deleteConfirmLoading.value) {
      return
    }
    pendingDeleteCard.value = null
    deleteConfirmError.value = ''
  }

  function pruneDeletedCardFromList(
    cards: RecallCardModel[],
    deletedId: string
  ): RecallCardModel[] {
    const next: RecallCardModel[] = []
    for (const card of cards) {
      if (card.id === deletedId) {
        continue
      }
      if (card.siblings && card.siblings.length > 0) {
        const nextSiblings = card.siblings.filter(sibling => sibling.id !== deletedId)
        if (nextSiblings.length !== card.siblings.length) {
          const nextTotal = Math.max(1, (card.duplicateTotalCount ?? nextSiblings.length + 1) - 1)
          const updated: RecallCardModel = { ...card }
          if (nextTotal >= 2 && nextSiblings.length > 0) {
            updated.duplicateTotalCount = nextTotal
            updated.siblings = nextSiblings
          } else {
            delete updated.duplicateTotalCount
            delete updated.duplicateLabel
            delete updated.siblings
          }
          next.push(updated)
          continue
        }
      }
      next.push(card)
    }
    return next
  }

  function removeDeletedCardFromTurns(deletedId: string): void {
    if (expandedDuplicateGroupId.value === deletedId) {
      expandedDuplicateGroupId.value = null
    }
    conversationTurns.value = conversationTurns.value.map(turn => {
      if (turn.role !== 'assistant') {
        return turn
      }
      let changed = false
      const nextTurn: AssistantTurn = { ...turn }
      if (turn.primaryCard?.id === deletedId) {
        nextTurn.primaryCard = null
        changed = true
      }
      if (turn.relatedGuessCard?.id === deletedId) {
        nextTurn.relatedGuessCard = null
        changed = true
      }
      if (turn.candidateCards && turn.candidateCards.length > 0) {
        const pruned = pruneDeletedCardFromList(turn.candidateCards, deletedId)
        if (pruned !== turn.candidateCards) {
          const removedTopLevel = turn.candidateCards.length - pruned.length
          nextTurn.candidateCards = pruned
          if (removedTopLevel > 0) {
            if (nextTurn.rankedTotalCount !== undefined) {
              nextTurn.rankedTotalCount = Math.max(0, nextTurn.rankedTotalCount - removedTopLevel)
            }
            if (nextTurn.visibleCount !== undefined) {
              nextTurn.visibleCount = Math.min(nextTurn.visibleCount, pruned.length)
            }
          }
          changed = true
        }
      }
      return changed ? nextTurn : turn
    })
  }

  async function confirmCardDelete(): Promise<void> {
    const target = pendingDeleteCard.value
    if (!target || deleteConfirmLoading.value) {
      return
    }
    deleteConfirmLoading.value = true
    deleteConfirmError.value = ''
    try {
      const response = await deleteMemoryItem({ id: target.id })
      if (!response.ok && response.errorCode !== 'MEMORY_NOT_FOUND') {
        deleteConfirmError.value = t('vault_delete_failed')
        return
      }
      removeDeletedCardFromTurns(target.id)
      pendingDeleteCard.value = null
      showToastSuccess?.(t('vault_delete_success'))
    } catch {
      deleteConfirmError.value = t('vault_delete_failed')
    } finally {
      deleteConfirmLoading.value = false
    }
  }

  /** Show more 单入口：再展一页 / 展完 / 收回到默认页，并刷新文案区间。 */
  function handleShowMoreMatches(turnId: string, mode: RecallShowMoreMode = 'page'): void {
    conversationTurns.value = conversationTurns.value.map(turn => {
      if (turn.role !== 'assistant' || turn.id !== turnId) {
        return turn
      }
      const total = turn.candidateCards?.length ?? 0
      if (total === 0) {
        return turn
      }
      const currentVisible = turn.visibleCount ?? RECALL_RESULT_PAGE_SIZE
      const nextVisible = resolveNextRecallVisibleCount(currentVisible, total, mode)
      const rankedTotal = turn.rankedTotalCount ?? total
      const omitUnderstood = (turn.understandingEcho?.length ?? 0) > 0
      const hasCards =
        Boolean(turn.primaryCard) ||
        Boolean(turn.relatedGuessCard) ||
        (turn.candidateCards?.length ?? 0) > 0
      // 有卡时 omitCounts：Framing 正文不含随可见数变化的 P6；保留既有 text
      //（行为路径的 .text 基线也不会被 facts 通用 P2+P4 盖掉）。
      const nextText =
        turn.recallFramingFacts !== undefined && !hasCards
          ? renderFramingWithShownCount(turn.recallFramingFacts, rankedTotal, nextVisible, {
              omitUnderstood,
              omitCounts: false
            })
          : hasCards
            ? turn.text
            : turn.tone === 'confident'
              ? formatRankedReplyText(rankedTotal, nextVisible)
              : turn.text
      return {
        ...turn,
        visibleCount: nextVisible,
        ...(turn.tone === 'confident' || turn.recallFramingFacts !== undefined
          ? { text: nextText }
          : {})
      }
    })
  }

  function toggleDuplicateGroup(cardId: string): void {
    expandedDuplicateGroupId.value = expandedDuplicateGroupId.value === cardId ? null : cardId
  }

  function handleCardOpen(payload: {
    id: string
    url: string
    openInNewTab: boolean
    rank?: number
  }): void {
    handleRecallResultOpen(payload.id, payload.url, payload.openInNewTab, payload.rank)
  }

  function handleEvidenceVisible(payload: {
    memoryItemId: string
    rank: number
    ecs: number
    reasonCodes?: string[]
    anchor?: string
  }): void {
    recallTelemetry.recordEvidenceVisible(payload)
  }

  /** 「都不是这些」：写否定反馈，保留 accumulated，会话 dismissedIds 并集后再请补线索。 */
  async function handleDismissCandidates(): Promise<void> {
    const lastAssistant = [...conversationTurns.value]
      .reverse()
      .find((turn): turn is AssistantTurn => turn.role === 'assistant' && turn.allowDismiss)

    if (!lastAssistant) {
      return
    }

    // 全池否定：取 candidateCards 全量（非 visible 切片）。
    // relatedGuessCard 仅 miss 轮出现；dismiss 只在 allowDismiss 的 top_pick/need_a_clue 轮，故不纳入。
    const ids = [
      ...(lastAssistant.primaryCard ? [lastAssistant.primaryCard.id] : []),
      ...(lastAssistant.candidateCards ?? []).map(c => c.id)
    ]

    if (ids.length > 0) {
      // dismiss：会话 conditions 矛盾 -0.10（整池无可归因值 → 全部施矛盾）
      const nextConditions = applyUserRefuteToConditions(dialogState.value.conditions)
      dialogState.value = {
        ...dialogState.value,
        dismissedIds: [...new Set([...dialogState.value.dismissedIds, ...ids])],
        conditions: nextConditions
      }
      // B 层：若存在对应画像事实，矛盾 -0.10（与 A 层分开；失败不挡 dismiss）
      void portraitRefuteOnDismiss({ conditions: nextConditions }).catch(() => {})
      outcomeSession.value = {
        ...outcomeSession.value,
        dismissedPending: true,
        sawNoMatchFinal: false,
        resultIds: ids
      }
      void recordRecallDismiss({ ids }).catch(() => {
        // 忽略：反馈失败不阻塞继续补线索
      })
      void commitRecallOutcomeLazy({
        state: outcomeSession.value,
        reason: 'dismiss'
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
          // 忽略：Outcome 日志失败不挡 dismiss
        })
    }

    conversationTurns.value = conversationTurns.value.map(turn => {
      if (turn.role === 'assistant' && turn.id === lastAssistant.id) {
        return { ...turn, allowDismiss: false }
      }
      return turn
    })

    // 基于已排除候选抽细化词（禁止写死站点/原文问卷）
    const dismissCards = [
      ...(lastAssistant.primaryCard ? [lastAssistant.primaryCard] : []),
      ...(lastAssistant.candidateCards ?? [])
    ]
    const dismissHints: string[] = []
    for (const card of dismissCards) {
      if (dismissHints.length >= 2) {
        break
      }
      const words = extractMissNarrowExamples({
        guessCard: {
          title: card.title,
          subtitle: card.subtitle,
          ...(card.excerpt ? { excerpt: card.excerpt } : {}),
          ...(card.note ? { note: card.note } : {})
        },
        clueText: outcomeSession.value.effectiveClue || ''
      })
      for (const word of words) {
        if (dismissHints.length >= 2) {
          break
        }
        if (!dismissHints.some(h => h.toLowerCase() === word.toLowerCase())) {
          dismissHints.push(word)
        }
      }
    }
    const dismissText =
      dismissHints.length > 0
        ? t('popup_reply_after_dismiss_with_hint', dismissHints[0]!)
        : t('popup_reply_after_dismiss')
    const dismissSuggestions =
      dismissHints.length > 0
        ? dismissHints.map((word, index) => ({
            id: `dismiss-narrow-${index}`,
            label: t('popup_miss_narrow_chip', word),
            value: word
          }))
        : undefined

    conversationTurns.value.push({
      id: nextTurnId(),
      role: 'assistant',
      tone: 'miss',
      text: dismissText,
      systemNote: t('popup_dismiss_note_all', String(ids.length)),
      contextStatus: threadFindTitleDisplay.value
        ? t('popup_session_status_continuing_threaded', threadFindTitleDisplay.value)
        : t('popup_session_status_continuing'),
      ...(dismissSuggestions ? { suggestions: dismissSuggestions } : {}),
      allowDismiss: false
    })

    errorMessage.value = ''
    clue.value = ''
    await nextTick()
    clueInputRef.value?.focus?.()
  }

  /** 打开结果：默认当前活动标签；⌘/Ctrl+点击新开。写 explore open + 点击确认对。 */
  function handleRecallResultOpen(
    memoryItemId: string,
    openUrl: string,
    openInNewTab = false,
    rank?: number
  ): void {
    recallTelemetry.recordSourceOpened({
      memoryItemId,
      ...(rank !== undefined ? { rank } : {})
    })
    void markFirstRecallOpenDone().catch(() => {
      // 忽略：引导标记失败不影响打开
    })
    finalizeOpenDwell()
    // 打开结果：跨类佐证 +0.15（无可归因条件值 → 全部条件加跨类）
    if (dialogState.value.conditions.length > 0) {
      const nextConditions = applyUserConfirmToConditions(dialogState.value.conditions)
      dialogState.value = {
        ...dialogState.value,
        conditions: nextConditions
      }
      // B 层晋升：确认即晋升（失败不挡打开）
      void portraitPromoteOnConfirm({ conditions: nextConditions }).catch(() => {})
    }
    outcomeSession.value = {
      ...outcomeSession.value,
      opens: [...outcomeSession.value.opens, { id: memoryItemId, at: new Date().toISOString() }]
    }
    const confirmClue = outcomeSession.value.effectiveClue.trim()
    if (confirmClue) {
      void recordOpenConfirmOutcomePairLazy({
        effectiveClue: confirmClue,
        targetId: memoryItemId
      }).catch(() => {
        // 忽略：确认对写入失败不影响打开
      })
    }
    void navigateActiveTab({
      url: openUrl,
      disposition: openInNewTab ? 'newForegroundTab' : 'currentTab'
    }).catch(() => {
      // 忽略：导航失败不打断会话；用户可再点
    })
    if (openUrl.includes('/detail.html')) {
      return
    }
    void recordMemoryOpen({ id: memoryItemId }).catch(() => {
      // 忽略：打开记录失败不影响用户跳转
    })
  }

  return {
    expandedDuplicateGroupId,
    handleShowMoreMatches,
    toggleDuplicateGroup,
    handleCardOpen,
    handleEvidenceVisible,
    handleDismissCandidates,
    handleRecallResultOpen,
    deleteConfirmOpen,
    deleteConfirmLoading,
    deleteConfirmError,
    deleteConfirmTitle,
    deleteConfirmBody,
    deleteConfirmLabel,
    handleCardRequestDelete,
    closeCardDeleteConfirm,
    confirmCardDelete
  }
}
