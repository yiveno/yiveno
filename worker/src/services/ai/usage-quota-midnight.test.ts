/**
 * P1-5：peek 在 UTC 午夜前、commit 在午夜后时，须写回 peek 日键，不得污染次日键。
 */
import { describe, expect, test } from 'bun:test'

import { buildDailyUsageKey, buildMonthlyUsageKey } from '../../config/ai-hosted'
import type { Env } from '../../types/env'
import { commitHostedQuota, getHostedQuotaSnapshot } from './usage-quota'

type KvPutCall = { key: string; value: string }

function createKvMock(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial))
  const puts: KvPutCall[] = []
  return {
    store,
    puts,
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => {
      store.set(key, value)
      puts.push({ key, value })
    }
  }
}

describe('commitHostedQuota · 跨 UTC 午夜', () => {
  test('peek 日1、commit 日2：写回日1 键；次日 peek 日盖不脏', async () => {
    const userId = 'u-midnight'
    const peekAt = new Date('2026-03-01T23:59:50.000Z')
    const commitAt = new Date('2026-03-02T00:00:10.000Z')
    const monthKey = buildMonthlyUsageKey(userId, peekAt)
    const day1Key = buildDailyUsageKey(userId, peekAt)
    const day2Key = buildDailyUsageKey(userId, commitAt)
    expect(day1Key).not.toBe(day2Key)

    const kv = createKvMock({
      [monthKey]: '4',
      [day1Key]: '2'
    })
    const env = {
      AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV'],
      AI_HOSTED_FREE_MONTHLY_QUOTA: '60',
      AI_HOSTED_FREE_DAILY_CAP: '10'
    } as unknown as Env

    // 用 peekAt 构造与墙钟无关的快照键（模拟午夜前 peek）
    const peeked = await getHostedQuotaSnapshot(env, userId, false, peekAt)
    expect(peeked.dayKey).toBe(day1Key)
    expect(peeked.dailyUsed).toBe(2)
    expect(peeked.monthKey).toBe(monthKey)

    // commit 发生在次日墙钟；仍须写 day1Key
    const next = await commitHostedQuota(env, userId, peeked, false)
    expect(next.dailyUsed).toBe(3)
    expect(next.dayKey).toBe(day1Key)
    expect(kv.store.get(day1Key)).toBe('3')
    expect(kv.store.get(day2Key)).toBeUndefined()
    expect(kv.puts.some(p => p.key === day2Key)).toBe(false)

    // 次日 peek：日盖从 0 起，未被前日累计锁死
    const nextDay = await getHostedQuotaSnapshot(env, userId, false, commitAt)
    expect(nextDay.dayKey).toBe(day2Key)
    expect(nextDay.dailyUsed).toBe(0)
    expect(nextDay.used).toBe(5)
  })

  test('并发 commit re-get：后写读到先写增量，不丢账', async () => {
    const userId = 'u-reget'
    const now = new Date('2026-04-15T12:00:00.000Z')
    const monthKey = buildMonthlyUsageKey(userId, now)
    const dayKey = buildDailyUsageKey(userId, now)
    const kv = createKvMock({ [monthKey]: '10', [dayKey]: '3' })
    const env = {
      AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV'],
      AI_HOSTED_FREE_MONTHLY_QUOTA: '60',
      AI_HOSTED_FREE_DAILY_CAP: '20'
    } as unknown as Env

    const peeked = await getHostedQuotaSnapshot(env, userId, false, now)
    expect(peeked.used).toBe(10)

    const first = await commitHostedQuota(env, userId, peeked, false)
    expect(first.used).toBe(11)
    // 第二笔仍拿同一陈旧 peeked；re-get 后应为 12
    const second = await commitHostedQuota(env, userId, peeked, false)
    expect(second.used).toBe(12)
    expect(kv.store.get(monthKey)).toBe('12')
    expect(kv.store.get(dayKey)).toBe('5')
  })
})
