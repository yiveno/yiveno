/**
 * 提交 Recall Outcome 事件（§7.2）：打业务日志；settled 写库；P3 持久化 clue 对。
 * 会话纯状态在 core/recall/recall-outcome-session（Side Panel 首帧可静态引）。
 */

import { optionalProp } from '@/core/common/optional-props'
import {
  buildRecallOutcomeEvent,
  resolveRecallOutcome,
  type RecallOutcomeEvent
} from '@/core/recall/recall-outcome'
import {
  getRecallOutcomeSettlePolicy,
  recallOutcomeCountsAsSettled
} from '@/core/recall/recall-outcome-calibration'
import {
  buildRecallOutcomePairRecord,
  fingerprintRecallClue
} from '@/core/recall/recall-outcome-pairs'
import {
  toResolveRecallOutcomeInput,
  type RecallOutcomeSessionState
} from '@/core/recall/recall-outcome-session'
import { flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { recordRecallSettle } from '@/infrastructure/messaging/background-client'
import {
  appendRecallOutcomePair,
  revokeTargetOutcomePairsForFingerprint
} from '@/infrastructure/storage/recall-outcome-pairs-storage'

export type { RecallOutcomeSessionState } from '@/core/recall/recall-outcome-session'
export {
  shouldOfferRecallOutcomeExitPrompt,
  withFinalizedLastOpenDwell
} from '@/core/recall/recall-outcome-session'

/**
 * 结算并记录：flow 日志 +（若计 settled 且本会话尚未写过）写库。
 * 失败不抛给 UI（best-effort）。
 */
export async function commitRecallOutcome(input: {
  state: RecallOutcomeSessionState
  sessionStopped?: boolean
  reason: string
}): Promise<{ event: RecallOutcomeEvent; settleWritten: boolean }> {
  const startedAt = flowStart('RecallOutcome', '结算', {
    reason: input.reason,
    sessionId: input.state.sessionId
  })

  const resolved = resolveRecallOutcome(
    toResolveRecallOutcomeInput(input.state, {
      ...optionalProp('sessionStopped', input.sessionStopped),
      dwellThresholdMs: getRecallOutcomeSettlePolicy().dwellThresholdMs
    })
  )
  const event = buildRecallOutcomeEvent({
    sessionId: input.state.sessionId,
    effectiveClue: input.state.effectiveClue,
    resultIds: input.state.resultIds,
    opens: input.state.opens,
    resolved
  })

  const logData: Record<string, unknown> = {
    reason: input.reason,
    label: event.label,
    source: event.source,
    confidence: event.confidence ?? null,
    targetId: event.targetId ?? null,
    openCount: event.opens.length,
    c2SettleEnabled: getRecallOutcomeSettlePolicy().allowSettledLast,
    cluePreview: event.effectiveClue.slice(0, 80)
  }

  // §7.2 P3：本机持久化 (clue→target) / none 硬负例，供后续重排
  let pairPersisted = false
  let targetPairsRevoked = 0
  try {
    // None / dismiss：撤销同指纹脏正例（不回滚 settledCount）
    if (event.label === 'none_in_results' && event.resultIds.length > 0) {
      targetPairsRevoked = await revokeTargetOutcomePairsForFingerprint({
        fingerprint: fingerprintRecallClue(event.effectiveClue),
        deniedTargetIds: event.resultIds
      })
    }
    const pair = buildRecallOutcomePairRecord({
      effectiveClue: event.effectiveClue,
      label: event.label,
      ...(event.targetId ? { targetId: event.targetId } : {}),
      resultIds: event.resultIds,
      ...(event.confidence ? { confidence: event.confidence } : {}),
      source: event.source,
      createdAt: event.resolvedAt,
      countsAsSettled: recallOutcomeCountsAsSettled(resolved)
    })
    if (pair) {
      await appendRecallOutcomePair(pair)
      pairPersisted = true
    }
  } catch {
    // 忽略：对写入失败不挡结算
  }
  logData.pairPersisted = pairPersisted
  logData.targetPairsRevoked = targetPairsRevoked

  flowOk('RecallOutcome', '结算', startedAt, logData)

  let settleWritten = input.state.settleWriteDone
  if (!input.state.settleWriteDone && recallOutcomeCountsAsSettled(resolved) && resolved.targetId) {
    try {
      await recordRecallSettle({ id: resolved.targetId })
      settleWritten = true
    } catch {
      // 忽略：settled 写库失败不挡会话；日志已记结算结论
    }
  }

  return { event, settleWritten }
}
