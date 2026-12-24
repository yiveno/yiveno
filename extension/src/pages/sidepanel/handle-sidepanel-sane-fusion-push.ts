/**
 * SANE A1 异步补位推送处理（从 use-sidepanel-recall 抽出；零行为）。
 */
import type { Ref } from 'vue'
import { parseRecallSaneFusionUpdateMessage } from '@/core/messaging/ui-messages'
import {
  applySaneFusionTurnUpdate,
  shouldAcceptSaneFusionUpdate
} from '@/pages/sidepanel/apply-sane-fusion-turn-update'
import { recordSaneFusionDevDecision } from '@/infrastructure/debug/sane-fusion-dev-decision-store'
import { toMatchCard } from '@/pages/sidepanel/recall-result-card-helpers'
import type { ConversationTurn } from '@/pages/sidepanel/recall-conversation-types'
import type { createRecallTelemetryRecorder } from '@/infrastructure/analytics/recall-telemetry-recorder'

export type HandleSidepanelSaneFusionPushDeps = {
  conversationTurns: Ref<ConversationTurn[]>
  saneFusionGuardId: Ref<string | null>
  recallTelemetry: ReturnType<typeof createRecallTelemetryRecorder>
  getLastSaneTelemetryKey: () => string | null
  setLastSaneTelemetryKey: (key: string | null) => void
}

/** 与原文一致的 SANE A1 onMessage 处理。 */
export function handleSidepanelSaneFusionUpdatePush(
  message: unknown,
  deps: HandleSidepanelSaneFusionPushDeps
): void {
  const parsed = parseRecallSaneFusionUpdateMessage(message)
  if (!parsed) {
    return
  }
  if (
    !shouldAcceptSaneFusionUpdate(deps.saneFusionGuardId.value, parsed.payload.progressRequestId)
  ) {
    // DEV：证明推送到达但被守卫丢弃（不记 clue）
    void recordSaneFusionDevDecision({ uiPush: 'discarded_guard' })
    return
  }
  const result = parsed.payload.result
  const meta = result.saneFusion
  if (meta && meta.status !== 'pending') {
    const telemetryKey = `${parsed.payload.progressRequestId}:${meta.status}`
    if (deps.getLastSaneTelemetryKey() !== telemetryKey) {
      deps.setLastSaneTelemetryKey(telemetryKey)
      deps.recallTelemetry.recordSaneFusion({
        triggered: meta.status !== 'skipped',
        status: meta.status,
        mode: meta.mode ?? null,
        abstain: meta.mode === 'abstain_empty' || meta.mode === 'abstain_keep_top1',
        keywordLeaderProtected: Boolean(meta.keywordLeaderProtected),
        latencyMs: meta.latencyMs ?? null,
        latencyBucket: meta.latencyBucket ?? null,
        fallbackReason: meta.fallbackReason ?? null
      })
    }
  }
  // fallback 且邻域未变：清 pending，保留容器几何（不卸 ol / 不骤坍）
  const turns = deps.conversationTurns.value
  let patched = false
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const turn = turns[i]
    if (!turn || turn.role !== 'assistant' || !turn.saneFusionPending) {
      continue
    }
    if (meta?.status === 'fallback') {
      turns[i] = {
        ...turn,
        saneFusionPending: false,
        // 不留灰块；几何由 CSS min-height 承接，避免 fallback 坍缩跳动
        sanePlaceholderCount: 0,
        saneGeometryRetain: true
      }
    } else {
      turns[i] = {
        ...applySaneFusionTurnUpdate(turn, result, (match, rank) =>
          toMatchCard(match, result.effectiveClue ?? result.clue, { rank })
        ),
        saneGeometryRetain: true
      }
    }
    patched = true
    break
  }
  if (patched) {
    deps.conversationTurns.value = [...turns]
    void recordSaneFusionDevDecision({
      status: meta?.status ?? 'applied',
      mode: meta?.mode ?? null,
      rankedCountAfter: result.totalRankedCount,
      latencyMs: meta?.latencyMs ?? null,
      fallbackReason: meta?.fallbackReason ?? null,
      keywordLeaderProtected: Boolean(meta?.keywordLeaderProtected),
      uiPush: 'accepted'
    })
  } else {
    void recordSaneFusionDevDecision({ uiPush: 'discarded_no_pending_turn' })
  }
  // 本轮补位已消费：清守卫，后续迟到推送丢弃
  deps.saneFusionGuardId.value = null
}
