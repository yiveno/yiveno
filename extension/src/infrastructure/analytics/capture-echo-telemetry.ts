/**
 * 保存时回响埋点：走既有 recallTelemetry 环形缓冲（与 TTE 分计）。
 * content / 任意上下文可调；失败静默。
 */

import type { CaptureEchoTier } from '@/core/recall/resolve-capture-echo'
import type { RecallTelemetryEvent } from '@/core/recall/recall-telemetry'
import { appendRecallTelemetryEvent } from '@/infrastructure/analytics/recall-telemetry-store'

function echoTierLabel(tier: CaptureEchoTier): 'noted' | 'excerpt' | 'silent_bookmark' {
  if (tier === 0) {
    return 'noted'
  }
  if (tier === 1) {
    return 'excerpt'
  }
  return 'silent_bookmark'
}

function nowIso(): string {
  return new Date().toISOString()
}

/** 一次回响会话 id（shown 与 open_clicked 共用，便于配对点开率）。 */
export interface CaptureEchoTelemetrySession {
  taskId: string
  traceId: string
  memoryItemId: string
}

/** 记录回响展示；返回 session 供点击复用。 */
export function recordCaptureEchoShown(input: {
  memoryItemId: string
  tier: CaptureEchoTier
}): CaptureEchoTelemetrySession {
  const taskId = crypto.randomUUID()
  const session: CaptureEchoTelemetrySession = {
    taskId,
    traceId: taskId,
    memoryItemId: input.memoryItemId
  }
  const event: RecallTelemetryEvent = {
    type: 'capture_echo_shown',
    taskId: session.taskId,
    traceId: session.traceId,
    memoryItemId: input.memoryItemId,
    echoTier: echoTierLabel(input.tier),
    at: nowIso()
  }
  void appendRecallTelemetryEvent(event)
  return session
}

/** 记录「展开参考」点击（须复用 shown 的 session）。 */
export function recordCaptureEchoOpenClicked(session: CaptureEchoTelemetrySession): void {
  const event: RecallTelemetryEvent = {
    type: 'capture_echo_open_clicked',
    taskId: session.taskId,
    traceId: session.traceId,
    memoryItemId: session.memoryItemId,
    at: nowIso()
  }
  void appendRecallTelemetryEvent(event)
}
