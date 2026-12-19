/**
 * 对齐段进度：开段 counted、检查点推进、失败不跳满。
 */
import { describe, expect, it } from 'vitest'

import { clampAlignProcessed, resolveAlignOpenTotal } from '@/core/identity/sync-align-progress'
import { resolveSyncProgressMeter } from '@/core/identity/sync-status-view'

describe('resolveAlignOpenTotal', () => {
  it('align_merge 开段即并集上界且 total>0（小库亦可见）', () => {
    expect(
      resolveAlignOpenTotal({
        branch: 'align_merge',
        localCount: 30,
        remoteCount: 20
      })
    ).toBe(50)
    expect(
      resolveAlignOpenTotal({
        branch: 'align_merge',
        localCount: 1,
        remoteCount: 1
      })
    ).toBe(2)
  })

  it('align_local / align_remote：并集退化为单侧', () => {
    expect(resolveAlignOpenTotal({ branch: 'align_local', localCount: 42, remoteCount: 0 })).toBe(
      42
    )
    expect(resolveAlignOpenTotal({ branch: 'align_remote', localCount: 0, remoteCount: 17 })).toBe(
      17
    )
  })
})

describe('align 检查点 × resolveSyncProgressMeter', () => {
  it('开段 counted：processed=0 且 total>0 → 出条', () => {
    const total = resolveAlignOpenTotal({
      branch: 'align_merge',
      localCount: 30,
      remoteCount: 20
    })
    const meter = resolveSyncProgressMeter({
      state: 'running',
      progressPhase: 'align_merge',
      progressProcessed: 0,
      progressTotal: total
    })
    expect(meter).toEqual({
      mode: 'counted',
      phase: 'align_merge',
      processed: 0,
      total: 50,
      ratio: 0,
      percent: 0
    })
  })

  it('检查点推进：pull → merge → 写回满格；中间分子只升不估', () => {
    const total = 50
    const afterPull = clampAlignProcessed(20, total)
    expect(
      resolveSyncProgressMeter({
        state: 'running',
        progressPhase: 'align_merge',
        progressProcessed: afterPull,
        progressTotal: total
      }).mode
    ).toBe('counted')
    expect(afterPull).toBe(20)

    const afterMerge = clampAlignProcessed(40, total)
    expect(afterMerge).toBe(40)
    expect(afterMerge).toBeGreaterThan(afterPull)

    const afterWrite = clampAlignProcessed(total, total)
    expect(afterWrite).toBe(50)
  })

  it('失败停在真实位置：不跳满格', () => {
    const total = resolveAlignOpenTotal({
      branch: 'align_merge',
      localCount: 30,
      remoteCount: 20
    })
    const stuck = clampAlignProcessed(20, total)
    const meter = resolveSyncProgressMeter({
      state: 'error',
      lastErrorCode: 'SYNC_MERGE_FAILED',
      progressPhase: 'align_merge',
      progressProcessed: stuck,
      progressTotal: total
    })
    expect(meter).toEqual({
      mode: 'counted',
      phase: 'align_merge',
      processed: 20,
      total: 50,
      ratio: 0.4,
      percent: 40
    })
    if (meter.mode === 'counted') {
      expect(meter.ratio).toBeLessThan(1)
      expect(meter.percent).toBeLessThan(100)
    }
  })
})
