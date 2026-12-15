/**
 * ai.hosted_quota：热快照 0 请求、过期合并 1、动作回填、换号丢弃、失败不猜 0。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fetchHostedQuotaMock = vi.hoisted(() => vi.fn())
const getWorkerApiAccessTokenMock = vi.hoisted(() => vi.fn())
const getAccountBindingMock = vi.hoisted(() => vi.fn())
const storage = vi.hoisted(() => new Map<string, unknown>())

vi.mock('@/infrastructure/ai/hosted-quota-api-client', () => ({
  fetchHostedQuota: (...args: unknown[]) => fetchHostedQuotaMock(...args)
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: () => getWorkerApiAccessTokenMock()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: () => getAccountBindingMock()
}))

vi.mock('@/infrastructure/storage/chrome-storage-local', () => ({
  readChromeStorageLocal: async (
    key: string,
    schema: { safeParse: (v: unknown) => { success: boolean; data?: unknown } }
  ) => {
    const raw = storage.get(key)
    if (raw === undefined) return null
    const parsed = schema.safeParse(raw)
    return parsed.success ? parsed.data : null
  },
  writeChromeStorageLocal: async (key: string, value: unknown) => {
    storage.set(key, value)
  },
  removeChromeStorageLocal: async (key: string | string[]) => {
    for (const k of Array.isArray(key) ? key : [key]) {
      storage.delete(k)
    }
  },
  writeChromeStorageLocalEntries: async (entries: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(entries)) {
      storage.set(k, v)
    }
  }
}))

import { bumpSessionEpoch, resetSessionEpochForTests } from '@/core/identity/session-epoch'
import { makeCacheEnvelope } from '@/core/data-service/cache-envelope'
import type { HostedQuotaSnapshotData } from '@/core/data-service/hosted-quota'
import {
  applyHostedQuotaActionBackfill,
  resetHostedQuotaCoordinatorForTests,
  resolveHostedQuota
} from '@/infrastructure/data-service/hosted-quota-service'

const accountId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

function quotaSnapshot(overrides?: Partial<HostedQuotaSnapshotData>): HostedQuotaSnapshotData {
  return {
    model: 'deepseek-chat',
    tier: 'free',
    used: 3,
    limit: 30,
    remaining: 27,
    dailyUsed: 1,
    dailyLimit: 20,
    dailyRemaining: 19,
    monthKey: '2026-12',
    resetsAt: '2027-01-01T00:00:00.000Z',
    ...overrides
  }
}

describe('hosted-quota-service', () => {
  beforeEach(() => {
    storage.clear()
    resetSessionEpochForTests()
    resetHostedQuotaCoordinatorForTests()
    fetchHostedQuotaMock.mockReset()
    getWorkerApiAccessTokenMock.mockReset()
    getAccountBindingMock.mockReset()
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_' + 'a'.repeat(64))
    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-01-01T00:00:00.000Z'
    })
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:8787')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('热快照：fresh 信封零网络', async () => {
    const data = quotaSnapshot()
    storage.set(
      'yiveno.data.ai.hosted_quota',
      makeCacheEnvelope({
        resourceKey: 'ai.hosted_quota',
        scopeKey: accountId,
        apiEnv: 'http://localhost:8787',
        fetchedAtMs: Date.now(),
        data
      })
    )
    const first = await resolveHostedQuota()
    const second = await resolveHostedQuota()
    expect(first.networked).toBe(false)
    expect(second.networked).toBe(false)
    expect(fetchHostedQuotaMock).not.toHaveBeenCalled()
    expect(first.data.used).toBe(3)
  })

  it('过期：合并为一次网络', async () => {
    fetchHostedQuotaMock.mockResolvedValue(quotaSnapshot({ used: 5, remaining: 25 }))
    storage.set(
      'yiveno.data.ai.hosted_quota',
      makeCacheEnvelope({
        resourceKey: 'ai.hosted_quota',
        scopeKey: accountId,
        apiEnv: 'http://localhost:8787',
        fetchedAtMs: Date.now() - 31 * 60 * 1000,
        data: quotaSnapshot()
      })
    )
    const [a, b] = await Promise.all([resolveHostedQuota(), resolveHostedQuota()])
    expect(fetchHostedQuotaMock).toHaveBeenCalledTimes(1)
    expect(a.data.used).toBe(5)
    expect(b.data.used).toBe(5)
  })

  it('动作回填成功：校准信封且不二次 GET', async () => {
    storage.set(
      'yiveno.data.ai.hosted_quota',
      makeCacheEnvelope({
        resourceKey: 'ai.hosted_quota',
        scopeKey: accountId,
        apiEnv: 'http://localhost:8787',
        fetchedAtMs: Date.now() - 60_000,
        data: quotaSnapshot({ used: 3 })
      })
    )
    const next = quotaSnapshot({ used: 4, remaining: 26 })
    const outcome = await applyHostedQuotaActionBackfill({ quota: next })
    expect(outcome).toBe('applied')
    expect(fetchHostedQuotaMock).not.toHaveBeenCalled()
    const resolved = await resolveHostedQuota()
    expect(resolved.networked).toBe(false)
    expect(resolved.data.used).toBe(4)
    expect(fetchHostedQuotaMock).not.toHaveBeenCalled()
  })

  it('配额耗尽回填：立即校准为耗尽态', async () => {
    const exhausted = quotaSnapshot({
      used: 30,
      remaining: 0,
      dailyUsed: 20,
      dailyRemaining: 0
    })
    const outcome = await applyHostedQuotaActionBackfill({
      error: 'quota_exceeded',
      ...exhausted
    })
    expect(outcome).toBe('applied')
    const resolved = await resolveHostedQuota()
    expect(resolved.data.remaining).toBe(0)
    expect(resolved.data.used).toBe(30)
  })

  it('回填字段不全：保留旧快照', async () => {
    const old = quotaSnapshot({ used: 7 })
    storage.set(
      'yiveno.data.ai.hosted_quota',
      makeCacheEnvelope({
        resourceKey: 'ai.hosted_quota',
        scopeKey: accountId,
        apiEnv: 'http://localhost:8787',
        fetchedAtMs: Date.now(),
        data: old
      })
    )
    // 字段不全会按 TTL 后台刷新；mock 仍回旧值，禁止猜成 0
    fetchHostedQuotaMock.mockResolvedValue(old)
    const outcome = await applyHostedQuotaActionBackfill({ quota: { used: 8 } })
    expect(outcome).toBe('kept_old')
    const resolved = await resolveHostedQuota()
    expect(resolved.data.used).toBe(7)
  })

  it('换号在途回填不污染', async () => {
    storage.set(
      'yiveno.data.ai.hosted_quota',
      makeCacheEnvelope({
        resourceKey: 'ai.hosted_quota',
        scopeKey: accountId,
        apiEnv: 'http://localhost:8787',
        fetchedAtMs: Date.now(),
        data: quotaSnapshot({ used: 2 })
      })
    )
    const epochAtStart = 0
    bumpSessionEpoch('test_account_switch')
    const outcome = await applyHostedQuotaActionBackfill(
      { quota: quotaSnapshot({ used: 99 }) },
      epochAtStart
    )
    expect(outcome).toBe('discarded_epoch')
    const resolved = await resolveHostedQuota()
    expect(resolved.data.used).toBe(2)
  })

  it('拉取失败保留旧快照，不猜 0', async () => {
    storage.set(
      'yiveno.data.ai.hosted_quota',
      makeCacheEnvelope({
        resourceKey: 'ai.hosted_quota',
        scopeKey: accountId,
        apiEnv: 'http://localhost:8787',
        fetchedAtMs: Date.now() - 31 * 60 * 1000,
        data: quotaSnapshot({ used: 11, remaining: 19 })
      })
    )
    fetchHostedQuotaMock.mockRejectedValue(new Error('network_error'))
    const resolved = await resolveHostedQuota({ force: true, forceReason: 'user_explicit_retry' })
    expect(resolved.data.used).toBe(11)
    expect(resolved.data.remaining).toBe(19)
  })
})
