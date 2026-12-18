/**
 * 将 SANE A1 补位结果写回助手轮（纯函数；供 Side Panel 消费）。
 */

import { RECALL_RESULT_PAGE_SIZE } from '@/core/recall/build-recall-result'
import { planSaneResultSlots } from '@/core/recall/sane/sane-result-slots'
import type { RecallResult } from '@/core/recall/recall-result'
import type { AssistantTurn } from '@/pages/sidepanel/recall-conversation-types'
import type { RecallCardModel } from '@/pages/sidepanel/RecallResultCard.vue'

export type SaneFusionTurnCardBuilder = (
  match: NonNullable<RecallResult['topPick']>,
  rank: number
) => RecallCardModel

/**
 * 是否接受本轮 SANE 补位推送（独立守卫；与可见进度 requestId 解耦）。
 * 过期补位（新一轮已开始 / 守卫已清）→ 丢弃。
 */
export function shouldAcceptSaneFusionUpdate(
  activeGuardId: string | null | undefined,
  payloadRequestId: string
): boolean {
  if (!activeGuardId || !payloadRequestId) return false
  return activeGuardId === payloadRequestId
}

/**
 * 从 RecallResult 抽出 UI 实际渲染的有序候选（topPick ⊕ alsoPossible）。
 * need_a_clue 写回后 top1 在 alsoPossible；此处统一拼接，防再吞。
 */
export function rankedMatchesForSaneTurn(
  result: RecallResult
): NonNullable<RecallResult['topPick']>[] {
  return [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible]
}

/**
 * 用融合后的 RecallResult 重写邻域卡；清掉 pending/占位灰块。
 * 非助手轮原样返回。
 */
export function applySaneFusionTurnUpdate(
  turn: AssistantTurn,
  result: RecallResult,
  toCard: SaneFusionTurnCardBuilder
): AssistantTurn {
  if (result.outcome === 'no_match' && !result.topPick && result.alsoPossible.length === 0) {
    return {
      ...turn,
      tone: 'miss',
      primaryCard: null,
      candidateCards: [],
      visibleCount: 0,
      rankedTotalCount: 0,
      saneFusionPending: false,
      sanePlaceholderCount: 0,
      allowDismiss: false,
      ...(result.recallFraming?.text ? { text: result.recallFraming.text } : {}),
      ...(result.recallFraming?.facts ? { recallFramingFacts: result.recallFraming.facts } : {})
    }
  }

  const ranked = rankedMatchesForSaneTurn(result)
  const cards = ranked.map((match, index) => toCard(match, index))
  const total = result.totalRankedCount || cards.length
  const visibleCount = Math.min(RECALL_RESULT_PAGE_SIZE, cards.length)
  const slots = planSaneResultSlots({
    rankedCount: visibleCount,
    pending: false
  })

  const { primaryCard: _primary, ...turnRest } = turn
  return {
    ...turnRest,
    tone: result.outcome === 'top_pick' ? 'confident' : 'uncertain',
    candidateCards: cards,
    visibleCount,
    rankedTotalCount: total,
    saneFusionPending: false,
    sanePlaceholderCount: slots.placeholderSlots,
    allowDismiss: cards.length > 0 && !result.behaviorPreference,
    ...(result.recallFraming?.text ? { text: result.recallFraming.text } : {}),
    ...(result.recallFraming?.facts ? { recallFramingFacts: result.recallFraming.facts } : {})
  }
}

/** 从 A0 结果算 pending 占位槽数。 */
export function resolveSanePendingPlaceholders(result: RecallResult): {
  pending: boolean
  placeholderCount: number
} {
  if (result.saneFusion?.status !== 'pending') {
    return { pending: false, placeholderCount: 0 }
  }
  const ranked = (result.topPick ? 1 : 0) + result.alsoPossible.length
  const visible = Math.min(RECALL_RESULT_PAGE_SIZE, ranked)
  const slots = planSaneResultSlots({ rankedCount: visible, pending: true })
  return { pending: true, placeholderCount: slots.placeholderSlots }
}
