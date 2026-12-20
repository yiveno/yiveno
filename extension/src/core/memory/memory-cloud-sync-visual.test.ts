/**
 * 条目云同步视觉态。
 */
import { describe, expect, it } from 'vitest'

import {
  isMemoryExcerptPendingCloudPush,
  resolveMemoryCloudSyncVisualState
} from '@/core/memory/memory-cloud-sync-visual'

const NOW = Date.parse('2026-12-21T08:00:00.000Z')

describe('isMemoryExcerptPendingCloudPush', () => {
  it('非摘录 / 未登录 / 未开同步 → false', () => {
    expect(
      isMemoryExcerptPendingCloudPush({
        itemType: 'bookmark',
        signedIn: true,
        syncEnabled: true,
        lastPushedAt: undefined,
        updatedAt: '2026-12-21T07:00:00.000Z'
      })
    ).toBe(false)
    expect(
      isMemoryExcerptPendingCloudPush({
        itemType: 'text_excerpt',
        signedIn: false,
        syncEnabled: true,
        lastPushedAt: undefined,
        updatedAt: '2026-12-21T07:00:00.000Z'
      })
    ).toBe(false)
    expect(
      isMemoryExcerptPendingCloudPush({
        itemType: 'text_excerpt',
        signedIn: true,
        syncEnabled: false,
        lastPushedAt: undefined,
        updatedAt: '2026-12-21T07:00:00.000Z'
      })
    ).toBe(false)
  })

  it('无水位或 updatedAt 严格大于水位 → true；等于 → false', () => {
    expect(
      isMemoryExcerptPendingCloudPush({
        itemType: 'text_excerpt',
        signedIn: true,
        syncEnabled: true,
        lastPushedAt: undefined,
        updatedAt: '2026-12-21T07:00:00.000Z'
      })
    ).toBe(true)
    expect(
      isMemoryExcerptPendingCloudPush({
        itemType: 'text_excerpt',
        signedIn: true,
        syncEnabled: true,
        lastPushedAt: '2026-12-21T06:00:00.000Z',
        updatedAt: '2026-12-21T07:00:00.000Z'
      })
    ).toBe(true)
    expect(
      isMemoryExcerptPendingCloudPush({
        itemType: 'text_excerpt',
        signedIn: true,
        syncEnabled: true,
        lastPushedAt: '2026-12-21T07:00:00.000Z',
        updatedAt: '2026-12-21T07:00:00.000Z'
      })
    ).toBe(false)
  })
})

describe('resolveMemoryCloudSyncVisualState', () => {
  const base = {
    itemType: 'text_excerpt' as const,
    signedIn: true,
    syncEnabled: true,
    updatedAt: '2026-12-21T07:00:00.000Z',
    nowMs: NOW
  }

  it('不适用 → null', () => {
    expect(
      resolveMemoryCloudSyncVisualState({
        ...base,
        itemType: 'bookmark',
        lastPushedAt: undefined,
        syncRuntime: null
      })
    ).toBeNull()
    expect(
      resolveMemoryCloudSyncVisualState({
        ...base,
        signedIn: false,
        lastPushedAt: undefined,
        syncRuntime: null
      })
    ).toBeNull()
  })

  it('已推 → synced；待推 → unsynced；待推且 runtime running → syncing', () => {
    expect(
      resolveMemoryCloudSyncVisualState({
        ...base,
        lastPushedAt: '2026-12-21T07:00:00.000Z',
        syncRuntime: { state: 'idle' }
      })
    ).toBe('synced')
    expect(
      resolveMemoryCloudSyncVisualState({
        ...base,
        lastPushedAt: '2026-12-21T06:00:00.000Z',
        syncRuntime: { state: 'idle' }
      })
    ).toBe('unsynced')
    expect(
      resolveMemoryCloudSyncVisualState({
        ...base,
        lastPushedAt: '2026-12-21T06:00:00.000Z',
        syncRuntime: { state: 'running', startedAt: new Date(NOW - 1000).toISOString() }
      })
    ).toBe('syncing')
  })

  it('已推即便 runtime running 仍 synced（本条无需推）', () => {
    expect(
      resolveMemoryCloudSyncVisualState({
        ...base,
        lastPushedAt: '2026-12-21T07:00:00.000Z',
        syncRuntime: { state: 'running', startedAt: new Date(NOW - 1000).toISOString() }
      })
    ).toBe('synced')
  })
})
