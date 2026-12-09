/**
 * Outcome 写库路径惰性加载：避免 Side Panel 首帧静态拖入 application/storage。
 */

import type { RecallOutcomeEvent } from '@/core/recall/recall-outcome'
import type { RecallOutcomeSessionState } from '@/core/recall/recall-outcome-session'

/** 动态加载后结算（与 commitRecallOutcome 同契约）。 */
export async function commitRecallOutcomeLazy(input: {
  state: RecallOutcomeSessionState
  sessionStopped?: boolean
  reason: string
}): Promise<{ event: RecallOutcomeEvent; settleWritten: boolean }> {
  const { commitRecallOutcome } = await import('@/application/recall/commit-recall-outcome')
  return commitRecallOutcome(input)
}

/** 动态加载后写点击确认对。 */
export async function recordOpenConfirmOutcomePairLazy(input: {
  effectiveClue: string
  targetId: string
}): Promise<boolean> {
  const { recordOpenConfirmOutcomePair } =
    await import('@/application/recall/record-open-confirm-outcome')
  return recordOpenConfirmOutcomePair(input)
}
