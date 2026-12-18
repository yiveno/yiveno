/**
 * SANE 结果槽几何：pending 时固定 pageSize 占位；完成后不留灰块。
 */

import { RECALL_RESULT_PAGE_SIZE } from '@/core/recall/build-recall-result'

export type SaneResultSlotPlan = {
  /** 槽位预算（pending 时 = pageSize；完成后 = 实卡数） */
  totalSlots: number
  /** 已有真实卡数（≤ pageSize） */
  filledSlots: number
  /** 占位空槽数：仅 pending 时补齐；完成后恒 0（不留灰块） */
  placeholderSlots: number
  /** 是否处于 A1 pending */
  pending: boolean
}

/**
 * 计算首屏槽位计划。
 * - pending：totalSlots=pageSize，不足处补 placeholder（固定几何）
 * - 非 pending：不留灰块（placeholderSlots=0）；容器高度由 UI CSS 承接
 */
export function planSaneResultSlots(input: {
  rankedCount: number
  pending: boolean
  pageSize?: number
  /** 默认 true：pending 时固定几何 */
  fixedGeometry?: boolean
}): SaneResultSlotPlan {
  const pageSize = input.pageSize ?? RECALL_RESULT_PAGE_SIZE
  const fixed = input.fixedGeometry !== false
  const filled = Math.max(0, Math.min(pageSize, Math.floor(input.rankedCount)))
  if (!input.pending) {
    return {
      totalSlots: filled,
      filledSlots: filled,
      placeholderSlots: 0,
      pending: false
    }
  }
  if (!fixed) {
    return {
      totalSlots: filled,
      filledSlots: filled,
      placeholderSlots: 0,
      pending: true
    }
  }
  return {
    totalSlots: pageSize,
    filledSlots: filled,
    placeholderSlots: Math.max(0, pageSize - filled),
    pending: true
  }
}
