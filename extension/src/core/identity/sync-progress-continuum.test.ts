/**
 * 连续进度：跨阶段分子单调、不回退、落定满格。
 */
import { describe, expect, it } from 'vitest'

import {
  SYNC_PROGRESS_CONTINUUM_SCALE,
  mapBandCheckpointToContinuum,
  mapBandOpenToContinuum,
  resolveSyncProgressPlanKind
} from '@/core/identity/sync-progress-continuum'
import { resolveSyncProgressMeter } from '@/core/identity/sync-status-view'

describe('sync-progress-continuum', () => {
  it('开同步 plan：align → pull 仍为 enable', () => {
    expect(resolveSyncProgressPlanKind('align_merge')).toBe('enable')
    expect(resolveSyncProgressPlanKind('pull', 'align_merge')).toBe('enable')
    expect(resolveSyncProgressPlanKind('pull')).toBe('incremental')
  })

  it('跨阶段分子单调不减：align 满 → pull 开段不重置 → push 推进', () => {
    const alignDone = mapBandCheckpointToContinuum({
      planKind: 'enable',
      band: 'align',
      bandRatio: 1,
      previousProcessed: 0
    })
    expect(alignDone.total).toBe(SYNC_PROGRESS_CONTINUUM_SCALE)
    expect(alignDone.processed).toBe(500)

    const pullOpen = mapBandOpenToContinuum({
      planKind: 'enable',
      band: 'pull',
      previousProcessed: alignDone.processed
    })
    expect(pullOpen.processed).toBeGreaterThanOrEqual(alignDone.processed)
    expect(pullOpen.processed).not.toBe(0)

    const pullHalf = mapBandCheckpointToContinuum({
      planKind: 'enable',
      band: 'pull',
      bandRatio: 0.5,
      previousProcessed: pullOpen.processed
    })
    expect(pullHalf.processed).toBeGreaterThanOrEqual(pullOpen.processed)

    const pushOpen = mapBandOpenToContinuum({
      planKind: 'enable',
      band: 'push',
      previousProcessed: pullHalf.processed
    })
    // 已知 push 开段不得把分子打回 0
    expect(pushOpen.processed).toBeGreaterThanOrEqual(pullHalf.processed)

    const pushDone = mapBandCheckpointToContinuum({
      planKind: 'enable',
      band: 'push',
      bandRatio: 1,
      previousProcessed: pushOpen.processed
    })
    expect(pushDone.processed).toBeGreaterThanOrEqual(pushOpen.processed)

    const assetDone = mapBandCheckpointToContinuum({
      planKind: 'enable',
      band: 'asset',
      bandRatio: 1,
      previousProcessed: pushDone.processed
    })
    expect(assetDone.processed).toBe(SYNC_PROGRESS_CONTINUUM_SCALE)
    expect(assetDone.total).toBe(SYNC_PROGRESS_CONTINUUM_SCALE)

    const ratios = [alignDone, pullOpen, pullHalf, pushOpen, pushDone, assetDone].map(
      c => c.processed / c.total
    )
    for (let i = 1; i < ratios.length; i++) {
      expect(ratios[i]!).toBeGreaterThanOrEqual(ratios[i - 1]!)
    }
  })

  it('总进度不回退：后段开段 knownTotal 不得压低 ratio', () => {
    const mid = mapBandCheckpointToContinuum({
      planKind: 'incremental',
      band: 'pull',
      bandRatio: 1,
      previousProcessed: 0
    })
    expect(mid.processed).toBe(400)
    const pushOpen = mapBandOpenToContinuum({
      planKind: 'incremental',
      band: 'push',
      previousProcessed: mid.processed
    })
    expect(pushOpen.processed / pushOpen.total).toBeGreaterThanOrEqual(mid.processed / mid.total)
  })

  it('落定满格：末段 bandRatio=1 → processed===SCALE', () => {
    const done = mapBandCheckpointToContinuum({
      planKind: 'incremental',
      band: 'asset',
      bandRatio: 1,
      previousProcessed: 800
    })
    expect(done).toEqual({
      processed: SYNC_PROGRESS_CONTINUUM_SCALE,
      total: SYNC_PROGRESS_CONTINUUM_SCALE
    })
    const meter = resolveSyncProgressMeter({
      state: 'running',
      progressPhase: 'asset',
      progressProcessed: done.processed,
      progressTotal: done.total
    })
    expect(meter.mode).toBe('counted')
    if (meter.mode === 'counted') {
      expect(meter.ratio).toBe(1)
    }
  })
})
