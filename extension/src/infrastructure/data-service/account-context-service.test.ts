/**
 * account.context 协调核：请求合并、字段级部分失败、信封 miss、换号丢弃。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fetchAccountContextMock = vi.hoisted(() => vi.fn())
const getWorkerApiAccessTokenMock = vi.hoisted(() => vi.fn())
const getAccountBindingMock = vi.hoisted(() => vi.fn())
const getDeviceSessionMock = vi.hoisted(() => vi.fn())
const setDeviceSessionMock = vi.hoisted(() => vi.fn())
const storage = vi.hoisted(() => new Map<string, unknown>())
const sessionStorage = vi.hoisted(() => new Map<string, unknown>())
/** 第 N 次读 account.context 后挂起（测回落 await 期间 bump）。 */
const contextReadHang = vi.hoisted(() => ({
  count: 0,
  hangAfter: Number.POSITIVE_INFINITY as number,
  resolve: null as null | ((value: unknown) => void)
}))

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
  setDeviceSession: (...args: unknown[]) => setDeviceSessionMock(...args)
}))

vi.mock('@/infrastructure/storage/chrome-storage-local', () => ({
  readChromeStorageLocal: async (
    key: string,
    schema: { safeParse: (v: unknown) => { success: boolean; data?: unknown } }
  ) => {
    const raw = storage.get(key)
    if (raw === undefined) return null
    const parsed = schema.safeParse(raw)
    const value = parsed.success ? parsed.data : null
    if (key === 'yiveno.data.account.context') {
      contextReadHang.count += 1
      if (contextReadHang.count > contextReadHang.hangAfter) {
        return new Promise(resolve => {
          contextReadHang.resolve = resolve
        }).then(() => value)
      }
    }
    return value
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

vi.mock('@/infrastructure/identity/subscription-service', () => ({
  enforceSyncRequiresPro: vi.fn(async () => undefined),
  notifySubscriptionChanged: vi.fn()
}))

const enqueueDeviceInvalidRemapMock = vi.hoisted(() =>
  vi.fn(async () => ({ aborted: false, flushOk: true, detail: 'ok' }))
)

vi.mock('@/application/auth/device-invalid-remap', () => ({
  enqueueDeviceInvalidRemap: enqueueDeviceInvalidRemapMock
}))

vi.mock('@/infrastructure/auth/auth-validation-timestamp', () => ({
  markAuthValidatedNow: vi.fn(async () => undefined),
  shouldRevalidateAuthSession: vi.fn(async () => true)
}))

vi.mock('@/infrastructure/storage/chrome-storage-session', () => ({
  readChromeStorageSession: async (
    key: string,
    schema: { safeParse: (v: unknown) => { success: boolean; data?: unknown } }
  ) => {
    const raw = sessionStorage.get(key)
    if (raw === undefined) return null
    const parsed = schema.safeParse(raw)
    return parsed.success ? parsed.data : null
  },
  writeChromeStorageSession: async (key: string, value: unknown) => {
    sessionStorage.set(key, value)
  },
  removeChromeStorageSession: async (key: string | string[]) => {
    for (const k of Array.isArray(key) ? key : [key]) {
      sessionStorage.delete(k)
    }
  }
}))

import { bumpSessionEpoch, resetSessionEpochForTests } from '@/core/identity/session-epoch'
import { makeCacheEnvelope } from '@/core/data-service/cache-envelope'
import type { AccountContextData } from '@/core/data-service/account-context'
import { SUBSCRIPTION_SNAPSHOT_STORAGE_KEY } from '@/core/identity/subscription-snapshot'
import {
  ACCOUNT_CONTEXT_BACKOFF_STORAGE_KEY,
  migrateLegacyAccountSnapshotsOnce,
  resetAccountContextCoordinatorForTests,
  resetLegacyAccountSnapshotMigrationForTests,
  resolveAccountContext
} from '@/infrastructure/data-service/account-context-service'
import { AccountContextHttpError } from '@/infrastructure/data-service/account-context-api-client'
import { interpretPageSnapshotEnvelope } from '@/infrastructure/data-service/page-snapshot-reader'

const accountId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

function okContext(overrides?: Partial<AccountContextData>): AccountContextData {
  return {
    identity: { valid: true, userId: accountId },
    subscription: {
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      planId: 'pro_monthly'
    },
    subscriptionError: null,
    preferredName: '奇文',
    preferredNameError: null,
    ...overrides
  }
}

describe('account-context-service', () => {
  beforeEach(() => {
    storage.clear()
    sessionStorage.clear()
    contextReadHang.count = 0
    contextReadHang.hangAfter = Number.POSITIVE_INFINITY
    contextReadHang.resolve = null
    resetSessionEpochForTests()
    resetAccountContextCoordinatorForTests()
    fetchAccountContextMock.mockReset()
    getWorkerApiAccessTokenMock.mockReset()
    getAccountBindingMock.mockReset()
    getDeviceSessionMock.mockReset()
    setDeviceSessionMock.mockReset()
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

  it('热快照刷新零网络；过期刷新合并为 1 次 context', async () => {
    fetchAccountContextMock.mockResolvedValue(okContext())
    const first = await resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })
    expect(first.networked).toBe(true)
    expect(fetchAccountContextMock).toHaveBeenCalledTimes(1)

    const hotA = resolveAccountContext()
    const hotB = resolveAccountContext()
    const hotC = resolveAccountContext()
    const [a, b, c] = await Promise.all([hotA, hotB, hotC])
    expect(a.networked).toBe(false)
    expect(b.networked).toBe(false)
    expect(c.networked).toBe(false)
    expect(fetchAccountContextMock).toHaveBeenCalledTimes(1)

    // 拨到过期：改信封 fetchedAt
    const staleMs = Date.now() - 6 * 60 * 1000
    const envelope = storage.get('yiveno.data.account.context') as { fetchedAtMs: number }
    envelope.fetchedAtMs = staleMs
    storage.set('yiveno.data.account.context', envelope)

    const soft = await resolveAccountContext({ hasVisibleSubscriber: true })
    expect(soft.networked).toBe(false)
    expect(soft.backgroundRefreshScheduled).toBe(true)
    // SWR 后台 force：再至多 1 次 context
    await vi.waitFor(() => expect(fetchAccountContextMock).toHaveBeenCalledTimes(2))
  })

  it('force 并发合并为 1', async () => {
    let resolveFetch!: (v: AccountContextData) => void
    fetchAccountContextMock.mockImplementation(
      () =>
        new Promise<AccountContextData>(resolve => {
          resolveFetch = resolve
        })
    )
    const p1 = resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })
    const p2 = resolveAccountContext({ force: true, forceReason: 'post_checkout_return' })
    await vi.waitFor(() => expect(fetchAccountContextMock).toHaveBeenCalledTimes(1))
    resolveFetch(okContext())
    await Promise.all([p1, p2])
    expect(fetchAccountContextMock).toHaveBeenCalledTimes(1)
  })

  it('订阅字段失败保留本地 Pro 与身份', async () => {
    fetchAccountContextMock.mockResolvedValueOnce(okContext())
    await resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })

    fetchAccountContextMock.mockResolvedValueOnce(
      okContext({
        subscription: null,
        subscriptionError: 'subscription_status_failed',
        preferredName: '奇文'
      })
    )
    const resolved = await resolveAccountContext({
      force: true,
      forceReason: 'user_explicit_retry'
    })
    expect(resolved.data.identity.valid).toBe(true)
    expect(resolved.data.subscription?.isPro).toBe(true)
    expect(resolved.data.subscriptionError).toBe('subscription_status_failed')
    expect(resolved.data.preferredName).toBe('奇文')
  })

  it('称呼字段失败保留本地称呼', async () => {
    fetchAccountContextMock.mockResolvedValueOnce(okContext())
    await resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })

    fetchAccountContextMock.mockResolvedValueOnce(
      okContext({
        preferredName: null,
        preferredNameError: 'profile_read_failed'
      })
    )
    const resolved = await resolveAccountContext({
      force: true,
      forceReason: 'user_explicit_retry'
    })
    expect(resolved.data.preferredName).toBe('奇文')
    expect(resolved.data.preferredNameError).toBe('profile_read_failed')
    expect(resolved.data.identity.valid).toBe(true)
  })

  it('身份 401 整包抛错', async () => {
    fetchAccountContextMock.mockRejectedValueOnce(
      new AccountContextHttpError(401, 'device_token_invalid')
    )
    await expect(
      resolveAccountContext({ force: true, forceReason: 'auth_401_recovery' })
    ).rejects.toBeInstanceOf(AccountContextHttpError)
  })

  it('换号在途不写回旧账号 Pro 数据', async () => {
    // 先清迁移哨兵带来的信封，避免与本断言混淆
    storage.delete('yiveno.data.account.context')
    let resolveFetch!: (v: AccountContextData) => void
    fetchAccountContextMock.mockImplementation(
      () =>
        new Promise<AccountContextData>(resolve => {
          resolveFetch = resolve
        })
    )
    const pending = resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })
    await vi.waitFor(() => expect(fetchAccountContextMock).toHaveBeenCalled())
    bumpSessionEpoch('account_switch')
    getAccountBindingMock.mockResolvedValue({
      accountId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      boundAt: '2026-01-02T00:00:00.000Z'
    })
    resolveFetch(okContext())
    await expect(pending).rejects.toThrow(/session_generation_invalidated/)
    const stored = storage.get('yiveno.data.account.context') as
      { data?: { subscription?: { isPro?: boolean }; preferredName?: string } } | undefined
    // 不得落盘本次远程 Pro / 称呼
    expect(stored?.data?.subscription?.isPro).not.toBe(true)
    expect(stored?.data?.preferredName).not.toBe('奇文')
  })

  it('信封 scope/apiEnv/schema 不匹配均为 miss', () => {
    const envelope = makeCacheEnvelope({
      resourceKey: 'account.context',
      scopeKey: accountId,
      apiEnv: 'http://localhost:8787',
      fetchedAtMs: Date.now(),
      data: okContext()
    })
    expect(
      interpretPageSnapshotEnvelope({
        resourceKey: 'account.context',
        scopeKey: 'other',
        raw: envelope,
        apiEnv: 'http://localhost:8787'
      }).status
    ).toBe('unknown')
    expect(
      interpretPageSnapshotEnvelope({
        resourceKey: 'account.context',
        scopeKey: accountId,
        raw: envelope,
        apiEnv: 'https://api.other'
      }).status
    ).toBe('unknown')
    expect(
      interpretPageSnapshotEnvelope({
        resourceKey: 'account.context',
        scopeKey: accountId,
        raw: { ...envelope, schemaVersion: 99 },
        apiEnv: 'http://localhost:8787'
      }).status
    ).toBe('unknown')
  })

  it('force 缺 reason 抛错', async () => {
    await expect(resolveAccountContext({ force: true })).rejects.toThrow(
      /invalid_force_fresh_reason/
    )
  })

  it('本地已有合法新鲜信封时 force 缺 reason / 非法 reason 仍 reject 不回落', async () => {
    fetchAccountContextMock.mockResolvedValue(okContext())
    await resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })
    const before = storage.get('yiveno.data.account.context') as {
      data: AccountContextData
      fetchedAtMs: number
    }
    expect(before.data.preferredName).toBe('奇文')
    fetchAccountContextMock.mockClear()

    await expect(resolveAccountContext({ force: true })).rejects.toThrow(
      /invalid_force_fresh_reason/
    )
    await expect(
      resolveAccountContext({
        force: true,
        forceReason: 'not_a_real_force_reason' as never
      })
    ).rejects.toThrow(/invalid_force_fresh_reason/)
    expect(fetchAccountContextMock).not.toHaveBeenCalled()
    // 不得把本地信封冒充 force 成功返回
    const after = storage.get('yiveno.data.account.context') as { fetchedAtMs: number }
    expect(after.fetchedAtMs).toBe(before.fetchedAtMs)
  })

  it('换号 A→B 且 B 已有本地信封时，A 在途必须 reject 不得返回 B 信封', async () => {
    const accountB = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    storage.set(
      'yiveno.data.account.context',
      makeCacheEnvelope({
        resourceKey: 'account.context',
        scopeKey: accountB,
        apiEnv: 'http://localhost:8787',
        fetchedAtMs: Date.now(),
        data: okContext({
          identity: { valid: true, userId: accountB },
          preferredName: '账号B'
        })
      })
    )
    let resolveFetch!: (v: AccountContextData) => void
    fetchAccountContextMock.mockImplementation(
      () =>
        new Promise<AccountContextData>(resolve => {
          resolveFetch = resolve
        })
    )
    const pendingA = resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })
    await vi.waitFor(() => expect(fetchAccountContextMock).toHaveBeenCalled())
    bumpSessionEpoch('account_switch')
    getAccountBindingMock.mockResolvedValue({
      accountId: accountB,
      boundAt: '2026-01-02T00:00:00.000Z'
    })
    resolveFetch(okContext({ preferredName: '账号A远端' }))
    await expect(pendingA).rejects.toThrow(/session_generation_invalidated/)
  })

  it('403 anonymous_not_allowed 不回落旧信封', async () => {
    fetchAccountContextMock.mockResolvedValueOnce(okContext())
    await resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })
    expect(
      (storage.get('yiveno.data.account.context') as { data: AccountContextData }).data
        .preferredName
    ).toBe('奇文')

    fetchAccountContextMock.mockRejectedValueOnce(
      new AccountContextHttpError(403, 'anonymous_not_allowed')
    )
    await expect(
      resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })
    ).rejects.toMatchObject({ status: 403, code: 'anonymous_not_allowed' })
  })

  it('P0-16：6 分钟 stale_ok 信封 + force 重校验遇 401 → 发网并 remap', async () => {
    const { setDeviceInvalidRemapPort } =
      await import('@/infrastructure/auth/device-invalid-remap-port')
    setDeviceInvalidRemapPort(enqueueDeviceInvalidRemapMock)
    fetchAccountContextMock.mockResolvedValue(okContext())
    await resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })
    const envelope = storage.get('yiveno.data.account.context') as { fetchedAtMs: number }
    // freshTtl=5min → 6min 为 stale_ok；无 force 会短路
    envelope.fetchedAtMs = Date.now() - 6 * 60 * 1000
    storage.set('yiveno.data.account.context', envelope)
    resetAccountContextCoordinatorForTests()
    fetchAccountContextMock.mockClear()
    enqueueDeviceInvalidRemapMock.mockClear()
    fetchAccountContextMock.mockRejectedValueOnce(
      new AccountContextHttpError(401, 'device_token_unauthorized')
    )

    const soft = await resolveAccountContext({ hasVisibleSubscriber: false })
    expect(soft.networked).toBe(false)
    expect(fetchAccountContextMock).not.toHaveBeenCalled()

    await expect(
      resolveAccountContext({
        force: true,
        forceReason: 'sensitive_gate_check',
        authRevalidate: true,
        hasVisibleSubscriber: false
      })
    ).rejects.toMatchObject({ status: 401, code: 'device_token_unauthorized' })
    expect(fetchAccountContextMock).toHaveBeenCalledTimes(1)
    expect(enqueueDeviceInvalidRemapMock).toHaveBeenCalled()
    setDeviceInvalidRemapPort(null)
  })

  it('退避窗内 stale_ok 信封可沿用；authRevalidate 无 force 仍短路、force 发网', async () => {
    fetchAccountContextMock.mockResolvedValue(okContext())
    await resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })
    const envelope = storage.get('yiveno.data.account.context') as { fetchedAtMs: number }
    // freshTtl=5min / maxStale=7d → 1h 为 stale_ok（非 expired）
    envelope.fetchedAtMs = Date.now() - 60 * 60 * 1000
    storage.set('yiveno.data.account.context', envelope)
    sessionStorage.set(ACCOUNT_CONTEXT_BACKOFF_STORAGE_KEY, {
      consecutiveFailures: 1,
      nextRetryAtMs: Date.now() + 60_000,
      reason: 'network'
    })
    resetAccountContextCoordinatorForTests()
    fetchAccountContextMock.mockClear()

    const soft = await resolveAccountContext({ hasVisibleSubscriber: false })
    expect(soft.networked).toBe(false)
    expect(fetchAccountContextMock).not.toHaveBeenCalled()

    // 重校验须 force 发网（不得 stale_ok 短路）；force 越过 session 退避 → 真发网
    // 此处验证：退避窗 + 无 force 的 authRevalidate 仍可能短路；带 force 才撞网
    const softAuth = await resolveAccountContext({
      authRevalidate: true,
      hasVisibleSubscriber: false
    })
    expect(softAuth.networked).toBe(false)
    expect(fetchAccountContextMock).not.toHaveBeenCalled()

    // force 越过退避 → 会发网（本测不 mock 失败；只证不再被 backoff 503 拦）
    fetchAccountContextMock.mockResolvedValue(okContext())
    const forced = await resolveAccountContext({
      force: true,
      forceReason: 'sensitive_gate_check',
      authRevalidate: true,
      hasVisibleSubscriber: false
    })
    expect(forced.networked).toBe(true)
    expect(fetchAccountContextMock).toHaveBeenCalledTimes(1)
  })

  it('P1-08：退避窗不放行 expired 信封', async () => {
    fetchAccountContextMock.mockResolvedValue(okContext())
    await resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })
    const envelope = storage.get('yiveno.data.account.context') as { fetchedAtMs: number }
    envelope.fetchedAtMs = Date.now() - 8 * 24 * 60 * 60 * 1000
    storage.set('yiveno.data.account.context', envelope)
    sessionStorage.set(ACCOUNT_CONTEXT_BACKOFF_STORAGE_KEY, {
      consecutiveFailures: 1,
      nextRetryAtMs: Date.now() + 60_000,
      reason: 'network'
    })
    resetAccountContextCoordinatorForTests()
    fetchAccountContextMock.mockClear()

    await expect(resolveAccountContext({ hasVisibleSubscriber: false })).rejects.toMatchObject({
      status: 503,
      code: 'account_context_backoff'
    })
    expect(fetchAccountContextMock).not.toHaveBeenCalled()
  })

  it('软失败回落 await 期间 bump → 抛原错且不返回信封', async () => {
    fetchAccountContextMock.mockResolvedValue(okContext())
    await resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })
    const envelope = storage.get('yiveno.data.account.context') as { fetchedAtMs: number }
    envelope.fetchedAtMs = Date.now() - 8 * 24 * 60 * 60 * 1000
    storage.set('yiveno.data.account.context', envelope)
    resetAccountContextCoordinatorForTests()
    fetchAccountContextMock.mockRejectedValue(new Error('network_down'))
    // coordinator readLocal + fetchAndPersist readLocal 后，catch 回落再读时挂起
    contextReadHang.count = 0
    contextReadHang.hangAfter = 2

    const pending = resolveAccountContext({ hasVisibleSubscriber: false })
    await vi.waitFor(() => expect(contextReadHang.resolve).not.toBeNull())
    bumpSessionEpoch('account_switch')
    contextReadHang.resolve?.(null)
    await expect(pending).rejects.toThrow(/network_down/)
  })

  it('503 退避窗回落 await 期间 bump → 抛原错且不返回信封', async () => {
    fetchAccountContextMock.mockResolvedValue(okContext())
    await resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })
    const envelope = storage.get('yiveno.data.account.context') as { fetchedAtMs: number }
    envelope.fetchedAtMs = Date.now() - 8 * 24 * 60 * 60 * 1000
    storage.set('yiveno.data.account.context', envelope)
    sessionStorage.set(ACCOUNT_CONTEXT_BACKOFF_STORAGE_KEY, {
      consecutiveFailures: 1,
      nextRetryAtMs: Date.now() + 60_000,
      reason: 'network'
    })
    resetAccountContextCoordinatorForTests()
    fetchAccountContextMock.mockClear()
    // expired：退避分支不放行 → 再进 tryFallback；挂起第三次读（coord + 退避读 + fallback）
    contextReadHang.count = 0
    contextReadHang.hangAfter = 2

    const pending = resolveAccountContext({ hasVisibleSubscriber: false })
    await vi.waitFor(() => expect(contextReadHang.resolve).not.toBeNull())
    bumpSessionEpoch('account_switch')
    contextReadHang.resolve?.(null)
    await expect(pending).rejects.toMatchObject({
      status: 503,
      code: 'account_context_backoff'
    })
  })

  it('无 legacySub 迁移不产生 fresh 信封', async () => {
    resetLegacyAccountSnapshotMigrationForTests()
    storage.clear()
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_' + 'a'.repeat(64),
      deviceId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      userId: accountId,
      createdAt: '2026-01-01T00:00:00.000Z'
      // 无 preferredName 属性
    })
    await migrateLegacyAccountSnapshotsOnce()
    expect(storage.get('yiveno.data.account.context')).toBeUndefined()
    expect(storage.get('yiveno.data.account.subscription')).toBeUndefined()

    fetchAccountContextMock.mockResolvedValue(okContext())
    const resolved = await resolveAccountContext()
    expect(resolved.networked).toBe(true)
    expect(fetchAccountContextMock).toHaveBeenCalledTimes(1)
  })

  it('5 分钟内 legacySub 只迁订阅：resolve 须走网络而非 fresh', async () => {
    resetLegacyAccountSnapshotMigrationForTests()
    storage.clear()
    const recentMs = Date.now() - 60_000
    storage.set(SUBSCRIPTION_SNAPSHOT_STORAGE_KEY, {
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      fetchedAt: new Date(recentMs).toISOString(),
      planId: 'pro_monthly'
    })
    await migrateLegacyAccountSnapshotsOnce()
    expect(storage.get('yiveno.data.account.context')).toBeUndefined()
    const subEnv = storage.get('yiveno.data.account.subscription') as {
      fetchedAtMs: number
      data: { isPro: boolean }
    }
    expect(subEnv.data.isPro).toBe(true)
    expect(subEnv.fetchedAtMs).toBe(recentMs)

    fetchAccountContextMock.mockResolvedValue(okContext())
    const resolved = await resolveAccountContext()
    expect(resolved.networked).toBe(true)
    expect(fetchAccountContextMock).toHaveBeenCalledTimes(1)
  })

  it('单侧缺失不迁入当前 scopeKey', async () => {
    resetLegacyAccountSnapshotMigrationForTests()
    storage.clear()
    storage.set(SUBSCRIPTION_SNAPSHOT_STORAGE_KEY, {
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      fetchedAt: new Date().toISOString(),
      planId: 'pro_monthly'
    })
    getAccountBindingMock.mockResolvedValue(null)
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_' + 'a'.repeat(64),
      deviceId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      userId: accountId,
      createdAt: '2026-01-01T00:00:00.000Z'
    })
    await migrateLegacyAccountSnapshotsOnce()
    expect(storage.get('yiveno.data.account.subscription')).toBeUndefined()
    expect(storage.get('yiveno.data.account.context')).toBeUndefined()
  })

  it('假空串称呼不占位：无 preferredName 属性不写称呼信封', async () => {
    resetLegacyAccountSnapshotMigrationForTests()
    storage.clear()
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: 'ydt_' + 'a'.repeat(64),
      deviceId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      userId: accountId,
      createdAt: '2026-01-01T00:00:00.000Z'
    })
    await migrateLegacyAccountSnapshotsOnce()
    expect(storage.get('yiveno.data.account.preferred_name')).toBeUndefined()
    expect(setDeviceSessionMock).not.toHaveBeenCalled()
  })

  it('字段失败保留旧 Pro 且订阅 fetchedAt 不变', async () => {
    const oldFetchedAt = Date.now() - 60_000
    fetchAccountContextMock.mockResolvedValueOnce(okContext())
    await resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })
    const subEnv = storage.get('yiveno.data.account.subscription') as { fetchedAtMs: number }
    // 拨到已知 fetchedAt（裸 key 已废弃；只认订阅信封）
    subEnv.fetchedAtMs = oldFetchedAt
    storage.set('yiveno.data.account.subscription', subEnv)

    fetchAccountContextMock.mockResolvedValueOnce(
      okContext({
        subscription: null,
        subscriptionError: 'subscription_status_failed'
      })
    )
    await resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })
    const afterSub = storage.get('yiveno.data.account.subscription') as { fetchedAtMs: number }
    expect(afterSub.fetchedAtMs).toBe(oldFetchedAt)
    expect(storage.get(SUBSCRIPTION_SNAPSHOT_STORAGE_KEY)).toBeUndefined()
  })

  it('403 后旧 Pro 不复活', async () => {
    fetchAccountContextMock.mockResolvedValueOnce(okContext())
    await resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })
    expect(
      (storage.get('yiveno.data.account.context') as { data: AccountContextData }).data.subscription
        ?.isPro
    ).toBe(true)

    fetchAccountContextMock.mockRejectedValueOnce(
      new AccountContextHttpError(403, 'subscription_forbidden')
    )
    const resolved = await resolveAccountContext({
      force: true,
      forceReason: 'user_explicit_retry'
    })
    expect(resolved.data.subscription).toBeNull()
    expect(resolved.data.subscriptionError).toBe('subscription_forbidden')
    expect(storage.get(SUBSCRIPTION_SNAPSHOT_STORAGE_KEY)).toBeUndefined()
    expect(storage.get('yiveno.data.account.subscription')).toBeUndefined()
  })

  it('异 scope 信封不合并返还', async () => {
    storage.set(
      'yiveno.data.account.context',
      makeCacheEnvelope({
        resourceKey: 'account.context',
        scopeKey: 'other-account',
        apiEnv: 'http://localhost:8787',
        fetchedAtMs: Date.now(),
        data: okContext()
      })
    )
    fetchAccountContextMock.mockResolvedValue(okContext({ preferredName: '新' }))
    const resolved = await resolveAccountContext({
      force: true,
      forceReason: 'user_explicit_retry'
    })
    expect(resolved.data.preferredName).toBe('新')
    expect(fetchAccountContextMock).toHaveBeenCalled()
  })
})
