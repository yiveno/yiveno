/**
 * P0-10：本地终态撤销后对账 / renewed 不得复活 Pro。
 */

import { afterEach, describe, expect, jest, test } from 'bun:test'

import type { Subscription } from '@yiveno/types'
import type { Env } from '../../types/env'
import { isLocallyRevokedTerminal } from './normalize'
import { reconcileUserSubscription } from './reconcile'
import { projectDodoWebhook } from './projection'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const SUB_ID = 'sub_Iuaq622bbmmfOGrVTqdXv'
const env = {} as Env

function revokedRow(providerStatus: string): Subscription {
  return {
    user_id: USER_ID,
    status: 'expired',
    tier: 'pro',
    current_period_start: '2026-08-01T00:00:00.000Z',
    current_period_end: '2026-08-20T00:00:00.000Z',
    provider_subscription_id: SUB_ID,
    provider_status: providerStatus,
    last_verified_at: '2026-08-20T00:00:00.000Z',
    verification_status: 'verified',
    source: 'dodo_webhook'
  }
}

const activeDodo = {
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

describe('isLocallyRevokedTerminal', () => {
  test('refunded / dispute.lost / dispute.accepted + expired → 终态', () => {
    expect(isLocallyRevokedTerminal({ status: 'expired', provider_status: 'refunded' })).toBe(true)
    expect(isLocallyRevokedTerminal({ status: 'expired', provider_status: 'dispute.lost' })).toBe(
      true
    )
    expect(
      isLocallyRevokedTerminal({ status: 'expired', provider_status: 'dispute.accepted' })
    ).toBe(true)
  })

  test('active 或非终态 provider_status → 否', () => {
    expect(isLocallyRevokedTerminal({ status: 'active', provider_status: 'refunded' })).toBe(false)
    expect(isLocallyRevokedTerminal({ status: 'expired', provider_status: 'cancelled' })).toBe(
      false
    )
  })
})

describe('P0-10 终态优先 · 三事件序列不复活', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  test('序列① dispute.lost 本地终态 → reconcile 见 Dodo active 不复活', async () => {
    const row = revokedRow('dispute.lost')
    const supabase = await import('../../data-access/supabase')
    const dodo = await import('./dodo-client')
    jest.spyOn(supabase, 'getLatestUserSubscriptionRow').mockResolvedValue(row)
    jest.spyOn(dodo, 'fetchDodoSubscription').mockResolvedValue({
      ok: true,
      subscription: activeDodo
    })
    const upsert = jest.spyOn(supabase, 'upsertSubscription')

    const outcome = await reconcileUserSubscription(env, USER_ID)
    expect(outcome.isPro).toBe(false)
    expect(outcome.reason).toBe('locally_revoked')
    expect(upsert).not.toHaveBeenCalled()
  })

  test('序列② dispute.accepted 本地终态 → reconcile 见 Dodo active 不复活', async () => {
    const row = revokedRow('dispute.accepted')
    const supabase = await import('../../data-access/supabase')
    const dodo = await import('./dodo-client')
    jest.spyOn(supabase, 'getLatestUserSubscriptionRow').mockResolvedValue(row)
    jest.spyOn(dodo, 'fetchDodoSubscription').mockResolvedValue({
      ok: true,
      subscription: activeDodo
    })
    const upsert = jest.spyOn(supabase, 'upsertSubscription')

    const outcome = await reconcileUserSubscription(env, USER_ID)
    expect(outcome.isPro).toBe(false)
    expect(outcome.reason).toBe('locally_revoked')
    expect(upsert).not.toHaveBeenCalled()
  })

  test('序列③ 退款终态后 subscription.renewed → 投影不复活', async () => {
    const row = revokedRow('refunded')
    const supabase = await import('../../data-access/supabase')
    jest.spyOn(supabase, 'insertBillingEvent').mockResolvedValue(true)
    jest.spyOn(supabase, 'updateBillingEventResult').mockResolvedValue(undefined)
    jest.spyOn(supabase, 'userExistsInProject').mockResolvedValue(true)
    jest.spyOn(supabase, 'getSubscriptionByProviderId').mockResolvedValue(row)
    const upsert = jest.spyOn(supabase, 'upsertSubscription')

    const result = await projectDodoWebhook(
      env,
      {
        eventId: 'evt_renew_after_refund',
        eventType: 'subscription.renewed',
        occurredAt: '2026-08-21T00:00:00.000Z',
        data: {
          subscription_id: SUB_ID,
          status: 'active',
          customer_id: 'cus_TV52uJWWXt2yIoBBxpjaa',
          metadata: { yiveno_user_id: USER_ID },
          previous_billing_date: '2026-08-01T00:00:00.000Z',
          next_billing_date: '2026-09-01T00:00:00.000Z'
        }
      },
      '{}'
    )
    expect(result.outcome).toBe('applied')
    expect(result.reason).toBe('locally_revoked')
    expect(upsert).not.toHaveBeenCalled()
  })
})
