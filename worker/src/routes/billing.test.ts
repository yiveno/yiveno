import { afterEach, describe, expect, jest, test } from 'bun:test'

import { createApp } from '../app'
import type { Env } from '../types/env'
import * as verifyMod from '../services/auth/verify-supabase-access-token'
import * as subscriptionMod from '../handlers/subscription'

function env(overrides: Record<string, unknown> = {}): Env {
  return {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    WEBSITE_URL: 'https://example.com',
    BILLING_FOUNDING_ENABLED: 'false',
    DODO_PRODUCT_ID_PRO_MONTHLY: 'pdt_monthly',
    ...overrides
  } as unknown as Env
}

describe('POST /api/billing/checkout-session', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  test('未登录 → 401', async () => {
    const app = createApp()
    const response = await app.request(
      '/api/billing/checkout-session',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ plan: 'pro_monthly' })
      },
      env()
    )
    expect(response.status).toBe(401)
  })

  test('订阅查询失败 → 503 subscription_status_failed（不折 Free 开单）', async () => {
    jest.spyOn(verifyMod, 'verifySupabaseAccessToken').mockResolvedValue({
      ok: true,
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'u@example.com',
        supabaseAuthAnonymous: false
      }
    })
    jest
      .spyOn(subscriptionMod, 'getSubscriptionStatusOrThrow')
      .mockRejectedValue(new Error('subscription_status_failed'))

    const app = createApp()
    const response = await app.request(
      '/api/billing/checkout-session',
      {
        method: 'POST',
        headers: {
          authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.checkout.test',
          'content-type': 'application/json'
        },
        body: JSON.stringify({ plan: 'pro_monthly' })
      },
      env()
    )
    expect(response.status).toBe(503)
    const body = (await response.json()) as { error: string }
    expect(body.error).toBe('subscription_status_failed')
  })
})

describe('POST /api/billing/checkout/verify', () => {
  test('未登录 → 401', async () => {
    const app = createApp()
    const response = await app.request(
      '/api/billing/checkout/verify',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ subscriptionId: 'sub_Iuaq622bbmmfOGrVTqdXv' })
      },
      env()
    )
    expect(response.status).toBe(401)
  })
})
