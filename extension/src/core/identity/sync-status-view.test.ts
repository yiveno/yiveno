/**
 * 同步状态行纯函数：四态文案 + stale running + spinning 三源 + 分阶段真进度。
 */
import { describe, expect, it } from 'vitest'

import {
  SYNC_PROGRESS_COUNT_KIND_RAW,
  SYNC_RUNTIME_STALE_RUNNING_MS
} from '@/core/identity/sync-runtime'
import {
  advanceSyncProgressCountedLatch,
  isSyncIconSpinning,
  isSyncRuntimeRunningFresh,
  isUntrustedProgressCountResidual,
  LEGACY_SYNC_PROGRESS_CONTINUUM_SCALE,
  resolveSyncProgressPresentation,
  resolveSyncStatusView
} from '@/core/identity/sync-status-view'

const NOW = Date.parse('2026-06-01T12:00:00.000Z')

describe('isSyncRuntimeRunningFresh', () => {
  it('state=running 且 startedAt 在 5 分钟内 → true', () => {
    expect(
      isSyncRuntimeRunningFresh(
        {
          state: 'running',
          startedAt: new Date(NOW - 60_000).toISOString()
        },
        NOW
      )
    ).toBe(true)
  })

  it('刚好未满 5 分钟 → true；满 5 分钟 → false', () => {
    expect(
      isSyncRuntimeRunningFresh(
        {
          state: 'running',
          startedAt: new Date(NOW - (SYNC_RUNTIME_STALE_RUNNING_MS - 1)).toISOString()
        },
        NOW
      )
    ).toBe(true)
    expect(
      isSyncRuntimeRunningFresh(
        {
          state: 'running',
          startedAt: new Date(NOW - SYNC_RUNTIME_STALE_RUNNING_MS).toISOString()
        },
        NOW
      )
    ).toBe(false)
  })

  it('缺 startedAt / 非 running / null → false', () => {
    expect(isSyncRuntimeRunningFresh({ state: 'running' }, NOW)).toBe(false)
    expect(isSyncRuntimeRunningFresh({ state: 'idle' }, NOW)).toBe(false)
    expect(isSyncRuntimeRunningFresh(null, NOW)).toBe(false)
  })
})

describe('isSyncIconSpinning', () => {
  it('三源任一为真即旋转', () => {
    expect(
      isSyncIconSpinning({
        runtimeRunningFresh: true,
        enabling: false,
        runningIncrementalSync: false
      })
    ).toBe(true)
    expect(
      isSyncIconSpinning({
        runtimeRunningFresh: false,
        enabling: true,
        runningIncrementalSync: false
      })
    ).toBe(true)
    expect(
      isSyncIconSpinning({
        runtimeRunningFresh: false,
        enabling: false,
        runningIncrementalSync: true
      })
    ).toBe(true)
    expect(
      isSyncIconSpinning({
        runtimeRunningFresh: false,
        enabling: false,
        runningIncrementalSync: false
      })
    ).toBe(false)
  })
})

