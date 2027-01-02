/**
 * 空库云同步分流优先级（仅 runtime 实证面；不预设未开同步）。
 */
import { describe, expect, it } from 'vitest'

import { resolveEmptyVaultSyncSurface } from '@/core/identity/empty-vault-sync-surface'
import type { SyncRuntime } from '@/core/identity/sync-runtime'

function runningRuntime(partial?: Partial<SyncRuntime>): SyncRuntime {
  return {
    state: 'running',
    startedAt: new Date().toISOString(),
    progressPhase: 'align_remote',
    progressProcessed: 2,
    progressTotal: 10,
    progressCountKind: 'raw',
    ...partial
  }
}

describe('resolveEmptyVaultSyncSurface', () => {
  it('非空库 → none', () => {
    const surface = resolveEmptyVaultSyncSurface({
      vaultEmpty: false,
      runtimeKnown: true,
      runtime: runningRuntime(),
      nowMs: Date.now()
    })
    expect(surface.kind).toBe('none')
  })

  it('空库 + running → pulling（有计数）', () => {
    const surface = resolveEmptyVaultSyncSurface({
      vaultEmpty: true,
      runtimeKnown: true,
      runtime: runningRuntime(),
      nowMs: Date.now()
    })
    expect(surface.kind).toBe('pulling')
    expect(surface.progress.mode).toBe('counted')
  })

  it('空库 + running 无计数 → pulling unknown（不折算百分比）', () => {
    const surface = resolveEmptyVaultSyncSurface({
      vaultEmpty: true,
      runtimeKnown: true,
      runtime: {
        state: 'running',
        startedAt: new Date().toISOString(),
        progressPhase: 'align_remote'
      },
      nowMs: Date.now()
    })
    expect(surface.kind).toBe('pulling')
    expect(surface.progress.mode).toBe('unknown')
  })

  it('空库 + error → failed', () => {
    const surface = resolveEmptyVaultSyncSurface({
      vaultEmpty: true,
      runtimeKnown: true,
      runtime: { state: 'error', lastErrorCode: 'SYNC_PULL_FAILED' },
      nowMs: Date.now()
    })
    expect(surface.kind).toBe('failed')
  })

  it('空库 + idle → none（不预设未开云同步）', () => {
    const surface = resolveEmptyVaultSyncSurface({
      vaultEmpty: true,
      runtimeKnown: true,
      runtime: { state: 'idle' },
      nowMs: Date.now()
    })
    expect(surface.kind).toBe('none')
  })

  it('本会话曾非空后删空 → 即使 error 也不走云拉回失败面', () => {
    const surface = resolveEmptyVaultSyncSurface({
      vaultEmpty: true,
      runtimeKnown: true,
      runtime: { state: 'error', lastErrorCode: 'SYNC_PULL_FAILED' },
      nowMs: Date.now(),
      allowCloudSyncSurface: false
    })
    expect(surface.kind).toBe('none')
  })
})
