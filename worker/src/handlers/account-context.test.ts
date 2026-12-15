/**
 * account.context：被动读零 Dodo；字段级部分失败；reconcile 才对账。
 */
import { afterEach, describe, expect, jest, test } from 'bun:test'

import { buildAccountContextPayload } from './account-context'

const envStub = {} as never
const userId = '11111111-1111-4111-8111-111111111111'

describe('buildAccountContextPayload', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  test('被动读调用 getSubscriptionStatusOrThrow(reconcile:false)；组装订阅与称呼', async () => {
    const preferred = await import('../data-access/preferred-name')
    const subscription = await import('./subscription')
    jest.spyOn(preferred, 'getPreferredNameForUser').mockResolvedValue({
      ok: true,
      preferredName: 'Ada'
    })
    const subSpy = jest.spyOn(subscription, 'getSubscriptionStatusOrThrow').mockResolvedValue({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      planId: 'pro_monthly'
    })

    const payload = await buildAccountContextPayload(envStub, userId)
    expect(subSpy).toHaveBeenCalledWith(envStub, userId, { reconcile: false })
    expect(payload.identity).toEqual({ valid: true, userId })
    expect(payload.subscription?.isPro).toBe(true)
    expect(payload.preferredName).toBe('Ada')
    expect(payload.subscriptionError).toBeNull()
    expect(payload.preferredNameError).toBeNull()
  })

  test('reconcile:true 才透传对账', async () => {
    const preferred = await import('../data-access/preferred-name')
    const subscription = await import('./subscription')
    jest.spyOn(preferred, 'getPreferredNameForUser').mockResolvedValue({
      ok: true,
      preferredName: ''
    })
    const subSpy = jest.spyOn(subscription, 'getSubscriptionStatusOrThrow').mockResolvedValue({
      isPro: false,
      tier: 'free',
      status: 'inactive',
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      planId: null
    })

    await buildAccountContextPayload(envStub, userId, { reconcile: true })
    expect(subSpy).toHaveBeenCalledWith(envStub, userId, { reconcile: true })
  })

  test('订阅字段失败：其余字段仍返回', async () => {
    const preferred = await import('../data-access/preferred-name')
    const subscription = await import('./subscription')
    jest.spyOn(preferred, 'getPreferredNameForUser').mockResolvedValue({
      ok: true,
      preferredName: 'Ada'
    })
    jest
      .spyOn(subscription, 'getSubscriptionStatusOrThrow')
      .mockRejectedValue(new Error('subscription_status_failed'))

    const payload = await buildAccountContextPayload(envStub, userId)
    expect(payload.subscription).toBeNull()
    expect(payload.subscriptionError).toBe('subscription_status_failed')
    expect(payload.preferredName).toBe('Ada')
    expect(payload.identity.valid).toBe(true)
  })

  test('称呼字段失败：订阅仍返回', async () => {
    const preferred = await import('../data-access/preferred-name')
    const subscription = await import('./subscription')
    jest.spyOn(preferred, 'getPreferredNameForUser').mockResolvedValue({
      ok: false,
      error: 'profile_read_failed'
    })
    jest.spyOn(subscription, 'getSubscriptionStatusOrThrow').mockResolvedValue({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      planId: null
    })

    const payload = await buildAccountContextPayload(envStub, userId)
    expect(payload.subscription?.isPro).toBe(true)
    expect(payload.preferredName).toBeNull()
    expect(payload.preferredNameError).toBe('profile_read_failed')
  })
})
