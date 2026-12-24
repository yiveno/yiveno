/**
 * getSubscriptionSnapshot：scoped 信封读（异 scope / 损坏 → null）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const storage = vi.hoisted(() => new Map<string, unknown>())
const getAccountBindingMock = vi.hoisted(() => vi.fn())
const getDeviceSessionMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: () => getAccountBindingMock()
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: () => getDeviceSessionMock(),
  setDeviceSession: vi.fn()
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

vi.mock('@/infrastructure/sync/memory-cloud-sync-alarm', () => ({
  ensureMemoryCloudSyncAlarm: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: vi.fn(async () => ({ enabled: false })),
  patchSyncPrefs: vi.fn(async () => ({ enabled: false }))
}))

import { makeCacheEnvelope } from '@/core/data-service/cache-envelope'
import { resetSessionEpochForTests } from '@/core/identity/session-epoch'
import {
  getSubscriptionSnapshot,
  setSubscriptionSnapshot
} from '@/infrastructure/identity/subscription-service'

const accountId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const otherAccountId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const apiEnv = 'http://localhost:8787'

const proSub = {
  isPro: true as const,
  tier: 'pro' as const,
  status: 'active' as const,
  currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
  cancelAtPeriodEnd: false,
  planId: 'pro_monthly' as const
}

describe('getSubscriptionSnapshot · scoped 信封', () => {
  beforeEach(() => {
    storage.clear()
    resetSessionEpochForTests()
    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-01-01T00:00:00.000Z'
    })
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_' + 'a'.repeat(64),
      deviceId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      userId: accountId,
      createdAt: '2026-01-01T00:00:00.000Z'
    })
    vi.stubEnv('VITE_API_BASE_URL', apiEnv)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('旧账号 scope 快照 → null', async () => {
    const fetchedAtMs = Date.now() - 60_000
    storage.set(
      'yiveno.data.account.subscription',
      makeCacheEnvelope({
        resourceKey: 'account.subscription',
        scopeKey: otherAccountId,
        apiEnv,
        fetchedAtMs,
        data: proSub
      })
    )
    await expect(getSubscriptionSnapshot()).resolves.toBeNull()
  })

  it('当前 scope 正常读出', async () => {
    const fetchedAtMs = Date.now() - 30_000
    storage.set(
      'yiveno.data.account.subscription',
      makeCacheEnvelope({
        resourceKey: 'account.subscription',
        scopeKey: accountId,
        apiEnv,
        fetchedAtMs,
        data: proSub
      })
    )
    const snap = await getSubscriptionSnapshot()
    expect(snap).toMatchObject({
      isPro: true,
      tier: 'pro',
      status: 'active',
      cancelAtPeriodEnd: false,
      planId: 'pro_monthly'
    })
    expect(snap?.fetchedAt).toBe(new Date(fetchedAtMs).toISOString())
  })

  it('损坏信封 → null', async () => {
    storage.set('yiveno.data.account.subscription', {
      schemaVersion: 1,
      resourceKey: 'account.subscription',
      scopeKey: accountId,
      apiEnv,
      fetchedAtMs: Date.now(),
      data: { broken: true }
    })
    await expect(getSubscriptionSnapshot()).resolves.toBeNull()
  })

  it('set 与 get 同形：写信封后可读回', async () => {
    const fetchedAt = new Date().toISOString()
    await setSubscriptionSnapshot({
      ...proSub,
      fetchedAt
    })
    const stored = storage.get('yiveno.data.account.subscription') as {
      scopeKey: string
      resourceKey: string
    }
    expect(stored.resourceKey).toBe('account.subscription')
    expect(stored.scopeKey).toBe(accountId)
    expect(storage.get('yiveno.subscriptionSnapshot')).toBeUndefined()
    const snap = await getSubscriptionSnapshot()
    expect(snap).toMatchObject({
      isPro: true,
      tier: 'pro',
      fetchedAt
    })
  })
})
