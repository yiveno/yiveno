/**
 * 划词「用这段来找」点击埋点：走既有 recallTelemetry 环形缓冲。
 * 仅记录 source；不写选区或 clue 文本。
 */

import type { RecallTelemetryEvent } from '@/core/recall/recall-telemetry'
import { appendRecallTelemetryEvent } from '@/infrastructure/analytics/recall-telemetry-store'

function nowIso(): string {
  return new Date().toISOString()
}

/** 记录划词工具条「用这段来找」点击。 */
export function recordSelectionFindClicked(input: {
  source: 'selection' | 'region_confirm'
}): void {
  const taskId = crypto.randomUUID()
  const event: RecallTelemetryEvent = {
    type: 'selection_find_clicked',
    taskId,
    traceId: taskId,
    source: input.source,
    at: nowIso()
  }
  void appendRecallTelemetryEvent(event)
}
