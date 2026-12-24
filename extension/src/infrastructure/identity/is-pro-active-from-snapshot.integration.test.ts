/**
 * isProActiveFromSnapshot 真实组合：不 mock resolveAccountContext 本体。
 * 超 7 天旧 Pro + 订阅字段失败 → false（不认 context envelope fetchedAt）。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const storage = vi.hoisted(() => new Map<string, unknown>())
const getWorkerApiAccessTokenMock = vi.hoisted(() => vi.fn())
const getAccountBindingMock = vi.hoisted(() => vi.fn())
const getDeviceSessionMock = vi.hoisted(() => vi.fn())
const fetchAccountContextMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/data-service/account-context-api-client', async () => {
  const actual = await vi.importActual<
    typeof import('@/infrastructure/data-service/account-context-api-client')
  >('@/infrastructure/data-service/account-context-api-client')
  return {
    ...actual,
    fetchAccountContext: (...args: unknown[]) => fetchAccountContextMock(...args)
  }
})

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: () => getWorkerApiAccessTokenMock()
}))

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

vi.mock('@/infrastructure/storage/chrome-storage-session', () => ({
  readChromeStorageSession: vi.fn(async () => null),
  writeChromeStorageSession: vi.fn(async () => undefined),
  removeChromeStorageSession: vi.fn(async () => undefined)
}))

vi.mock('@/application/auth/device-invalid-remap', () => ({
  enqueueDeviceInvalidRemap: vi.fn(async () => ({ aborted: false, flushOk: true, detail: 'ok' }))
}))

vi.mock('@/infrastructure/auth/auth-validation-timestamp', () => ({
  markAuthValidatedNow: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/sync/memory-cloud-sync-alarm', () => ({
  ensureMemoryCloudSyncAlarm: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: vi.fn(async () => ({ enabled: false })),
  patchSyncPrefs: vi.fn(async () => ({ enabled: false }))
}))

import { resetSessionEpochForTests } from '@/core/identity/session-epoch'
import { makeCacheEnvelope } from '@/core/data-service/cache-envelope'
import { SUBSCRIPTION_SNAPSHOT_MAX_AGE_MS } from '@/core/identity/subscription-snapshot'
import {
  resetAccountContextCoordinatorForTests,
  resetLegacyAccountSnapshotMigrationForTests
} from '@/infrastructure/data-service/account-context-service'
import { isProActiveFromSnapshot } from '@/infrastructure/identity/subscription-service'

const accountId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

describe('isProActiveFromSnapshot · 真实组合（不 mock resolveAccountContext）', () => {
  beforeEach(() => {
    storage.clear()
    resetSessionEpochForTests()
    resetAccountContextCoordinatorForTests()
    resetLegacyAccountSnapshotMigrationForTests()
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_' + 'a'.repeat(64))
    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-01-01T00:00:00.000Z'
    })
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_' + 'a'.repeat(64),
      deviceId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      userId: accountId,
      createdAt: '2026-01-01T00:00:00.000Z'
    })
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:8787')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('超 7 天旧 Pro + 订阅字段失败 → false', async () => {
    const staleFetchedAtMs = Date.now() - SUBSCRIPTION_SNAPSHOT_MAX_AGE_MS - 60_000
    storage.set(
      'yiveno.data.account.subscription',
      makeCacheEnvelope({
        resourceKey: 'account.subscription',
        scopeKey: accountId,
        apiEnv: 'http://localhost:8787',
        fetchedAtMs: staleFetchedAtMs,
        data: {
          isPro: true,
          tier: 'pro',
          status: 'active',
          currentPeriodEnd: new Date(Date.now() + 86400000).toISOString(),
          cancelAtPeriodEnd: false,
          planId: 'pro_monthly'
        }
      })
    )

    fetchAccountContextMock.mockResolvedValue({
      identity: { valid: true, userId: accountId },
      subscription: null,
      subscriptionError: 'subscription_status_failed',
      preferredName: '奇文',
      preferredNameError: null
    })

    await expect(isProActiveFromSnapshot()).resolves.toBe(false)
    expect(fetchAccountContextMock).toHaveBeenCalledTimes(1)
    // 字段失败不得刷新订阅 fetchedAt
    const after = storage.get('yiveno.data.account.subscription') as { fetchedAtMs: number }
    expect(after.fetchedAtMs).toBe(staleFetchedAtMs)
  })
})
