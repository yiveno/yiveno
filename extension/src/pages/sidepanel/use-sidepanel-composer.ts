/**
 * Side Panel Composer 输入域：线索框、页上下文、placeholder、追问芯片。
 * 从 use-sidepanel-page 机械抽出；跨域依赖经 DI，零行为。
 */
import { computed, nextTick, ref, watch, type ComputedRef, type Ref } from 'vue'
import { computeComposerPlaceholder } from '@/core/recall/compute-composer-placeholder'
import { extractComposerNarrowExamples } from '@/core/recall/extract-composer-narrow-examples'
import { resolveThreadFindTitle } from '@/core/recall/resolve-thread-anchor-label'
import { formatCluePlainForUserDisplay } from '@/core/recall/clue-plain-url'
import { getRecallPageContext } from '@/infrastructure/messaging/background-client'
import { subscribeActiveTabNavigation } from '@/infrastructure/browser/subscribe-active-tab-navigation'
import { t } from '@/infrastructure/i18n/t'
import type { PageContextMode } from '@/core/recall/page-context-mode'
import type { RecallSourceScope } from '@/core/recall/recall-source-scope'
import type { RecallDialogState } from '@/core/recall/merge-recall-dialog-turn'
import type { ConversationTurn, AssistantTurn } from '@/pages/sidepanel/recall-conversation-types'
import type RecallComposer from '@/pages/sidepanel/components/RecallComposer.vue'

export type UseSidepanelComposerOptions = {
  conversationTurns: Ref<ConversationTurn[]>
  dialogState: Ref<RecallDialogState>
  showOfflineBanner: ComputedRef<boolean>
}

/** Side Panel Composer：clue / 页上下文 / placeholder / 芯片填回。 */
export function useSidepanelComposer(options: UseSidepanelComposerOptions) {
  const { conversationTurns, dialogState, showOfflineBanner } = options

  /** placeholder 用：与 Recall 域 threadFindTitleDisplay 同公式（DI 共享 dialogState）。 */
  const threadFindTitleDisplayForPlaceholder = computed(() => {
    const title = resolveThreadFindTitle({
      priorUserUtterances: dialogState.value.priorUserUtterances,
      contentTerms: dialogState.value.accumulated?.contentTerms ?? []
    })
    return title ? formatCluePlainForUserDisplay(title) : null
  })

  const clue = ref('')
  const clueInputRef = ref<InstanceType<typeof RecallComposer> | null>(null)
  function setClueInputRef(el: InstanceType<typeof RecallComposer> | null): void {
    clueInputRef.value = el
  }
  const lastSentClue = ref('')

  /** §7.1 composer 页上下文（会话级；默认收起、三态单选 = none）。 */
  const pageContextDomain = ref<string | null>(null)
  const pageContextExpanded = ref(false)
  const pageContextMode = ref<PageContextMode>('none')
  /** 来源范围：默认全部；New find 复位。 */
  const recallSourceScope = ref<RecallSourceScope>('all')

  const isComposerProminent = computed(() => conversationTurns.value.length === 0)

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
      ...(threadFindTitleDisplayForPlaceholder.value
        ? { threadLabel: threadFindTitleDisplayForPlaceholder.value }
        : {})
    })

    if (result.messageArgs.length === 0) {
      return t(result.messageKey)
    }
    return t(result.messageKey, result.messageArgs)
  })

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

  /** New find / 会话复位时清页上下文与来源范围。 */
  function resetComposerSessionFields(): void {
    pageContextExpanded.value = false
    pageContextMode.value = 'none'
    recallSourceScope.value = 'all'
  }

  return {
    clue,
    clueInputRef,
    setClueInputRef,
    lastSentClue,
    pageContextDomain,
    pageContextExpanded,
    pageContextMode,
    recallSourceScope,
    isComposerProminent,
    composerPlaceholder,
    refreshPageContextDomain,
    handlePageContextExpanded,
    needsLivePageContextDomain,
    scheduleRefreshPageContextDomain,
    attachPageContextTabListeners,
    detachPageContextTabListeners,
    handleUseSuggestion,
    handleCorrectUnderstanding,
    resetComposerSessionFields
  }
}
