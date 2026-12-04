import { describe, expect, test } from 'bun:test'

import { buildLifetimeUsageKey } from '../../config/ai-hosted'
import type { Env } from '../../types/env'
import { commitHostedQuota, getHostedQuotaSnapshot, peekHostedQuota } from './usage-quota'

type KvPutCall = { key: string; value: string; expirationTtl?: number }

function createKvMock(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial))
  const puts: KvPutCall[] = []
  return {
    store,
    puts,
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string, options?: { expirationTtl?: number }) => {
      store.set(key, value)
      const call: KvPutCall = { key, value }
      if (options?.expirationTtl !== undefined) {
        call.expirationTtl = options.expirationTtl
      }
      puts.push(call)
    }
  }
}

function createEnv(kv = createKvMock(), overrides: Record<string, unknown> = {}): Env {
  return {
    AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV'],
    ...overrides
  } as unknown as Env
}

describe('匿名终身配额', () => {
  test('第 15 次放行、第 16 次 429；monthKey=lifetime；daily* 镜像', async () => {
    const userId = 'anon-user-1'
    const kv = createKvMock({ [buildLifetimeUsageKey(userId)]: '14' })
    const env = createEnv(kv, { AI_HOSTED_ANONYMOUS_LIFETIME_QUOTA: '15' })
    const opts = { isAnonymous: true, isPro: true }

    const peek = await peekHostedQuota(env, userId, opts)
    expect(peek.allowed).toBe(true)
    if (!peek.allowed) return
    const ok = await commitHostedQuota(env, userId, peek.snapshot, opts)
    expect(ok.used).toBe(15)
    expect(ok.tier).toBe('anonymous')
    expect(ok.monthKey).toBe('lifetime')
    expect(ok.dailyUsed).toBe(15)
    expect(ok.dailyLimit).toBe(15)
    // 终身键无 TTL（设计）；不得误挂月键 expirationTtl
    const lifetimePut = kv.puts.find(p => p.key === buildLifetimeUsageKey(userId))
    expect(lifetimePut).toBeDefined()
    expect(lifetimePut?.expirationTtl).toBeUndefined()

    const denied = await peekHostedQuota(env, userId, opts)
    expect(denied.allowed).toBe(false)
    if (denied.allowed) return
    expect(denied.reason).toBe('quota_exceeded')
    expect(denied.snapshot.tier).toBe('anonymous')
    expect(denied.snapshot.used).toBe(15)
  })

  test('月配额 key 不影响终身档；isAnonymous 优先于 isPro', async () => {
    const userId = 'anon-user-2'
    const monthKey = `ai_usage:${userId}:2099-01`
    const kv = createKvMock({ [monthKey]: '999' })
    const env = createEnv(kv, { AI_HOSTED_ANONYMOUS_LIFETIME_QUOTA: '15' })

    const snap = await getHostedQuotaSnapshot(env, userId, { isAnonymous: true, isPro: true })
    expect(snap.tier).toBe('anonymous')
    expect(snap.used).toBe(0)
    expect(snap.monthKey).toBe('lifetime')
    expect(snap.limit).toBe(15)
  })
})
