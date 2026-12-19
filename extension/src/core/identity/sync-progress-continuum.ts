/**
 * 同步进度连续分母：一次操作单一 total，分子单调不减。
 * 各阶段按权重落入同一 SCALE；检查点只推进本段 band 内比例。
 */

import type { SyncRuntimeProgressPhase } from '@/core/identity/sync-runtime'
import { clampAlignProcessed } from '@/core/identity/sync-align-progress'

/** 连续进度刻度（UI processed/total 的分母）。 */
export const SYNC_PROGRESS_CONTINUUM_SCALE = 1000

export type SyncProgressBand = 'align' | 'pull' | 'push' | 'asset'

export type SyncProgressPlanKind = 'enable' | 'incremental'

/** 开同步（对齐+增量）：align 半程，其后 pull/push/asset。 */
export const SYNC_PROGRESS_WEIGHTS_ENABLE: Readonly<Record<SyncProgressBand, number>> = {
  align: 0.5,
  pull: 0.2,
  push: 0.2,
  asset: 0.1
}

/** 仅增量（立即同步）：无 align。 */
export const SYNC_PROGRESS_WEIGHTS_INCREMENTAL: Readonly<Record<SyncProgressBand, number>> = {
  align: 0,
  pull: 0.4,
  push: 0.4,
  asset: 0.2
}

const BAND_ORDER: readonly SyncProgressBand[] = ['align', 'pull', 'push', 'asset']

export function resolveSyncProgressPlanKind(
  phase: SyncRuntimeProgressPhase,
  previousPhase?: SyncRuntimeProgressPhase | undefined
): SyncProgressPlanKind {
  if (phase.startsWith('align_')) {
    return 'enable'
  }
  if (previousPhase?.startsWith('align_')) {
    return 'enable'
  }
  return 'incremental'
}

export function weightsForPlan(
  kind: SyncProgressPlanKind
): Readonly<Record<SyncProgressBand, number>> {
  return kind === 'enable' ? SYNC_PROGRESS_WEIGHTS_ENABLE : SYNC_PROGRESS_WEIGHTS_INCREMENTAL
}

export function phaseToBand(phase: SyncRuntimeProgressPhase): SyncProgressBand {
  if (phase.startsWith('align_')) {
    return 'align'
  }
  if (phase === 'pull') {
    return 'pull'
  }
  if (phase === 'push') {
    return 'push'
  }
  return 'asset'
}

/** 某 band 在连续轴上的 [start, end)（end 含满格）。 */
export function resolveBandRange(
  kind: SyncProgressPlanKind,
  band: SyncProgressBand
): { start: number; end: number; size: number } {
  const weights = weightsForPlan(kind)
  let start = 0
  for (const b of BAND_ORDER) {
    const size = Math.round(weights[b] * SYNC_PROGRESS_CONTINUUM_SCALE)
    if (b === band) {
      return { start, end: start + size, size }
    }
    start += size
  }
  return { start: 0, end: SYNC_PROGRESS_CONTINUUM_SCALE, size: SYNC_PROGRESS_CONTINUUM_SCALE }
}

/**
 * 检查点 → 连续轴分子。
 * bandRatio∈[0,1] 为该段真实完成比例；结果 ≥ previousProcessed（单调）。
 */
export function mapBandCheckpointToContinuum(input: {
  planKind: SyncProgressPlanKind
  band: SyncProgressBand
  /** 段内真实比例 0–1 */
  bandRatio: number
  previousProcessed: number | null | undefined
}): { processed: number; total: number } {
  const { start, size } = resolveBandRange(input.planKind, input.band)
  const ratio =
    Number.isFinite(input.bandRatio) && input.bandRatio > 0
      ? Math.min(1, Math.max(0, input.bandRatio))
      : 0
  const target = size <= 0 ? start : start + Math.round(ratio * size)
  const prev =
    typeof input.previousProcessed === 'number' && Number.isFinite(input.previousProcessed)
      ? Math.max(0, Math.floor(input.previousProcessed))
      : 0
  const processed = Math.max(prev, clampAlignProcessed(target, SYNC_PROGRESS_CONTINUUM_SCALE))
  return { processed, total: SYNC_PROGRESS_CONTINUUM_SCALE }
}

/**
 * 进入新段：分子至少抬到本段起点（不回退）；不重置为 0。
 * 空段（无工作）可直接 bandRatio=1 走检查点满本段。
 */
export function mapBandOpenToContinuum(input: {
  planKind: SyncProgressPlanKind
  band: SyncProgressBand
  previousProcessed: number | null | undefined
}): { processed: number; total: number } {
  return mapBandCheckpointToContinuum({
    ...input,
    bandRatio: 0
  })
}