describe('resolveSyncStatusView', () => {
  it('runtime 未知 → empty', () => {
    expect(
      resolveSyncStatusView({
        runtimeKnown: false,
        runtime: null,
        nowMs: NOW
      })
    ).toEqual({ kind: 'empty' })
  })

  it('localSpinning 优先 → running', () => {
    expect(
      resolveSyncStatusView({
        runtimeKnown: true,
        runtime: { state: 'idle' },
        nowMs: NOW,
        localSpinning: true
      })
    ).toEqual({ kind: 'running' })
  })

  it('新鲜 running → running；stale running 按 idle 路径', () => {
    expect(
      resolveSyncStatusView({
        runtimeKnown: true,
        runtime: {
          state: 'running',
          startedAt: new Date(NOW - 1_000).toISOString()
        },
        nowMs: NOW
      })
    ).toEqual({ kind: 'running' })

    expect(
      resolveSyncStatusView({
        runtimeKnown: true,
        runtime: {
          state: 'running',
          startedAt: new Date(NOW - SYNC_RUNTIME_STALE_RUNNING_MS).toISOString(),
          lastCompletedAt: '2026-05-01T00:00:00.000Z'
        },
        nowMs: NOW
      })
    ).toEqual({ kind: 'last', lastCompletedAt: '2026-05-01T00:00:00.000Z' })
  })

  it('error / last / never 四态', () => {
    expect(
      resolveSyncStatusView({
        runtimeKnown: true,
        runtime: { state: 'error', lastErrorCode: 'SYNC_INCREMENTAL_FAILED' },
        nowMs: NOW
      })
    ).toEqual({ kind: 'error' })

    expect(
      resolveSyncStatusView({
        runtimeKnown: true,
        runtime: { state: 'idle', lastCompletedAt: '2026-05-01T00:00:00.000Z' },
        nowMs: NOW
      })
    ).toEqual({ kind: 'last', lastCompletedAt: '2026-05-01T00:00:00.000Z' })

    expect(
      resolveSyncStatusView({
        runtimeKnown: true,
        runtime: { state: 'idle' },
        nowMs: NOW
      })
    ).toEqual({ kind: 'never' })
  })

  it('部分失败：error 优先于 lastCompletedAt，禁止冒充全成功', () => {
    expect(
      resolveSyncStatusView({
        runtimeKnown: true,
        runtime: {
          state: 'error',
          lastErrorCode: 'SYNC_INCREMENTAL_FAILED',
          lastCompletedAt: '2026-05-01T00:00:00.000Z'
        },
        nowMs: NOW
      })
    ).toEqual({ kind: 'error' })
  })
})

