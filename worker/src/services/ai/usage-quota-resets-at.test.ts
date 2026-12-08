import { describe, expect, test } from 'bun:test'

import {
  getHostedQuotaSnapshot,
  nextUtcMonthBoundaryIso,
  type HostedQuotaSnapshot
} from './usage-quota'
import type { Env } from '../../types/env'

function envWithKv(values: Record<string, string> = {}): Env {
  return {
    AI_USAGE_KV: {
      get: async (key: string) => values[key] ?? null,
      put: async () => undefined,
      delete: async () => undefined,
      list: async () => ({ keys: [], list_complete: true, cacheStatus: null })
    }
  } as unknown as Env
}

describe('nextUtcMonthBoundaryIso', () => {
  test('月中 → 下月 1 日 00:00:00.000Z', () => {
    expect(nextUtcMonthBoundaryIso(new Date('2026-05-15T12:34:56.789Z'))).toBe(
      '2026-06-01T00:00:00.000Z'
    )
  })

  test('12 月 → 跨年 1 月 1 日', () => {
    expect(nextUtcMonthBoundaryIso(new Date('2026-12-31T23:59:59.999Z'))).toBe(
      '2027-01-01T00:00:00.000Z'
    )
  })

  test('已是月初 00:00Z → 仍指向下月 1 日', () => {
    expect(nextUtcMonthBoundaryIso(new Date('2026-03-01T00:00:00.000Z'))).toBe(
      '2026-04-01T00:00:00.000Z'
    )
  })
})

describe('HostedQuotaSnapshot.resetsAt', () => {
  test('匿名终身档 → resetsAt null', async () => {
    const snap = await getHostedQuotaSnapshot(envWithKv(), 'user-anon', {
      isAnonymous: true,
      isPro: false
    })
    expect(snap.tier).toBe('anonymous')
    expect(snap.resetsAt).toBeNull()
  })

  test('free 月档 → resetsAt 为下个 UTC 月界', async () => {
    const snap: HostedQuotaSnapshot = await getHostedQuotaSnapshot(envWithKv(), 'user-free', false)
    expect(snap.tier).toBe('free')
    expect(snap.resetsAt).toBe(nextUtcMonthBoundaryIso())
  })
})
