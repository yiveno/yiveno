/**
 * 同步状态行纯函数：四态文案 + stale running + spinning 三源。
 * 进度条 / meter 已从呈现层拆除（批 A）；引擎 continuum 另测。
 */
import { describe, expect, it } from 'vitest'

import { SYNC_RUNTIME_STALE_RUNNING_MS } from '@/core/identity/sync-runtime'
import {
  isSyncIconSpinning,
  isSyncRuntimeRunningFresh,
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
})
