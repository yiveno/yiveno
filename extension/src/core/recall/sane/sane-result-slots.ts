/**
 * SANE 结果槽几何：缺省态与真实态同槽数，仅数据位可变。
 */

import { RECALL_RESULT_PAGE_SIZE } from '@/core/recall/build-recall-result'

export type SaneResultSlotPlan = {
  /** 固定槽位数（首屏） */
  totalSlots: number
  /** 已有真实卡数（≤ totalSlots） */
  filledSlots: number
  /** 占位空槽数（几何占位；pending 或缺卡时） */
  placeholderSlots: number
  /** 是否处于 A1 pending */
  pending: boolean
}

/**
 * 计算首屏槽位计划。
 * - pending：始终 totalSlots=pageSize，不足处补 placeholder
 * - 非 pending：仍固定 pageSize 槽（空结果 → 全 placeholder，供 abstain 空与有结果同几何对照）
 *   若调用方只要「自然长度」可传 `fixedGeometry: false`
 */
export function planSaneResultSlots(input: {
  rankedCount: number
  pending: boolean
  pageSize?: number
  /** 默认 true：固定几何 */
  fixedGeometry?: boolean
}): SaneResultSlotPlan {
  const pageSize = input.pageSize ?? RECALL_RESULT_PAGE_SIZE
  const fixed = input.fixedGeometry !== false
  const filled = Math.max(0, Math.min(pageSize, Math.floor(input.rankedCount)))
  if (!fixed) {
    return {
      totalSlots: filled,
      filledSlots: filled,
      placeholderSlots: 0,
      pending: input.pending
    }
  }
  return {
    totalSlots: pageSize,
    filledSlots: filled,
    placeholderSlots: Math.max(0, pageSize - filled),
    pending: input.pending
  }
}
