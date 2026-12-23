/**
 * fetch 层请求计数：context 与 quota 两路；热快照零网络、过期合并 ≤1。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const storage = vi.hoisted(() => new Map<string, unknown>())
const getWorkerApiAccessTokenMock = vi.hoisted(() => vi.fn())
const getAccountBindingMock = vi.hoisted(() => vi.fn())
const getDeviceSessionMock = vi.hoisted(() => vi.fn())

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

vi.mock('@/infrastructure/identity/subscription-service', () => ({
  enforceSyncRequiresPro: vi.fn(async () => undefined),
  notifySubscriptionChanged: vi.fn()
}))

vi.mock('@/application/auth/device-invalid-remap', () => ({
  enqueueDeviceInvalidRemap: vi.fn(async () => ({ aborted: false, flushOk: true, detail: 'ok' }))
}))

vi.mock('@/infrastructure/auth/auth-validation-timestamp', () => ({
  markAuthValidatedNow: vi.fn(async () => undefined)
}))

import { resetSessionEpochForTests } from '@/core/identity/session-epoch'
import { makeCacheEnvelope } from '@/core/data-service/cache-envelope'
import {
  resetAccountContextCoordinatorForTests,
  resolveAccountContext
} from '@/infrastructure/data-service/account-context-service'
import {
  resetHostedQuotaCoordinatorForTests,
  resolveHostedQuota
} from '@/infrastructure/data-service/hosted-quota-service'

const accountId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const token = 'ydt_' + 'a'.repeat(64)

function countFetch(urlIncludes: string): number {
  const fetchMock = globalThis.fetch as ReturnType<typeof vi.fn>
  return fetchMock.mock.calls.filter(call => {
    const input = call[0]
    const url =
      typeof input === 'string' ? input : input instanceof Request ? input.url : String(input)
    return url.includes(urlIncludes)
  }).length
}

describe('fetch 层请求预算 · context + quota', () => {
  beforeEach(() => {
    storage.clear()
    resetSessionEpochForTests()
    resetAccountContextCoordinatorForTests()
    resetHostedQuotaCoordinatorForTests()
    getWorkerApiAccessTokenMock.mockResolvedValue(token)
    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-01-01T00:00:00.000Z'
    })
    getDeviceSessionMock.mockResolvedValue({
      deviceToken: token,
      deviceId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      userId: accountId,
      createdAt: '2026-01-01T00:00:00.000Z'
    })
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:8787')
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === 'string' ? input : input instanceof Request ? input.url : String(input)
        if (url.includes('/api/account/context')) {
          return new Response(
            JSON.stringify({
              success: true,
              data: {
                identity: { valid: true, userId: accountId },
                subscription: {
                  isPro: false,
                  tier: 'free',
                  status: 'inactive',
                  currentPeriodEnd: null,
                  cancelAtPeriodEnd: false,
                  planId: null
                },
                subscriptionError: null,
                preferredName: '',
                preferredNameError: null
              }
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        }
        if (url.includes('/api/ai/hosted/quota')) {
          return new Response(
            JSON.stringify({
              model: 'deepseek-chat',
              tier: 'free',
              used: 1,
              limit: 30,
              remaining: 29,
              dailyUsed: 1,
              dailyLimit: 20,
              dailyRemaining: 19,
              monthKey: '2026-12',
              resetsAt: '2027-01-01T00:00:00.000Z'
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        }
        return new Response('not_found', { status: 404 })
      })
    )
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('context：热快照零网络；过期合并至多 1', async () => {
    await resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })
    expect(countFetch('/api/account/context')).toBe(1)

    await Promise.all([resolveAccountContext(), resolveAccountContext(), resolveAccountContext()])
    expect(countFetch('/api/account/context')).toBe(1)

    const envelope = storage.get('yiveno.data.account.context') as { fetchedAtMs: number }
    envelope.fetchedAtMs = Date.now() - 6 * 60 * 1000
    storage.set('yiveno.data.account.context', envelope)

    await resolveAccountContext({ hasVisibleSubscriber: true })
    await vi.waitFor(() => expect(countFetch('/api/account/context')).toBe(2))
  })

  it('quota：热快照零网络；过期合并至多 1', async () => {
    await resolveHostedQuota({ force: true, forceReason: 'user_explicit_retry' })
    expect(countFetch('/api/ai/hosted/quota')).toBe(1)

    storage.set(
      'yiveno.data.ai.hosted_quota',
      makeCacheEnvelope({
        resourceKey: 'ai.hosted_quota',
        scopeKey: accountId,
        apiEnv: 'http://localhost:8787',
        fetchedAtMs: Date.now(),
        data: {
          model: 'deepseek-chat',
          tier: 'free',
          used: 1,
          limit: 30,
          remaining: 29,
          dailyUsed: 1,
          dailyLimit: 20,
          dailyRemaining: 19,
          monthKey: '2026-12',
          resetsAt: '2027-01-01T00:00:00.000Z'
        }
      })
    )
    resetHostedQuotaCoordinatorForTests()
    await Promise.all([resolveHostedQuota(), resolveHostedQuota()])
    expect(countFetch('/api/ai/hosted/quota')).toBe(1)
  })

  it('authRevalidate 与普通 resolve 过期并发：fetch 等于 1', async () => {
    await resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })
    expect(countFetch('/api/account/context')).toBe(1)

    // 超过 maxStale → 两路都必须联网；不得因 authRevalidate 拆成两次
    const envelope = storage.get('yiveno.data.account.context') as { fetchedAtMs: number }
    envelope.fetchedAtMs = Date.now() - 8 * 24 * 60 * 60 * 1000
    storage.set('yiveno.data.account.context', envelope)
    resetAccountContextCoordinatorForTests()

    let releaseFetch!: () => void
    const gate = new Promise<void>(resolve => {
      releaseFetch = resolve
    })
    const fetchMock = globalThis.fetch as ReturnType<typeof vi.fn>
    const originalImpl = fetchMock.getMockImplementation() as
      ((input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) | undefined
    if (!originalImpl) {
      throw new Error('fetch mock implementation missing')
    }
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === 'string' ? input : input instanceof Request ? input.url : String(input)
      if (url.includes('/api/account/context')) {
        await gate
      }
      return originalImpl(input, init)
    })

    const authPath = resolveAccountContext({
      authRevalidate: true,
      hasVisibleSubscriber: false
    })
    const normalPath = resolveAccountContext({ hasVisibleSubscriber: true })
    // 初始 1 + 共享在途 1；两路不得拆成两次
    await vi.waitFor(() => expect(countFetch('/api/account/context')).toBe(2))
    releaseFetch()
    await Promise.all([authPath, normalPath])
    expect(countFetch('/api/account/context')).toBe(2)
  })

  it('页面侧预算对齐：热读 0；删除不拉；隐藏切可见未过期 0、过期 1', async () => {
    // header 首帧热快照
    storage.set(
      'yiveno.data.account.context',
      makeCacheEnvelope({
        resourceKey: 'account.context',
        scopeKey: accountId,
        apiEnv: 'http://localhost:8787',
        fetchedAtMs: Date.now(),
        data: {
          identity: { valid: true, userId: accountId },
          subscription: {
            isPro: false,
            tier: 'free',
            status: 'inactive',
            currentPeriodEnd: null,
            cancelAtPeriodEnd: false,
            planId: null
          },
          subscriptionError: null,
          preferredName: '',
          preferredNameError: null
        }
      })
    )
    await resolveAccountContext({ hasVisibleSubscriber: true })
    expect(countFetch('/api/account/context')).toBe(0)

    // 删除信封后协调核再读 = miss → 会拉；页面侧删除路径禁止调协调核（见 use-resource 单测）
    // 此处断言：无显式 get 时删除本身零网络
    storage.delete('yiveno.data.account.context')
    expect(countFetch('/api/account/context')).toBe(0)

    // 隐藏切可见：未过期热窗
    storage.set(
      'yiveno.data.account.context',
      makeCacheEnvelope({
        resourceKey: 'account.context',
        scopeKey: accountId,
        apiEnv: 'http://localhost:8787',
        fetchedAtMs: Date.now(),
        data: {
          identity: { valid: true, userId: accountId },
          subscription: {
            isPro: false,
            tier: 'free',
            status: 'inactive',
            currentPeriodEnd: null,
            cancelAtPeriodEnd: false,
            planId: null
          },
          subscriptionError: null,
          preferredName: '',
          preferredNameError: null
        }
      })
    )
    resetAccountContextCoordinatorForTests()
    await resolveAccountContext({ hasVisibleSubscriber: false })
    await resolveAccountContext({ hasVisibleSubscriber: true })
    expect(countFetch('/api/account/context')).toBe(0)

    // 过期后可见刷新至多 1
    const envelope = storage.get('yiveno.data.account.context') as { fetchedAtMs: number }
    envelope.fetchedAtMs = Date.now() - 6 * 60 * 1000
    storage.set('yiveno.data.account.context', envelope)
    resetAccountContextCoordinatorForTests()
    await resolveAccountContext({ hasVisibleSubscriber: true })
    await vi.waitFor(() => expect(countFetch('/api/account/context')).toBe(1))
  })

  it('代际失效连跳：页面侧至多 1 次有界重试，不拆成 N 次 fetch', async () => {
    // 协调核侧：同代际 force 合并；本断言锁定「失败后重试」不得无界放大预算
    await resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })
    expect(countFetch('/api/account/context')).toBe(1)

    const { bumpSessionEpoch } = await import('@/core/identity/session-epoch')
    // 模拟换号代际：进行中请求会 invalidated；随后新代际至多再拉 1
    let calls = 0
    const fetchMock = globalThis.fetch as ReturnType<typeof vi.fn>
    const originalImpl = fetchMock.getMockImplementation() as
      ((input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) | undefined
    if (!originalImpl) {
      throw new Error('fetch mock implementation missing')
    }
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === 'string' ? input : input instanceof Request ? input.url : String(input)
      if (url.includes('/api/account/context')) {
        calls += 1
        if (calls === 1) {
          bumpSessionEpoch('test_generation_jump')
        }
      }
      return originalImpl(input, init)
    })

    resetAccountContextCoordinatorForTests()
    await expect(
      resolveAccountContext({ force: true, forceReason: 'user_explicit_retry' })
    ).rejects.toThrow(/session_generation_invalidated/)

    // 页面侧有界重试 1 次（对齐 useResource）；此处再 resolve 一次 = 新代际至多 +1
    resetAccountContextCoordinatorForTests()
    await resolveAccountContext({ force: true, forceReason: 'auth_401_recovery' })
    // 初始热写 1 + 失效尝试 1 + 有界重试 1 = 3；禁止再放大
    expect(countFetch('/api/account/context')).toBe(3)
  })
})
