import { afterEach, describe, expect, jest, test } from 'bun:test'

import type { Env } from '../../types/env'
import { verifyCheckoutSubscription } from './checkout-verify'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_USER = '22222222-2222-4222-8222-222222222222'
const SUB_ID = 'sub_Iuaq622bbmmfOGrVTqdXv'
const env = {} as Env

const activeSnapshot = {
  id: SUB_ID,
  status: 'active',
  customerId: 'cus_TV52uJWWXt2yIoBBxpjaa',
  productId: 'pdt_pro_monthly',
  paymentId: 'pay_01abc',
  customUserId: USER_ID,
  currentPeriodStart: '2026-08-01T00:00:00.000Z',
  currentPeriodEnd: '2026-09-01T00:00:00.000Z',
  cancelAtPeriodEnd: false,
  cancelledAt: null
}

describe('verifyCheckoutSubscription', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  test('metadata 不一致 → 拒绝且不写行', async () => {
    const dodo = await import('./dodo-client')
    const supabase = await import('../../data-access/supabase')
    jest.spyOn(dodo, 'fetchDodoSubscription').mockResolvedValue({
      ok: true,
      subscription: { ...activeSnapshot, customUserId: OTHER_USER }
    })
    const upsert = jest.spyOn(supabase, 'upsertSubscription').mockResolvedValue({
      user_id: USER_ID,
      status: 'active',
      tier: 'pro',
      current_period_start: activeSnapshot.currentPeriodStart,
      current_period_end: activeSnapshot.currentPeriodEnd,
      provider_subscription_id: SUB_ID
    })

    const result = await verifyCheckoutSubscription(env, USER_ID, SUB_ID)
    expect(result).toEqual({ ok: false, reason: 'metadata_mismatch' })
    expect(upsert).not.toHaveBeenCalled()
  })

  test('一致且 active → 投影成功（dodo_verify）', async () => {
    const dodo = await import('./dodo-client')
    const supabase = await import('../../data-access/supabase')
    jest.spyOn(dodo, 'fetchDodoSubscription').mockResolvedValue({
      ok: true,
      subscription: activeSnapshot
    })
    const upsert = jest.spyOn(supabase, 'upsertSubscription').mockResolvedValue({
      user_id: USER_ID,
      status: 'active',
      tier: 'pro',
      current_period_start: activeSnapshot.currentPeriodStart,
      current_period_end: activeSnapshot.currentPeriodEnd,
      provider_subscription_id: SUB_ID
    })

    const result = await verifyCheckoutSubscription(env, USER_ID, SUB_ID)
    expect(result).toEqual({ ok: true, reason: 'verified' })
    expect(upsert).toHaveBeenCalledTimes(1)
    const patch = upsert.mock.calls[0]?.[1]
    expect(patch?.user_id).toBe(USER_ID)
    expect(patch?.status).toBe('active')
    expect(patch?.source).toBe('dodo_verify')
    expect(patch?.provider_subscription_id).toBe(SUB_ID)
  })

  test('重复调用幂等：两次均成功且各写一次同一投影', async () => {
    const dodo = await import('./dodo-client')
    const supabase = await import('../../data-access/supabase')
    jest.spyOn(dodo, 'fetchDodoSubscription').mockResolvedValue({
      ok: true,
      subscription: activeSnapshot
    })
    const upsert = jest.spyOn(supabase, 'upsertSubscription').mockResolvedValue({
      user_id: USER_ID,
      status: 'active',
      tier: 'pro',
      current_period_start: activeSnapshot.currentPeriodStart,
      current_period_end: activeSnapshot.currentPeriodEnd,
      provider_subscription_id: SUB_ID
    })

    const first = await verifyCheckoutSubscription(env, USER_ID, SUB_ID)
    const second = await verifyCheckoutSubscription(env, USER_ID, SUB_ID)
    expect(first).toEqual({ ok: true, reason: 'verified' })
    expect(second).toEqual({ ok: true, reason: 'verified' })
    expect(upsert).toHaveBeenCalledTimes(2)
    expect(upsert.mock.calls[0]?.[1]?.provider_subscription_id).toBe(SUB_ID)
    expect(upsert.mock.calls[1]?.[1]?.provider_subscription_id).toBe(SUB_ID)
    expect(upsert.mock.calls[0]?.[1]?.user_id).toBe(upsert.mock.calls[1]?.[1]?.user_id)
  })

  test('非 active → 拒绝', async () => {
    const dodo = await import('./dodo-client')
    const supabase = await import('../../data-access/supabase')
    jest.spyOn(dodo, 'fetchDodoSubscription').mockResolvedValue({
      ok: true,
      subscription: { ...activeSnapshot, status: 'cancelled' }
    })
    const upsert = jest.spyOn(supabase, 'upsertSubscription').mockResolvedValue({
      user_id: USER_ID,
      status: 'active',
      tier: 'pro',
      current_period_start: activeSnapshot.currentPeriodStart,
      current_period_end: activeSnapshot.currentPeriodEnd,
      provider_subscription_id: SUB_ID
    })

    const result = await verifyCheckoutSubscription(env, USER_ID, SUB_ID)
    expect(result).toEqual({ ok: false, reason: 'not_active' })
    expect(upsert).not.toHaveBeenCalled()
  })
})
