/**
 * GET_SUBSCRIPTION_STATUS：订阅字段失败时 fetchedAt 须等于持久化快照真实值。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getAccountBindingMock = vi.hoisted(() => vi.fn())
const resolveAccountContextMock = vi.hoisted(() => vi.fn())
const getSubscriptionSnapshotMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: (...args: unknown[]) => getAccountBindingMock(...args),
  getOrCreateLocalProfile: vi.fn()
}))

vi.mock('@/infrastructure/data-service/account-context-service', () => ({
  resolveAccountContext: (...args: unknown[]) => resolveAccountContextMock(...args)
}))

vi.mock('@/infrastructure/identity/subscription-service', () => ({
  getSubscriptionSnapshot: (...args: unknown[]) => getSubscriptionSnapshotMock(...args)
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => Date.now(),
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

import { handleGetSubscriptionStatus } from '@/background/handlers/account-vault-handlers'

const accountId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const persistedFetchedAt = '2026-01-01T00:00:00.000Z'

describe('handleGetSubscriptionStatus · 订阅字段失败 fetchedAt', () => {
  beforeEach(() => {
    getAccountBindingMock.mockReset()
    resolveAccountContextMock.mockReset()
    getSubscriptionSnapshotMock.mockReset()
    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-01-01T00:00:00.000Z'
    })
    vi.stubEnv('VITE_WEBSITE_BASE_URL', 'https://yiveno.com')
  })

  it('subscriptionError 非空时返回持久化快照真实 fetchedAt，不用信封时间', async () => {
    const envelopeFetchedAtMs = Date.now()
    resolveAccountContextMock.mockResolvedValue({
      data: {
        identity: { valid: true, userId: accountId },
        // 字段失败会合并 previous.subscription；此处模拟合并后仍有旧订阅
        subscription: {
          isPro: true,
          tier: 'pro',
          status: 'active',
          currentPeriodEnd: null,
          cancelAtPeriodEnd: false,
          planId: 'pro_monthly'
        },
        subscriptionError: 'subscription_status_failed',
        preferredName: '奇文',
        preferredNameError: null
      },
      networked: true,
      envelope: { fetchedAtMs: envelopeFetchedAtMs },
      backgroundRefreshScheduled: false
    })
    getSubscriptionSnapshotMock.mockResolvedValue({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      fetchedAt: persistedFetchedAt,
      planId: 'pro_monthly'
    })

    const result = await handleGetSubscriptionStatus()
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.snapshot.fetchedAt).toBe(persistedFetchedAt)
    expect(result.snapshot.fetchedAt).not.toBe(new Date(envelopeFetchedAtMs).toISOString())
    expect(getSubscriptionSnapshotMock).toHaveBeenCalled()
  })

  it('subscriptionError 非空且无持久化快照 → 错误路径', async () => {
    resolveAccountContextMock.mockResolvedValue({
      data: {
        identity: { valid: true, userId: accountId },
        subscription: null,
        subscriptionError: 'subscription_forbidden',
        preferredName: null,
        preferredNameError: null
      },
      networked: true,
      envelope: { fetchedAtMs: Date.now() },
      backgroundRefreshScheduled: false
    })
    getSubscriptionSnapshotMock.mockResolvedValue(null)

    await expect(handleGetSubscriptionStatus()).resolves.toEqual({
      ok: false,
      errorCode: 'SUBSCRIPTION_STATUS_FAILED',
      error: 'subscription_forbidden'
    })
  })
})
