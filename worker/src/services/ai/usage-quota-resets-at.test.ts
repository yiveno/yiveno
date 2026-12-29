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

describe('HostedQuotaSnapshot.resetsAt / 周期键', () => {
  test('free 月档 → resetsAt 为下个 UTC 月界；键为自然月', async () => {
    const now = new Date('2026-12-30T12:00:00.000Z')
    const snap: HostedQuotaSnapshot = await getHostedQuotaSnapshot(
      envWithKv(),
      'user-free',
      false,
      now
    )
    expect(snap.tier).toBe('free')
    expect(snap.resetsAt).toBe(nextUtcMonthBoundaryIso(now))
    expect(snap.monthKey).toBe('ai_usage:user-free:2026-12')
  })

  test('Pro → resetsAt=续订日；键跟订阅起点；不清零承接旧自然月', async () => {
    const now = new Date('2026-12-30T12:00:00.000Z')
    const userId = 'user-pro'
    const legacyKey = `ai_usage:${userId}:2026-12`
    const snap = await getHostedQuotaSnapshot(
      envWithKv({ [legacyKey]: '17' }),
      userId,
      {
        isPro: true,
        currentPeriodStart: '2026-12-15T00:00:00.000Z',
        currentPeriodEnd: '2027-01-15T00:00:00.000Z'
      },
      now
    )
    expect(snap.tier).toBe('pro')
    expect(snap.resetsAt).toBe('2027-01-15T00:00:00.000Z')
    expect(snap.monthKey).toBe(`ai_usage:${userId}:p:2026-12-15`)
    expect(snap.used).toBe(17)
  })

  test('Pro 续订日当天新周期 → 用量从 0（不承接同月旧键）', async () => {
    const now = new Date('2027-01-15T00:30:00.000Z')
    const userId = 'user-pro-renew'
    const legacyKey = `ai_usage:${userId}:2027-01`
    const snap = await getHostedQuotaSnapshot(
      envWithKv({ [legacyKey]: '88' }),
      userId,
      {
        isPro: true,
        currentPeriodStart: '2027-01-15T00:00:00.000Z',
        currentPeriodEnd: '2027-02-15T00:00:00.000Z'
      },
      now
    )
    expect(snap.monthKey).toBe(`ai_usage:${userId}:p:2027-01-15`)
    expect(snap.used).toBe(0)
    expect(snap.resetsAt).toBe('2027-02-15T00:00:00.000Z')
  })
})
