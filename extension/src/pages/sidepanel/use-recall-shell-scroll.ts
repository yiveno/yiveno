/**
 * Side Panel 滚动胶水：黏底、邻域锚点、body ResizeObserver。
 * 浮底间隙改 CSS anchor（`--recall-float-dock` + `anchor-size`）；本文件只保留黏底与会话滚动策略。
 */

import { nextTick, ref, watch, type Ref } from 'vue'

import type { ConversationTurn } from '@/pages/sidepanel/recall-conversation-types'
import {
  createRecallShellScrollListener,
  readRecallShellScrollState,
  scheduleRecallShellScrollChildToStart,
  scheduleRecallShellScrollToBottom,
  type RecallShellScrollState
} from '@/pages/sidepanel/recall-shell-scroll'

export type UseRecallShellScrollOptions = {
  recallBodyRef: Ref<HTMLElement | null>
  conversationTurns: Ref<ConversationTurn[]>
  isRecallRefreshing: Ref<boolean>
}

export type UseRecallShellScrollResult = {
  stickToBottom: Ref<boolean>
  recallShellScrollListener: (event: Event) => void
  scrollRecallToBottom: () => void
  scrollRecallAfterConversationUpdate: () => void
  /** AppScrollJump 置顶后：取消黏底 */
  markScrollJumpedToTop: () => void
  /** AppScrollJump 置底后：打开黏底 */
  markScrollJumpedToBottom: () => void
  syncRecallShellScrollState: () => void
}

/** Side Panel 会话区滚动胶水（模板 ref 仍由壳持有）。 */
export function useRecallShellScroll(
  options: UseRecallShellScrollOptions
): UseRecallShellScrollResult {
  const { recallBodyRef, conversationTurns, isRecallRefreshing } = options

  /** 靠近底部时跟随新消息；用户上翻后暂停。 */
  const stickToBottom = ref(true)
  let recallBodyResizeObserver: ResizeObserver | null = null
  /** 合并 ResizeObserver → 下一帧布局同步，避免 loop 警告。 */
  let recallBodyResizeRaf: number | null = null

  function applyRecallShellScrollState(state: RecallShellScrollState): void {
    stickToBottom.value = state.nearBottom
  }

  function syncRecallShellScrollState(): void {
    const element = recallBodyRef.value
    if (!element) {
      return
    }
    applyRecallShellScrollState(readRecallShellScrollState(element))
  }

  const recallShellScrollListener = createRecallShellScrollListener(applyRecallShellScrollState)

  function scrollRecallToBottom(): void {
    scheduleRecallShellScrollToBottom(
      () => recallBodyRef.value,
      () => stickToBottom.value
    )
    requestAnimationFrame(() => {
      syncRecallShellScrollState()
    })
  }

  /** 最新助手轮是否带可点选邻域卡（有卡时滚锚点，勿盲黏底把首卡顶出视口）。 */
  function latestAssistantHasResultCards(): boolean {
    for (let index = conversationTurns.value.length - 1; index >= 0; index -= 1) {
      const turn = conversationTurns.value[index]
      if (!turn || turn.role !== 'assistant') {
        continue
      }
      if (turn.primaryCard || turn.relatedGuessCard || (turn.candidateCards?.length ?? 0) > 0) {
        return true
      }
      return false
    }
    return false
  }

  function lastNeighborhoodAnchor(): HTMLElement | null {
    const root = recallBodyRef.value
    if (!root) {
      return null
    }
    const anchors = root.querySelectorAll<HTMLElement>('[data-recall-neighborhood-anchor]')
    return anchors.length > 0 ? (anchors.item(anchors.length - 1) ?? null) : null
  }

  /**
   * 会话更新后滚动：
   * - 等待态：黏底（看见进展）
   * - 有邻域卡：取消黏底并滚到邻域锚点（避免迟到的 scrollToBottom 把首卡顶出视口）
   * - 无卡终局：仍黏底（若用户未上滚）
   * 用户已上滚且无「有卡需对位」时不抢滚动。
   */
  function scrollRecallAfterConversationUpdate(): void {
    if (isRecallRefreshing.value) {
      if (stickToBottom.value) {
        scrollRecallToBottom()
      }
      return
    }
    if (latestAssistantHasResultCards()) {
      // 先关黏底，让等待期已排队的 scheduleRecallShellScrollToBottom 在 rAF 里 no-op
      stickToBottom.value = false
      scheduleRecallShellScrollChildToStart(
        () => recallBodyRef.value,
        () => lastNeighborhoodAnchor(),
        () => !isRecallRefreshing.value
      )
      requestAnimationFrame(() => {
        syncRecallShellScrollState()
      })
      return
    }
    if (stickToBottom.value) {
      scrollRecallToBottom()
    }
  }

  function markScrollJumpedToTop(): void {
    stickToBottom.value = false
    requestAnimationFrame(() => {
      syncRecallShellScrollState()
    })
  }

  function markScrollJumpedToBottom(): void {
    stickToBottom.value = true
    requestAnimationFrame(() => {
      syncRecallShellScrollState()
    })
  }

  /**
   * 仅在「轮次数 / 刷新态」变化时滚会话（新找、结果落地）。
   * 必须用多源浅比较：禁止 `() => [length, flag]` 数组字面量——
   * show-more 等同 length 的 map 替换也会因新数组引用误触发，
   * 进而 scheduleRecallShellScrollChildToStart 把邻域锚点拽回视口顶（H8）。
   */
  watch([() => conversationTurns.value.length, isRecallRefreshing], async () => {
    await nextTick()
    // 邻域卡挂载可能再晚一拍；多等一帧 DOM，减少锚点 query 空窗
    await nextTick()
    scrollRecallAfterConversationUpdate()
    syncRecallShellScrollState()
  })

  watch(recallBodyRef, (element, _previous, onCleanup) => {
    recallBodyResizeObserver?.disconnect()
    recallBodyResizeObserver = null
    if (!element) {
      return
    }
    syncRecallShellScrollState()
    if (typeof ResizeObserver === 'undefined') {
      return
    }
    recallBodyResizeObserver = new ResizeObserver(() => {
      // 同步写 Vue refs 会再触发布局；合并到下一帧，避免 RO loop 警告
      if (recallBodyResizeRaf != null) {
        return
      }
      recallBodyResizeRaf = requestAnimationFrame(() => {
        recallBodyResizeRaf = null
        syncRecallShellScrollState()
      })
    })
    recallBodyResizeObserver.observe(element)
    onCleanup(() => {
      if (recallBodyResizeRaf != null) {
        cancelAnimationFrame(recallBodyResizeRaf)
        recallBodyResizeRaf = null
      }
      recallBodyResizeObserver?.disconnect()
      recallBodyResizeObserver = null
    })
  })

  return {
    stickToBottom,
    recallShellScrollListener,
    scrollRecallToBottom,
    scrollRecallAfterConversationUpdate,
    markScrollJumpedToTop,
    markScrollJumpedToBottom,
    syncRecallShellScrollState
  }
}