describe('resolveSyncProgressPresentation', () => {
  it('counted 段输出真比例（processed/total）', () => {
    const out = resolveSyncProgressPresentation({
      runtime: {
        state: 'running',
        progressPhase: 'align_merge',
        progressProcessed: 12,
        progressTotal: 78,
        progressCountKind: SYNC_PROGRESS_COUNT_KIND_RAW
      },
      runningUi: true
    })
    expect(out).toEqual({
      mode: 'counted',
      phase: 'align_merge',
      phaseGroup: 'align',
      processed: 12,
      total: 78,
      ratio: 12 / 78
    })
  })

  it('未知段：无计数 → unknown（无合成 0）', () => {
    expect(
      resolveSyncProgressPresentation({
        runtime: { state: 'running', progressPhase: 'pull' },
        runningUi: true
      })
    ).toEqual({
      mode: 'unknown',
      phase: 'pull',
      phaseGroup: 'pull'
    })
  })

  it('落定删计数空窗：保持上一 counted 帧，不合成 0', () => {
    const out = resolveSyncProgressPresentation({
      runtime: { state: 'idle' },
      runningUi: true,
      previousCounted: { phase: 'push', processed: 5, total: 10 }
    })
    expect(out).toMatchObject({
      mode: 'counted',
      phase: 'push',
      processed: 5,
      total: 10,
      ratio: 0.5
    })
  })

  it('同阶段 processed 回退被单调保护挡住', () => {
    const out = resolveSyncProgressPresentation({
      runtime: {
        state: 'running',
        progressPhase: 'pull',
        progressProcessed: 0,
        progressTotal: 40,
        progressCountKind: SYNC_PROGRESS_COUNT_KIND_RAW
      },
      runningUi: true,
      previousCounted: { phase: 'pull', processed: 18, total: 40 }
    })
    expect(out).toMatchObject({
      mode: 'counted',
      phase: 'pull',
      processed: 18,
      total: 40
    })
  })

  it('阶段切换允许重开（新阶段 0/total）', () => {
    const out = resolveSyncProgressPresentation({
      runtime: {
        state: 'running',
        progressPhase: 'push',
        progressProcessed: 0,
        progressTotal: 9,
        progressCountKind: SYNC_PROGRESS_COUNT_KIND_RAW
      },
      runningUi: true,
      previousCounted: { phase: 'pull', processed: 40, total: 40 }
    })
    expect(out).toMatchObject({
      mode: 'counted',
      phase: 'push',
      processed: 0,
      total: 9,
      ratio: 0
    })
  })

  it('空闲非忙碌 → none', () => {
    expect(
      resolveSyncProgressPresentation({
        runtime: { state: 'idle', lastCompletedAt: '2026-05-01T00:00:00.000Z' },
        runningUi: false
      })
    ).toEqual({ mode: 'none' })
  })

  it('满条 80/80 仍 running：收起 counted，改 unknown（阶段 + collapsedFullLatch）', () => {
    const out = resolveSyncProgressPresentation({
      runtime: {
        state: 'running',
        progressPhase: 'align_merge',
        progressProcessed: 80,
        progressTotal: 80,
        progressCountKind: SYNC_PROGRESS_COUNT_KIND_RAW
      },
      runningUi: true,
      previousCounted: { phase: 'align_merge', processed: 71, total: 80 }
    })
    expect(out).toMatchObject({
      mode: 'unknown',
      phase: 'align_merge',
      phaseGroup: 'align',
      collapsedFullLatch: { phase: 'align_merge', processed: 80, total: 80 }
    })
    expect(out).not.toMatchObject({ mode: 'counted' })
  })

  it('满条后无计数段：不 sticky 满格条，保持 unknown', () => {
    const out = resolveSyncProgressPresentation({
      runtime: { state: 'running', progressPhase: 'pull' },
      runningUi: true,
      previousCounted: { phase: 'align_merge', processed: 80, total: 80 }
    })
    expect(out).toMatchObject({
      mode: 'unknown',
      phase: 'pull',
      phaseGroup: 'pull'
    })
    expect(out).not.toMatchObject({ mode: 'counted', total: 80 })
  })

  it('未满 counted 仍出条（71/80）', () => {
    const out = resolveSyncProgressPresentation({
      runtime: {
        state: 'running',
        progressPhase: 'align_merge',
        progressProcessed: 71,
        progressTotal: 80,
        progressCountKind: SYNC_PROGRESS_COUNT_KIND_RAW
      },
      runningUi: true
    })
    expect(out).toMatchObject({
      mode: 'counted',
      processed: 71,
      total: 80,
      ratio: 71 / 80
    })
  })

  it('失败态满格仍 counted 停位（不收起）', () => {
    const out = resolveSyncProgressPresentation({
      runtime: {
        state: 'error',
        progressPhase: 'align_merge',
        progressProcessed: 80,
        progressTotal: 80,
        progressCountKind: SYNC_PROGRESS_COUNT_KIND_RAW,
        lastErrorCode: 'SYNC_INCREMENTAL_FAILED'
      },
      runningUi: false
    })
    expect(out).toMatchObject({
      mode: 'counted',
      processed: 80,
      total: 80,
      ratio: 1
    })
  })

  it('落定 idle：none（满条收起语义不改变落定）', () => {
    expect(
      resolveSyncProgressPresentation({
        runtime: { state: 'idle', lastCompletedAt: '2026-12-20T00:10:00.000Z' },
        runningUi: false,
        previousCounted: { phase: 'align_merge', processed: 80, total: 80 }
      })
    ).toEqual({ mode: 'none' })
  })

  it('真实 500/1000（带 raw 标记）正常出条，不因 total===SCALE 误拒', () => {
    const out = resolveSyncProgressPresentation({
      runtime: {
        state: 'running',
        progressPhase: 'pull',
        progressProcessed: 500,
        progressTotal: 1000,
        progressCountKind: SYNC_PROGRESS_COUNT_KIND_RAW
      },
      runningUi: true
    })
    expect(out).toEqual({
      mode: 'counted',
      phase: 'pull',
      phaseGroup: 'pull',
      processed: 500,
      total: 1000,
      ratio: 0.5
    })
  })

  it('旧折算帧无 raw 标记（如 444/1000）→ unknown，禁止当 counted', () => {
    const residual = {
      state: 'running' as const,
      progressPhase: 'align_merge' as const,
      progressProcessed: 444,
      progressTotal: LEGACY_SYNC_PROGRESS_CONTINUUM_SCALE
    }
    expect(isUntrustedProgressCountResidual(residual)).toBe(true)
    const out = resolveSyncProgressPresentation({
      runtime: residual,
      runningUi: true
    })
    expect(out).toEqual({
      mode: 'unknown',
      phase: 'align_merge',
      phaseGroup: 'align'
    })
    expect(out).not.toMatchObject({ mode: 'counted', total: 1000 })
  })
})

