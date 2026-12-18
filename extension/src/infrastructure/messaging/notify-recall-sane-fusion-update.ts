import type { RecallSaneFusionUpdateMessage } from '@/core/messaging/ui-messages'
import { UI_MESSAGE_SCOPE } from '@/core/messaging/ui-messages'
import type { RecallResult } from '@/core/recall/recall-result'
import { recordSaneFusionDevDecision } from '@/infrastructure/debug/sane-fusion-dev-decision-store'
import { logger } from '@/infrastructure/logging/logger'

/**
 * 向已打开的扩展页广播 SANE A1 补位结果。
 * 无接收方时 Chrome 会 reject，属正常，静默忽略。
 */
export function notifyRecallSaneFusionUpdate(input: {
  progressRequestId: string
  result: RecallResult
}): void {
  const message: RecallSaneFusionUpdateMessage = {
    scope: UI_MESSAGE_SCOPE,
    type: 'RECALL_SANE_FUSION_UPDATE',
    payload: {
      progressRequestId: input.progressRequestId,
      result: input.result
    }
  }
  try {
    void chrome.runtime.sendMessage(message).catch(() => {
      // 无监听页：忽略
    })
  } catch {
    // 测试环境或 runtime 不可用：忽略
  }
  const sane = input.result.saneFusion
  logger.info('Recall', 'SANE 融合补位推送', {
    progressRequestId: input.progressRequestId,
    outcome: input.result.outcome,
    saneStatus: sane?.status ?? null,
    saneMode: sane?.mode ?? null,
    rankedCount: input.result.totalRankedCount
  })
  // DEV：标记推送已发出，等待 UI 写 accept/discard（不记 clue）
  void recordSaneFusionDevDecision({
    status: sane?.status ?? 'fallback',
    mode: sane?.mode ?? null,
    rankedCountAfter: input.result.totalRankedCount,
    latencyMs: sane?.latencyMs ?? null,
    fallbackReason: sane?.fallbackReason ?? null,
    keywordLeaderProtected: Boolean(sane?.keywordLeaderProtected),
    uiPush: 'awaiting'
  })
}
