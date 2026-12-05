import { describe, expect, it } from 'bun:test'

import {
  AI_DREAMING_FREE_DAILY_CAP,
  AI_DREAMING_FREE_MONTHLY_QUOTA,
  AI_DREAMING_PRO_DAILY_CAP,
  AI_DREAMING_PRO_MONTHLY_QUOTA,
  commitDreamingQuota,
  peekDreamingQuota,
  shouldCommitDreamingQuotaForResults,
  type DreamingQuotaSnapshot
} from './dreaming-quota'
import type { Env } from '../../types/env'

type KvPutCall = { key: string; value: string; expirationTtl?: number }

function createKv(initial: Record<string, string> = {}) {
  const store = { ...initial }
  const puts: KvPutCall[] = []
  return {
    puts,
    async get(key: string) {
      return store[key] ?? null
    },
    async put(key: string, value: string, options?: { expirationTtl?: number }) {
      store[key] = value
      const call: KvPutCall = { key, value }
      if (options?.expirationTtl !== undefined) {
        call.expirationTtl = options.expirationTtl
      }
      puts.push(call)
    },
    store
  }
}

describe('dreaming-quota', () => {
  it('分档常量按决策锁定', () => {
    expect(AI_DREAMING_FREE_DAILY_CAP).toBe(5)
    expect(AI_DREAMING_FREE_MONTHLY_QUOTA).toBe(20)
    expect(AI_DREAMING_PRO_DAILY_CAP).toBe(30)
    expect(AI_DREAMING_PRO_MONTHLY_QUOTA).toBe(300)
  })

  it('超日盖 peek 拒绝；成功后 commit 才递增', async () => {
    const kv = createKv()
    const env = { AI_USAGE_KV: kv } as unknown as Env
    const userId = '11111111-1111-4111-8111-111111111111'

    const first = await peekDreamingQuota(env, userId, false)
    expect(first.allowed).toBe(true)
    if (!first.allowed) {
      return
    }
    const after = await commitDreamingQuota(env, first.snapshot)
    expect(after.dailyUsed).toBe(1)
    expect(after.used).toBe(1)
    const monthPut = kv.puts.find(p => p.key === first.snapshot.monthKey)
    const dayPut = kv.puts.find(p => p.key === first.snapshot.dayKey)
    expect(monthPut?.expirationTtl).toBe(40 * 24 * 3600)
    expect(dayPut?.expirationTtl).toBe(60 * 60 * 48)

    // 灌满日盖
    const filled: DreamingQuotaSnapshot = {
      ...after,
      dailyUsed: AI_DREAMING_FREE_DAILY_CAP,
      dailyRemaining: 0
    }
    await kv.put(filled.dayKey, String(AI_DREAMING_FREE_DAILY_CAP))
    const blocked = await peekDreamingQuota(env, userId, false)
    expect(blocked.allowed).toBe(false)
    if (blocked.allowed) {
      return
    }
    expect(blocked.reason).toBe('daily_cap_exceeded')
  })

  it('仅当至少一条 ok 才记账；全 dropped/omitted/empty 不增配额', () => {
    expect(shouldCommitDreamingQuotaForResults([{ status: 'ok' }])).toBe(true)
    expect(
      shouldCommitDreamingQuotaForResults([
        { status: 'ok' },
        { status: 'dropped' },
        { status: 'empty' }
      ])
    ).toBe(true)
    expect(
      shouldCommitDreamingQuotaForResults([
        { status: 'dropped' },
        { status: 'omitted' },
        { status: 'empty' }
      ])
    ).toBe(false)
    expect(shouldCommitDreamingQuotaForResults([])).toBe(false)
  })
})
