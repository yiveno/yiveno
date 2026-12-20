import {
  RECALL_RESULT_MAX_VISIBLE_DOM,
  RECALL_RESULT_PAGE_SIZE
} from '@/core/recall/build-recall-result'

/** 当前轮次允许挂载的最大卡数（不超过排序池 total）。 */
export function recallVisibleDomCap(total: number): number {
  return Math.min(Math.max(0, total), RECALL_RESULT_MAX_VISIBLE_DOM)
}

/** Show more 单入口动作：再展一页 / 展完全部 / 收回到默认页。 */
export type RecallShowMoreMode = 'page' | 'all' | 'collapse'

/** 计算 Show more 下一档可见条数。 */
export function resolveNextRecallVisibleCount(
  currentVisible: number,
  total: number,
  mode: RecallShowMoreMode
): number {
  const cappedTotal = recallVisibleDomCap(total)
  if (mode === 'collapse') {
    return Math.min(cappedTotal, RECALL_RESULT_PAGE_SIZE)
  }
  if (mode === 'all') {
    return cappedTotal
  }
  return Math.min(cappedTotal, currentVisible + RECALL_RESULT_PAGE_SIZE)
}

/** 已超过默认页且无可再展 → 单入口应切到「收起」。 */
export function recallCanCollapseVisibleCount(visible: number, total: number): boolean {
  const cappedTotal = recallVisibleDomCap(total)
  if (cappedTotal <= RECALL_RESULT_PAGE_SIZE) {
    return false
  }
  return visible >= cappedTotal
}

/** 在 DOM 软顶内还可再展示几条。 */
export function recallRemainingVisibleCount(visible: number, total: number): number {
  return Math.max(0, recallVisibleDomCap(total) - visible)
}
