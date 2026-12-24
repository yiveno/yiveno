/**
 * Side Panel Outcome 出口条 UI：候选、文案、键盘导航。
 * 从 use-sidepanel-recall 机械抽出；零行为。
 */
import { computed, type Ref } from 'vue'
import { t } from '@/infrastructure/i18n/t'
import type { ConversationTurn } from '@/pages/sidepanel/recall-conversation-types'
import type { RecallOutcomeSessionState } from '@/core/recall/recall-outcome-session'
import {
  resolveOutcomeExitCurrentIndex,
  resolveOutcomeExitPickIndex,
  resolveOutcomeExitTabbableIndex
} from '@/pages/sidepanel/outcome-exit-picks-keyboard'

export type UseSidepanelOutcomeExitUiOptions = {
  conversationTurns: Ref<ConversationTurn[]>
  outcomeSession: Ref<RecallOutcomeSessionState>
  selectedExitFoundId: Ref<string | null>
}

/** Outcome 出口条展示与 listbox 键盘。 */
export function useSidepanelOutcomeExitUi(options: UseSidepanelOutcomeExitUiOptions) {
  const { conversationTurns, outcomeSession, selectedExitFoundId } = options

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

  return {
    outcomeExitCandidates,
    outcomeExitDisplayCandidates,
    outcomeExitPromptText,
    showOutcomeExitPickList,
    outcomeExitTabbableIndex,
    handleOutcomeExitPicksKeyDown
  }
}
