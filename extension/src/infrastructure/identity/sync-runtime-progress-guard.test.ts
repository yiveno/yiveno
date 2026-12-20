/**
 * counted 后不得被 generic running / clearProgress 抹条；落定须经本段满格。
 * 计数字段为本阶段原始 processed/total（非 continuum SCALE）。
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
      progressProcessed: 12,
      progressTotal: 78,
      progressCountKind: 'raw'
    }
    const next = await patchSyncRuntime(
      {
        state: 'running',
        startedAt: '2026-12-20T00:01:00.000Z'
      },
      { clearLastErrorCode: true, clearProgress: true }
    )
    expect(next.progressProcessed).toBe(12)
    expect(next.progressTotal).toBe(78)
    expect(next.progressPhase).toBe('align_merge')
  })

  it('enable 全链：有计数时 clearProgress 不得抹分子', async () => {
    store.value = {
      state: 'running',
      startedAt: '2026-12-20T00:00:00.000Z',
      progressProcessed: 12,
      progressTotal: 78,
      progressCountKind: 'raw'
    }
    const next = await patchSyncRuntime({ state: 'running' }, { clearProgress: true })
    expect(next.progressProcessed).toBe(12)
    expect(next.progressTotal).toBe(78)
  })

  it('空工作落定：本段满格后才允许 clearProgress 收起', async () => {
    store.value = {
      state: 'running',
      startedAt: '2026-12-20T00:00:00.000Z',
      progressPhase: 'pull',
      progressProcessed: 0,
      progressTotal: 5,
      progressCountKind: 'raw'
    }
    // 未满格：clearProgress 被拒，且不得伪装 idle
    const blocked = await patchSyncRuntime(
      { state: 'idle', lastCompletedAt: '2026-12-20T00:02:00.000Z' },
      { clearProgress: true, clearStartedAt: true }
    )
    expect(blocked.state).toBe('running')
    expect(blocked.progressProcessed).toBe(0)
    expect(blocked.progressTotal).toBe(5)

    // settleSyncRuntimeSuccess：先写满本段再收起
    const settled = await settleSyncRuntimeSuccess()
    expect(settled.state).toBe('idle')
    expect(settled.progressPhase).toBeUndefined()
    expect(settled.progressProcessed).toBeUndefined()
    expect(typeof settled.lastCompletedAt).toBe('string')
  })

  it('idle→running 新一轮：clearProgress 允许抹旧阶段与计数', async () => {
    store.value = {
      state: 'idle',
      lastCompletedAt: '2026-12-20T00:00:00.000Z',
      progressPhase: 'align_merge',
      progressProcessed: 12,
      progressTotal: 78,
      progressCountKind: 'raw'
    }
    const next = await patchSyncRuntime(
      {
        state: 'running',
        startedAt: '2026-12-20T00:03:00.000Z'
      },
      { clearLastErrorCode: true, clearProgress: true }
    )
    expect(next.state).toBe('running')
    expect(next.progressPhase).toBeUndefined()
    expect(next.progressProcessed).toBeUndefined()
    expect(next.progressTotal).toBeUndefined()
  })

  it('换阶段 clearProgressCounts：允许清旧段计数', async () => {
    store.value = {
      state: 'running',
      startedAt: '2026-12-20T00:00:00.000Z',
      progressPhase: 'pull',
      progressProcessed: 3,
      progressTotal: 10,
      progressCountKind: 'raw'
    }
    const next = await patchSyncRuntime({ progressPhase: 'push' }, { clearProgressCounts: true })
    expect(next.progressPhase).toBe('push')
    expect(next.progressProcessed).toBeUndefined()
    expect(next.progressTotal).toBeUndefined()
    expect(next.progressCountKind).toBeUndefined()
  })

  it('error 落定 clearLastCompletedAt：清掉 settle 写入的完成时间', async () => {
    store.value = {
      state: 'idle',
      lastCompletedAt: '2026-12-20T00:02:00.000Z'
    }
    const next = await patchSyncRuntime(
      { state: 'error', lastErrorCode: 'SYNC_INCREMENTAL_FAILED' },
      { clearStartedAt: true, clearLastCompletedAt: true }
    )
    expect(next.state).toBe('error')
    expect(next.lastErrorCode).toBe('SYNC_INCREMENTAL_FAILED')
    expect(next.lastCompletedAt).toBeUndefined()
  })

  it('无 raw 标记残留（旧折算帧）剥掉；真实 500/1000 带标记可写入', async () => {
    store.value = {
      state: 'running',
      startedAt: '2026-12-20T00:00:00.000Z',
      progressPhase: 'align_merge',
      progressProcessed: 444,
      progressTotal: 1000
      // 无 progressCountKind → 旧残留
    }
    // 读入时剥残留：任意 patch 都会剥无标记计数
    const cleared = await patchSyncRuntime(
      { progressPhase: 'align_merge' },
      { clearProgressCounts: true }
    )
    expect(cleared.progressProcessed).toBeUndefined()
    expect(cleared.progressTotal).toBeUndefined()
    expect(cleared.progressCountKind).toBeUndefined()

    // 真实段 total=1000：写入自动打 raw，不得按数值剥
    const raw = await patchSyncRuntime({
      progressPhase: 'pull',
      progressProcessed: 500,
      progressTotal: 1000
    })
    expect(raw.progressProcessed).toBe(500)
    expect(raw.progressTotal).toBe(1000)
    expect(raw.progressCountKind).toBe('raw')
  })
})
