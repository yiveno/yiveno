/**
 * 优化表达：内联应用 / 跳过 / 回退（纯函数）。
 * 结果到达时若草稿相对发起快照已改 → 不覆盖；否则填入改写版并保留回退原文。
 */

export type OptimizeInlineArrivalDecision =
  | { kind: 'skip' /** 用户已改原文，跳过覆盖 */ }
  | { kind: 'reject_too_long' /** 改写超 canonical 上限 */ }
  | {
      kind: 'apply'
      /** 填入输入框的改写正文 */
      nextDraft: string
      /** 回退按钮恢复的优化前快照 */
      revertTo: string
    }

/**
 * AI 结果到达时的内联决策：改动检测 → 超长拒 → 应用。
 */
export function decideOptimizeInlineArrival(input: {
  /** 结果到达时的当前草稿 */
  currentDraft: string
  /** 单击优化时的草稿快照（改动检测 + 回退） */
  snapshotAtRequest: string
  optimizedText: string
  /** canonical 正文上限（USER_PREFERENCE_TEXT_MAX） */
  maxTextLength: number
}): OptimizeInlineArrivalDecision {
  if (input.currentDraft.trim() !== input.snapshotAtRequest.trim()) {
    return { kind: 'skip' }
  }
  if (input.optimizedText.length > input.maxTextLength) {
    return { kind: 'reject_too_long' }
  }
  return {
    kind: 'apply',
    nextDraft: input.optimizedText,
    revertTo: input.snapshotAtRequest
  }
}

/**
 * 正文保存成功后是否清掉回退态（失败则保留回退）。
 */
export function shouldClearOptimizeRevertAfterSave(input: {
  revertPending: boolean
  saveSucceeded: boolean
}): boolean {
  return input.revertPending && input.saveSucceeded
}

/**
 * 优化结果已填入、尚未失焦确认 = 待确认态。
 * 此间草稿可 dirty，但**不得**排队防抖保存（避免 800ms 定时先于失焦清掉回退）。
 * 普通手动编辑（无待确认）仍走防抖。
 */
export function shouldScheduleDebouncedAutosave(input: {
  draftDirty: boolean
  /** 非空回退快照 = 待确认 */
  optimizePendingConfirm: boolean
}): boolean {
  return input.draftDirty && !input.optimizePendingConfirm
}
