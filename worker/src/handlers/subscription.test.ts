import { describe, expect, test, jest, afterEach } from 'bun:test'

import { toSubscriptionStatusPayload, handleGetSubscriptionStatus } from './subscription'
import type { Subscription } from '@yiveno/types'

const baseSub: Subscription = {
  user_id: '11111111-1111-4111-8111-111111111111',
  status: 'active',
  tier: 'pro',
  current_period_start: '2026-08-01T00:00:00.000Z',
  current_period_end: '2026-09-01T00:00:00.000Z',
  cancel_at_period_end: false,
  verification_status: 'verified',
  last_verified_at: new Date().toISOString(),
  provider_subscription_id: 'sub_01h1vjes1y163hjs1s211srxny'
}

const envStub = {
  DODO_PRODUCT_ID_PRO_MONTHLY: 'pdt_monthly',
  DODO_PRODUCT_ID_PRO_ANNUAL: 'pdt_annual',
  DODO_PRODUCT_ID_FOUNDING_MONTHLY: 'pdt_founding_m',
  DODO_PRODUCT_ID_FOUNDING_ANNUAL: 'pdt_founding_y'
} as never

describe('toSubscriptionStatusPayload', () => {
  test('无订阅 → free 且 planId null', () => {
    expect(toSubscriptionStatusPayload(envStub, null, false)).toEqual({
      isPro: false,
      tier: 'free',
      status: 'inactive',
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      planId: null
    })
  })

  test('active pro → isPro true 且带 planId', () => {
    const proSub: Subscription = {
      ...baseSub,
      provider_price_id: 'pdt_annual'
    }
    expect(toSubscriptionStatusPayload(envStub, proSub, true)).toMatchObject({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: baseSub.current_period_end,
      planId: 'pro_annual'
    })
  })

  test('非 Pro → planId null（即使有 provider_price_id）', () => {
    const expired: Subscription = {
      ...baseSub,
      status: 'expired',
      provider_price_id: 'pdt_monthly'
    }
    expect(toSubscriptionStatusPayload(envStub, expired, false)).toMatchObject({
      isPro: false,
      planId: null
    })
  })

  test('Pro 但 productId 未知 → planId null（不猜月付/年付）', () => {
    const unknownPrice: Subscription = {
      ...baseSub,
      provider_price_id: 'pdt_legacy_unknown'
    }
    expect(toSubscriptionStatusPayload(envStub, unknownPrice, true).planId).toBeNull()
  })
})

describe('handleGetSubscriptionStatus', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  test('默认强制对账后聚合门禁', async () => {
    const reconcile = await import('../services/billing/reconcile')
    const supabase = await import('../data-access/supabase')
    const requirePro = await import('../services/ai/require-pro-user')
    jest.spyOn(reconcile, 'reconcileUserSubscription').mockResolvedValue({
      isPro: true,
      apiFailed: false,
      subscription: baseSub,
      reason: 'alive'
    })
    jest.spyOn(supabase, 'getUserSubscription').mockResolvedValue(baseSub)
    jest.spyOn(requirePro, 'isActiveProUser').mockResolvedValue(true)

    const result = await handleGetSubscriptionStatus({} as never, baseSub.user_id)
    expect(result.isPro).toBe(true)
    expect(result.tier).toBe('pro')
  })
})
