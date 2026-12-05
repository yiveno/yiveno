/**
 * Vite alias：@/application/recall/create-recall-flow-trace
 * 评测静默 trace，避免全量 896 线索刷爆控制台 I/O。
 */

import type { ClueFlowTrace } from '@/core/recall/understand/clue-flow-trace'

export function createRecallFlowTrace(): ClueFlowTrace {
  return () => {}
}