describe('空工作 / 未知段呈现序列', () => {
  it('空工作：running 无计数 → unknown（不合成条）→ 落定 none', () => {
    const runningUnknown = resolveSyncProgressPresentation({
      runtime: { state: 'running' },
      runningUi: true
    })
    expect(runningUnknown).toEqual({
      mode: 'unknown',
      phase: null,
      phaseGroup: null
    })

    // 残留 align 阶段名但无计数：仍 unknown（UI 文案层改通用「正在同步…」）
    const alignUnknown = resolveSyncProgressPresentation({
      runtime: { state: 'running', progressPhase: 'align_merge' },
      runningUi: true
    })
    expect(alignUnknown).toEqual({
      mode: 'unknown',
      phase: 'align_merge',
      phaseGroup: 'align'
    })
    expect(alignUnknown).not.toMatchObject({ mode: 'counted' })

    const settled = resolveSyncProgressPresentation({
      runtime: { state: 'idle', lastCompletedAt: '2026-12-20T00:00:00.000Z' },
      runningUi: false
    })
    expect(settled).toEqual({ mode: 'none' })
  })

  it('有待处理计数：立刻 counted 出条（0/total），禁止长期 unknown', () => {
    const open = resolveSyncProgressPresentation({
      runtime: {
        state: 'running',
        progressPhase: 'align_merge',
        progressProcessed: 0,
        progressTotal: 78,
        progressCountKind: SYNC_PROGRESS_COUNT_KIND_RAW
      },
      runningUi: true
    })
    expect(open).toMatchObject({
      mode: 'counted',
      phase: 'align_merge',
      processed: 0,
      total: 78,
      ratio: 0
    })
  })
})

describe('advanceSyncProgressCountedLatch', () => {
  it('counted 稳态一步收敛（防 computed↔ref 自触发递归）', () => {
    let latch: ReturnType<typeof advanceSyncProgressCountedLatch> = null
    const runtime = {
      state: 'running' as const,
      progressPhase: 'pull' as const,
      progressProcessed: 3,
      progressTotal: 10,
      progressCountKind: SYNC_PROGRESS_COUNT_KIND_RAW
    }
    let convergedAt = -1
    for (let i = 0; i < 50; i++) {
      const presentation = resolveSyncProgressPresentation({
        runtime,
        runningUi: true,
        previousCounted: latch
      })
      const next = advanceSyncProgressCountedLatch({
        previous: latch,
        presentation,
        runningUi: true,
        statusKind: 'running'
      })
      if (
        latch &&
        next &&
        latch.phase === next.phase &&
        latch.processed === next.processed &&
        latch.total === next.total
      ) {
        convergedAt = i
        break
      }
      latch = next
    }
    expect(convergedAt).toBeLessThanOrEqual(1)
    expect(latch).toEqual({ phase: 'pull', processed: 3, total: 10 })
  })

  it('空闲收起清 latch；忙碌未知段保留 previous', () => {
    const previous = { phase: 'push' as const, processed: 2, total: 5 }
    expect(
      advanceSyncProgressCountedLatch({
        previous,
        presentation: { mode: 'none' },
        runningUi: false,
        statusKind: 'last'
      })
    ).toBeNull()
    expect(
      advanceSyncProgressCountedLatch({
        previous,
        presentation: { mode: 'unknown', phase: 'pull', phaseGroup: 'pull' },
        runningUi: true,
        statusKind: 'running'
      })
    ).toEqual(previous)
  })

  it('满条收起 unknown：latch 推进到满格', () => {
    const previous = { phase: 'align_merge' as const, processed: 71, total: 80 }
    const full = { phase: 'align_merge' as const, processed: 80, total: 80 }
    expect(
      advanceSyncProgressCountedLatch({
        previous,
        presentation: {
          mode: 'unknown',
          phase: 'align_merge',
          phaseGroup: 'align',
          collapsedFullLatch: full
        },
        runningUi: true,
        statusKind: 'running'
      })
    ).toEqual(full)
  })
})
