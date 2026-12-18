/**
 * SANE 延迟分桶（埋点；不记 clue）。
 */

import type { SaneLatencyBucket } from '@/core/recall/sane/sane-types'

/** A1 异步补位硬超时（毫秒）；超时静默放弃。 */
export const SANE_FUSION_TIMEOUT_MS = 1500

/** 将毫秒映射到分桶。 */
export function bucketSaneLatencyMs(latencyMs: number): SaneLatencyBucket {
  if (latencyMs < 300) return 'b0_299'
  if (latencyMs < 600) return 'b300_599'
  if (latencyMs < 1000) return 'b600_999'
  if (latencyMs < 1500) return 'b1000_1499'
  return 'b1500_plus'
}
