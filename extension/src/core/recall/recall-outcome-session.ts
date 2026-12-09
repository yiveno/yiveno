/**
 * Recall Outcome 会话纯状态（§7.2）：无 application / storage 副作用。
 * Side Panel 首帧可静态引用；写库结算仍走 application/commit-recall-outcome。
 */

import { optionalProp } from '@/core/common/optional-props'
import type { RecallOutcomeOpen, ResolveRecallOutcomeInput } from '@/core/recall/recall-outcome'

/** 会话信号快照（Side Panel 组件内持有；关 Panel 丢弃）。 */
export interface RecallOutcomeSessionState {
  sessionId: string
  effectiveClue: string
  resultIds: string[]
  opens: RecallOutcomeOpen[]
  exitChoice: 'found' | 'none' | null
  exitFoundId: string | null
  dismissedPending: boolean
  sawNoMatchFinal: boolean
  copiedOrPackedId: string | null
  /** 本会话是否已对 target 写过 settledCount（防出口 + 终局双计） */
  settleWriteDone: boolean
}

/** 新建空会话（New find / 初次打开）。 */
export function createRecallOutcomeSessionState(): RecallOutcomeSessionState {
  return {
    sessionId: crypto.randomUUID(),
    effectiveClue: '',
    resultIds: [],
    opens: [],
    exitChoice: null,
    exitFoundId: null,
    dismissedPending: false,
    sawNoMatchFinal: false,
    copiedOrPackedId: null,
    settleWriteDone: false
  }
}

/** 从会话状态构造结算输入。 */
export function toResolveRecallOutcomeInput(
  state: RecallOutcomeSessionState,
  options?: { sessionStopped?: boolean; dwellThresholdMs?: number }
): ResolveRecallOutcomeInput {
  return {
    exitChoice: state.exitChoice,
    exitFoundId: state.exitFoundId,
    dismissedPending: state.dismissedPending,
    sawNoMatchFinal: state.sawNoMatchFinal,
    opens: state.opens,
    copiedOrPackedId: state.copiedOrPackedId,
    ...optionalProp('sessionStopped', options?.sessionStopped),
    ...optionalProp('dwellThresholdMs', options?.dwellThresholdMs)
  }
}

/**
 * 是否应在同场 New find 前出示出口条（§7.2 通道 D）。
 * 关 Panel 不补问；仅 New find 路径调用。
 */
export function shouldOfferRecallOutcomeExitPrompt(state: {
  exitChoice: 'found' | 'none' | null
  dismissedPending: boolean
  sawNoMatchFinal: boolean
  opens: { id: string }[]
}): boolean {
  if (state.exitChoice) {
    return false
  }
  if (state.dismissedPending || state.sawNoMatchFinal) {
    return false
  }
  return state.opens.length > 0
}

/**
 * 给会话内最后一次 open 补 dwellMs（若尚未写）。
 * 返回新 opens 数组（不可变）。
 */
export function withFinalizedLastOpenDwell(
  opens: RecallOutcomeOpen[],
  nowMs = Date.now()
): RecallOutcomeOpen[] {
  if (opens.length === 0) {
    return opens
  }
  const last = opens[opens.length - 1]
  if (!last || last.dwellMs !== undefined) {
    return opens
  }
  const openedAt = Date.parse(last.at)
  if (Number.isNaN(openedAt)) {
    return opens
  }
  const dwellMs = Math.max(0, nowMs - openedAt)
  return [...opens.slice(0, -1), { ...last, dwellMs }]
}
