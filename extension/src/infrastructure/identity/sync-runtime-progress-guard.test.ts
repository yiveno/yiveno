/**
 * counted 后不得被 generic running / clearProgress 抹条；落定须经满格。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = vi.hoisted(() => ({
  value: { state: 'idle' as const } as Record<string, unknown>
}))

vi.mock('@/infrastructure/storage/chrome-storage-local', () => ({
  readChromeStorageLocal: vi.fn(async () => store.value),
  writeChromeStorageLocal: vi.fn(async (_key: string, next: Record<string, unknown>) => {
    store.value = next
  })
}))

import { SYNC_PROGRESS_CONTINUUM_SCALE } from '@/core/identity/sync-progress-continuum'
import { resolveSyncProgressMeter } from '@/core/identity/sync-status-view'
import {
  patchSyncRuntime,
  settleSyncRuntimeSuccess
} from '@/infrastructure/identity/sync-runtime-service'

describe('sync-runtime progress guard', () => {
  beforeEach(() => {
    store.value = { state: 'idle' }
  })

  it('counted→generic running patch 不清计数、不回退', async () => {
    store.value = {
      state: 'running',
      startedAt: '2026-12-20T00:00:00.000Z',
      progressPhase: 'align_merge',
      progressProcessed: 429,
      progressTotal: SYNC_PROGRESS_CONTINUUM_SCALE
    }
    const next = await patchSyncRuntime(
      {
        state: 'running',
        startedAt: '2026-12-20T00:01:00.000Z'
      },
      { clearLastErrorCode: true, clearProgress: true }
    )
    expect(next.progressProcessed).toBe(429)
    expect(next.progressTotal).toBe(SYNC_PROGRESS_CONTINUUM_SCALE)
    expect(next.progressPhase).toBe('align_merge')
    expect(resolveSyncProgressMeter(next, { runningUi: true }).mode).toBe('counted')
  })

  it('enable 全链：有计数时 meter 不得因缺 phase / runningUi 变 indeterminate', () => {
    const meter = resolveSyncProgressMeter(
      {
        state: 'running',
        progressProcessed: 429,
        progressTotal: SYNC_PROGRESS_CONTINUUM_SCALE
        // 故意无 phase：模拟尾段 generic patch 后
      },
      { runningUi: true }
    )
    expect(meter.mode).toBe('counted')
    if (meter.mode === 'counted') {
      expect(meter.processed).toBe(429)
      expect(meter.ratio).toBeLessThan(1)
    }
  })

  it('空工作落定：满格后才允许 clearProgress 收起', async () => {
    store.value = {
      state: 'running',
      startedAt: '2026-12-20T00:00:00.000Z',
      progressPhase: 'pull',
      progressProcessed: 0,
      progressTotal: SYNC_PROGRESS_CONTINUUM_SCALE
    }
    // 未满格：clearProgress 被拒，且不得伪装 idle
    const blocked = await patchSyncRuntime(
      { state: 'idle', lastCompletedAt: '2026-12-20T00:02:00.000Z' },
      { clearProgress: true, clearStartedAt: true }
    )
    expect(blocked.state).toBe('running')
    expect(blocked.progressProcessed).toBe(0)
    expect(blocked.progressTotal).toBe(SYNC_PROGRESS_CONTINUUM_SCALE)

    // settleSyncRuntimeSuccess：先满格再收起
    const settled = await settleSyncRuntimeSuccess()
    expect(settled.state).toBe('idle')
    expect(settled.progressPhase).toBeUndefined()
    expect(settled.progressProcessed).toBeUndefined()
    expect(typeof settled.lastCompletedAt).toBe('string')
  })
})
