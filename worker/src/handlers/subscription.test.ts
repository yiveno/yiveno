import { describe, expect, test, jest, afterEach } from 'bun:test'

import {
  toSubscriptionStatusPayload,
  handleGetSubscriptionStatus,
  parseSubscriptionReconcileQuery
} from './subscription'
import { isProFromSubscriptionProjection } from '../services/ai/require-pro-user'
import type { Subscription } from '@yiveno/types'

const baseSub: Subscription = {
  user_id: '11111111-1111-4111-8111-111111111111',
  status: 'active',
  tier: 'pro',
  current_period_start: '2026-08-01T00:00:00.000Z',
  // 须晚于测试墙钟，否则投影判定判非 Pro
  current_period_end: '2027-09-01T00:00:00.000Z',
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

describe('parseSubscriptionReconcileQuery', () => {
  test('仅 reconcile=1 为真', () => {
    expect(parseSubscriptionReconcileQuery('1')).toBe(true)
    expect(parseSubscriptionReconcileQuery(undefined)).toBe(false)
    expect(parseSubscriptionReconcileQuery(null)).toBe(false)
    expect(parseSubscriptionReconcileQuery('')).toBe(false)
    expect(parseSubscriptionReconcileQuery('0')).toBe(false)
    expect(parseSubscriptionReconcileQuery('false')).toBe(false)
    expect(parseSubscriptionReconcileQuery('true')).toBe(false)
    expect(parseSubscriptionReconcileQuery('yes')).toBe(false)
  })
})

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

  test('默认只读投影：不对账、不走敏感门禁对账', async () => {
    const reconcile = await import('../services/billing/reconcile')
    const supabase = await import('../data-access/supabase')
    const requirePro = await import('../services/ai/require-pro-user')
    const reconcileSpy = jest.spyOn(reconcile, 'reconcileUserSubscription').mockResolvedValue({
      isPro: true,
      apiFailed: false,
      subscription: baseSub,
      reason: 'alive'
    })
    const isActiveSpy = jest.spyOn(requirePro, 'isActiveProUser').mockResolvedValue(true)
    jest.spyOn(supabase, 'getUserSubscription').mockResolvedValue({
      ...baseSub,
      provider_price_id: 'pdt_monthly'
    })

    const result = await handleGetSubscriptionStatus(envStub, baseSub.user_id)
    expect(result.isPro).toBe(true)
    expect(result.tier).toBe('pro')
    expect(result.planId).toBe('pro_monthly')
    expect(reconcileSpy).not.toHaveBeenCalled()
    expect(isActiveSpy).not.toHaveBeenCalled()
  })

  test('reconcile:true 才对账后再聚合门禁', async () => {
    const reconcile = await import('../services/billing/reconcile')
    const supabase = await import('../data-access/supabase')
    const requirePro = await import('../services/ai/require-pro-user')
    const reconcileSpy = jest.spyOn(reconcile, 'reconcileUserSubscription').mockResolvedValue({
      isPro: true,
      apiFailed: false,
      subscription: baseSub,
      reason: 'alive'
    })
    jest.spyOn(supabase, 'getUserSubscription').mockResolvedValue(baseSub)
    jest.spyOn(requirePro, 'isActiveProUser').mockResolvedValue(true)

    const result = await handleGetSubscriptionStatus(envStub, baseSub.user_id, {
      reconcile: true
    })
    expect(result.isPro).toBe(true)
    expect(result.tier).toBe('pro')
    expect(reconcileSpy).toHaveBeenCalledTimes(1)
  })

  test('投影 mismatch → 被动读 isPro false 且不对账', async () => {
    const reconcile = await import('../services/billing/reconcile')
    const supabase = await import('../data-access/supabase')
    const reconcileSpy = jest.spyOn(reconcile, 'reconcileUserSubscription')
    jest.spyOn(supabase, 'getUserSubscription').mockResolvedValue({
      ...baseSub,
      verification_status: 'mismatch'
    })

    const result = await handleGetSubscriptionStatus(envStub, baseSub.user_id)
    expect(result.isPro).toBe(false)
    expect(reconcileSpy).not.toHaveBeenCalled()
  })
})

describe('isProFromSubscriptionProjection · current_period_end', () => {
  const nowMs = Date.parse('2026-12-15T12:00:00.000Z')

  test('未到期 active Pro → true', () => {
    expect(isProFromSubscriptionProjection(baseSub, nowMs)).toBe(true)
  })

  test('已到期 → false', () => {
    expect(
      isProFromSubscriptionProjection(
        { ...baseSub, current_period_end: '2026-12-01T00:00:00.000Z' },
        nowMs
      )
    ).toBe(false)
  })

  test('为空 → false', () => {
    expect(
      isProFromSubscriptionProjection(
        { ...baseSub, current_period_end: null as unknown as string },
        nowMs
      )
    ).toBe(false)
    expect(isProFromSubscriptionProjection({ ...baseSub, current_period_end: '' }, nowMs)).toBe(
      false
    )
  })

  test('非法时间 → false', () => {
    expect(
      isProFromSubscriptionProjection({ ...baseSub, current_period_end: 'not-a-date' }, nowMs)
    ).toBe(false)
  })
})
