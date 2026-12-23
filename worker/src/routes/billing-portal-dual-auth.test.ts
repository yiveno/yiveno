/**
 * portal-session：正式 Pro device / supabase 双栈放行；匿名/非 Pro/试用诚实拒绝。
 */

import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { createApp } from '../app'
import { clearDeviceAuthCache, setDeviceAuthCacheForTests } from '../middleware/device-auth'
import * as subscriptionMod from '../handlers/subscription'
import * as dodoClient from '../services/billing/dodo-client'
import * as supabaseData from '../data-access/supabase'
import * as verifyMod from '../services/auth/verify-supabase-access-token'
import { issueDeviceToken } from '../services/auth/device-token-kv'
import type { Env } from '../types/env'

function createKvMock() {
  const store = new Map<string, string>()
  return {
    async get(key: string): Promise<string | null> {
      return store.get(key) ?? null
    },
    async put(key: string, value: string): Promise<void> {
      store.set(key, value)
    },
    async delete(key: string): Promise<void> {
      store.delete(key)
    },
    async list() {
      return { keys: [...store.keys()].map(name => ({ name })) }
    }
  }
}

function createEnv(): Env {
  return {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    WEBSITE_URL: 'https://example.com',
    AI_USAGE_KV: createKvMock(),
    DODO_API_KEY: 'test-dodo'
  } as unknown as Env
}

describe('POST /api/billing/portal-session 双栈鉴权', () => {
  beforeEach(() => {
    clearDeviceAuthCache()
    setDeviceAuthCacheForTests(null)
  })

  afterEach(() => {
    clearDeviceAuthCache()
    setDeviceAuthCacheForTests(null)
  })

  test('残留匿名 device → 403 anonymous_not_allowed', async () => {
    const env = createEnv()
    const issued = await issueDeviceToken(env, {
      userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      installId: 'portal-anon'
    })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return
    const { getDeviceTokenRecord, putDeviceTokenRecord } =
      await import('../services/auth/device-token-kv')
    const rec = await getDeviceTokenRecord(env, issued.deviceToken)
    expect(rec).toBeTruthy()
    if (!rec) return
    await putDeviceTokenRecord(env, issued.deviceToken, { ...rec, isAnonymousAtIssue: true })

    const app = createApp()
    const res = await app.request(
      '/api/billing/portal-session',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${issued.deviceToken}`,
          'content-type': 'application/json'
        },
        body: '{}'
      },
      env
    )
    expect(res.status).toBe(403)
    expect(((await res.json()) as { error?: string }).error).toBe('anonymous_not_allowed')
  })

  test('正式 device 非 Pro → 403 not_pro', async () => {
    const env = createEnv()
    const userId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const issued = await issueDeviceToken(env, {
      userId,
      installId: 'portal-free'
    })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    const subSpy = spyOn(subscriptionMod, 'getSubscriptionStatusOrThrow').mockResolvedValue({
      isPro: false,
      tier: 'free',
      status: 'inactive',
      currentPeriodEnd: null,
      cancelAtPeriodEnd: false,
      planId: null
    })
    try {
      const app = createApp()
      const res = await app.request(
        '/api/billing/portal-session',
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${issued.deviceToken}`,
            'content-type': 'application/json'
          },
          body: '{}'
        },
        env
      )
      expect(res.status).toBe(403)
      expect(((await res.json()) as { error?: string }).error).toBe('not_pro')
    } finally {
      subSpy.mockRestore()
    }
  })

  test('正式 Pro device → 返回 portalUrl；return_url 带 portal_return', async () => {
    const env = createEnv()
    const userId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    const issued = await issueDeviceToken(env, {
      userId,
      installId: 'portal-pro'
    })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    const subSpy = spyOn(subscriptionMod, 'getSubscriptionStatusOrThrow').mockResolvedValue({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: '2099-01-01T00:00:00.000Z',
      cancelAtPeriodEnd: false,
      planId: 'pro_monthly'
    })
    const rowSpy = spyOn(supabaseData, 'getLatestUserSubscriptionRow').mockResolvedValue({
      provider_customer_id: 'cus_test_123'
    } as never)
    const portalSpy = spyOn(dodoClient, 'createDodoPortalSession').mockResolvedValue({
      ok: true,
      portalUrl: 'https://portal.example/session'
    })
    try {
      const app = createApp()
      const res = await app.request(
        '/api/billing/portal-session',
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${issued.deviceToken}`,
            'content-type': 'application/json'
          },
          body: '{}'
        },
        env
      )
      expect(res.status).toBe(200)
      const body = (await res.json()) as { success?: boolean; data?: { portalUrl?: string } }
      expect(body.success).toBe(true)
      expect(body.data?.portalUrl).toBe('https://portal.example/session')
      expect(portalSpy).toHaveBeenCalledWith(
        env,
        'cus_test_123',
        'https://example.com/pricing?billing=portal_return'
      )
    } finally {
      subSpy.mockRestore()
      rowSpy.mockRestore()
      portalSpy.mockRestore()
    }
  })

  test('supabase JWT Pro → 返回 portalUrl（官网兜底）', async () => {
    const userId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    const verifySpy = spyOn(verifyMod, 'verifySupabaseAccessToken').mockResolvedValue({
      ok: true,
      user: { id: userId, email: 'pro@example.com', supabaseAuthAnonymous: false }
    })
    const subSpy = spyOn(subscriptionMod, 'getSubscriptionStatusOrThrow').mockResolvedValue({
      isPro: true,
      tier: 'pro',
      status: 'active',
      currentPeriodEnd: '2099-01-01T00:00:00.000Z',
      cancelAtPeriodEnd: false,
      planId: 'pro_monthly'
    })
    const rowSpy = spyOn(supabaseData, 'getLatestUserSubscriptionRow').mockResolvedValue({
      provider_customer_id: 'cus_web_456'
    } as never)
    const portalSpy = spyOn(dodoClient, 'createDodoPortalSession').mockResolvedValue({
      ok: true,
      portalUrl: 'https://portal.example/web'
    })
    try {
      const env = createEnv()
      const app = createApp()
      const res = await app.request(
        '/api/billing/portal-session',
        {
          method: 'POST',
          headers: {
            authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.supabase.portal',
            'content-type': 'application/json'
          },
          body: '{}'
        },
        env
      )
      expect(res.status).toBe(200)
      const body = (await res.json()) as { success?: boolean; data?: { portalUrl?: string } }
      expect(body.success).toBe(true)
      expect(body.data?.portalUrl).toBe('https://portal.example/web')
      expect(verifySpy).toHaveBeenCalled()
    } finally {
      verifySpy.mockRestore()
      subSpy.mockRestore()
      rowSpy.mockRestore()
      portalSpy.mockRestore()
    }
  })

  test('试用令牌 → 403 trial_token_not_allowed', async () => {
    const env = createEnv()
    const app = createApp()
    const res = await app.request(
      '/api/billing/portal-session',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ytt_${'a'.repeat(64)}`,
          'content-type': 'application/json'
        },
        body: '{}'
      },
      env
    )
    expect(res.status).toBe(403)
    expect(((await res.json()) as { error?: string }).error).toBe('trial_token_not_allowed')
  })
})
