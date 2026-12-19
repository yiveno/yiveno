/**
 * 增量段 counted：开段 / 延续 / bootstrap；禁止中途无计数。
 */
import { describe, expect, it } from 'vitest'

import {
  clampAlignProcessed,
  resolveSegmentBootstrapCounts,
  resolveSegmentOpenCounts
} from '@/core/identity/sync-align-progress'
import { resolveSyncProgressMeter } from '@/core/identity/sync-status-view'

describe('resolveSegmentOpenCounts', () => {
  it('已知待拉/待推条数 → counted 0/total', () => {
    expect(
      resolveSegmentOpenCounts({
        knownTotal: 12,
        previousTotal: 50,
        previousProcessed: 50
      })
    ).toEqual({ processed: 0, total: 12 })
  })

  it('开段不可知 → 延续上一段 total，processed 不回退', () => {
    expect(
      resolveSegmentOpenCounts({
        knownTotal: null,
        previousTotal: 40,
        previousProcessed: 28
      })
    ).toEqual({ processed: 28, total: 40 })
  })

  it('皆无 → null（不造假分母）', () => {
    expect(
      resolveSegmentOpenCounts({
        knownTotal: 0,
        previousTotal: undefined,
        previousProcessed: undefined
      })
    ).toBeNull()
  })
})

describe('增量 pull/push 全程 counted（契约）', () => {
  it('pull 开段已知 remoteCount → meter counted 出条', () => {
    const open = resolveSegmentOpenCounts({
      knownTotal: 7,
      previousTotal: null,
      previousProcessed: null
    })
    expect(open).not.toBeNull()
    const meter = resolveSyncProgressMeter({
      state: 'running',
      progressPhase: 'pull',
      progressProcessed: open!.processed,
      progressTotal: open!.total
    })
    expect(meter.mode).toBe('counted')
    if (meter.mode === 'counted') {
      expect(meter.phase).toBe('pull')
      expect(meter.total).toBe(7)
      expect(meter.ratio).toBe(0)
    }
  })

  it('pull 不可知但有上一段 → 延续分母仍 counted（条不消失）', () => {
    const open = resolveSegmentOpenCounts({
      knownTotal: null,
      previousTotal: 50,
      previousProcessed: 50
    })
    expect(open).toEqual({ processed: 50, total: 50 })
    expect(
      resolveSyncProgressMeter({
        state: 'running',
        progressPhase: 'pull',
        progressProcessed: open!.processed,
        progressTotal: open!.total
      }).mode
    ).toBe('counted')
  })

  it('点立即同步无上一段：bootstrap 1 保条，写回检查点后仍 counted', () => {
    const boot = resolveSegmentBootstrapCounts()
    expect(boot).toEqual({ processed: 0, total: 1 })
    expect(
      resolveSyncProgressMeter({
        state: 'running',
        progressPhase: 'pull',
        progressProcessed: boot.processed,
        progressTotal: boot.total
      }).mode
    ).toBe('counted')

    const afterWrite = clampAlignProcessed(1, 1)
    const meter = resolveSyncProgressMeter({
      state: 'running',
      progressPhase: 'pull',
      progressProcessed: afterWrite,
      progressTotal: 1
    })
    expect(meter.mode).toBe('counted')
    if (meter.mode === 'counted') {
      expect(meter.ratio).toBe(1)
    }
  })

  it('push 空段不得 clear 成 phase_only：须延续 counted', () => {
    const carried = resolveSegmentOpenCounts({
      knownTotal: null,
      previousTotal: 9,
      previousProcessed: 9
    })
    expect(carried).not.toBeNull()
    const meter = resolveSyncProgressMeter({
      state: 'running',
      progressPhase: 'push',
      progressProcessed: carried!.processed,
      progressTotal: carried!.total
    })
    expect(meter).toMatchObject({ mode: 'counted', phase: 'push', total: 9 })
    expect(meter.mode === 'counted' && meter.ratio === 1).toBe(true)
  })

  it('仅 phase 无计数 = counted 0/SCALE（禁止 indeterminate）', () => {
    const meter = resolveSyncProgressMeter({
      state: 'running',
      progressPhase: 'pull'
    })
    expect(meter).toMatchObject({
      mode: 'counted',
      phase: 'pull',
      processed: 0,
      percent: 0
    })
  })
})
