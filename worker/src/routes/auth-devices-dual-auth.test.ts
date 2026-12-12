/**
 * 设备列表/改名/撤销：正式 device 放行、匿名拒绝、supabase 旧路不回归。
 */

import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import { createApp } from '../app'
import { clearDeviceAuthCache, setDeviceAuthCacheForTests } from '../middleware/device-auth'
import * as verifyMod from '../services/auth/verify-supabase-access-token'
import { issueDeviceToken } from '../services/auth/device-token-kv'
import type { Env } from '../types/env'

const originalFetch = globalThis.fetch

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

function createEnv(kv = createKvMock()): Env {
  return {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    WEBSITE_URL: 'https://example.com',
    AI_USAGE_KV: kv
  } as unknown as Env
}

/** 测试用：把已签发 device 标成遗留匿名（isAnonymousAtIssue）。 */
async function plantLegacyAnonymous(env: Env, deviceToken: string): Promise<void> {
  const { getDeviceTokenRecord, putDeviceTokenRecord } =
    await import('../services/auth/device-token-kv')
  const rec = await getDeviceTokenRecord(env, deviceToken)
  if (!rec) throw new Error('missing device record')
  const put = await putDeviceTokenRecord(env, deviceToken, {
    ...rec,
    isAnonymousAtIssue: true
  })
  if (!put.ok) throw new Error(put.error)
}

describe('设备端点双栈鉴权（devices / rename / revoke）', () => {
  beforeEach(() => {
    clearDeviceAuthCache()
    setDeviceAuthCacheForTests(null)
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
    clearDeviceAuthCache()
    setDeviceAuthCacheForTests(null)
  })

  test('正式 device token → GET /devices 200', async () => {
    const env = createEnv()
    const userId = '11111111-1111-4111-8111-111111111111'
    const issued = await issueDeviceToken(env, {
      userId,
      installId: 'devices-formal'
    })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    const app = createApp()
    const res = await app.request(
      '/api/auth/devices',
      { headers: { authorization: `Bearer ${issued.deviceToken}` } },
      env
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as { success?: boolean; data?: { devices?: unknown[] } }
    expect(body.success).toBe(true)
    expect(Array.isArray(body.data?.devices)).toBe(true)
  })

  test('残留匿名 device token → GET /devices 403 anonymous_not_allowed', async () => {
    const env = createEnv()
    const issued = await issueDeviceToken(env, {
      userId: '22222222-2222-4222-8222-222222222222',
      installId: 'devices-anon'
    })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return
    await plantLegacyAnonymous(env, issued.deviceToken)

    const app = createApp()
    const res = await app.request(
      '/api/auth/devices',
      { headers: { authorization: `Bearer ${issued.deviceToken}` } },
      env
    )
    expect(res.status).toBe(403)
    const body = (await res.json()) as { error?: string }
    expect(body.error).toBe('anonymous_not_allowed')
  })

  test('残留匿名 → device-rename / device-revoke 均 403', async () => {
    const env = createEnv()
    const issued = await issueDeviceToken(env, {
      userId: '33333333-3333-4333-8333-333333333333',
      installId: 'devices-anon-mutate'
    })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return
    await plantLegacyAnonymous(env, issued.deviceToken)

    const app = createApp()
    const headers = {
      authorization: `Bearer ${issued.deviceToken}`,
      'content-type': 'application/json'
    }
    const rename = await app.request(
      '/api/auth/device-rename',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ deviceId: issued.deviceId, name: 'Nope' })
      },
      env
    )
    expect(rename.status).toBe(403)
    expect(((await rename.json()) as { error?: string }).error).toBe('anonymous_not_allowed')

    const revoke = await app.request(
      '/api/auth/device-revoke',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ deviceId: issued.deviceId })
      },
      env
    )
    expect(revoke.status).toBe(403)
    expect(((await revoke.json()) as { error?: string }).error).toBe('anonymous_not_allowed')
  })

  test('supabase JWT 旧路 → GET /devices 401（官网账户页已下线）', async () => {
    const userId = '44444444-4444-4444-8444-444444444444'
    const spy = spyOn(verifyMod, 'verifySupabaseAccessToken').mockResolvedValue({
      ok: true,
      user: { id: userId, email: 'web@example.com', supabaseAuthAnonymous: false }
    })
    try {
      const env = createEnv()
      const app = createApp()
      const res = await app.request(
        '/api/auth/devices',
        { headers: { authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.supabase.old' } },
        env
      )
      expect(res.status).toBe(401)
      expect(spy).not.toHaveBeenCalled()
    } finally {
      spy.mockRestore()
    }
  })

  test('正式 device 改名与撤销其它设备成功；撤销后 token 失效', async () => {
    const env = createEnv()
    const userId = '55555555-5555-4555-8555-555555555555'
    const self = await issueDeviceToken(env, {
      userId,
      installId: 'devices-self'
    })
    const other = await issueDeviceToken(env, {
      userId,
      installId: 'devices-other'
    })
    expect(self.ok && other.ok).toBe(true)
    if (!self.ok || !other.ok) return

    const app = createApp()
    const auth = { authorization: `Bearer ${self.deviceToken}`, 'content-type': 'application/json' }

    const renamed = await app.request(
      '/api/auth/device-rename',
      {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ deviceId: other.deviceId, name: 'Office Chrome' })
      },
      env
    )
    expect(renamed.status).toBe(200)

    const revoked = await app.request(
      '/api/auth/device-revoke',
      {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ deviceId: other.deviceId })
      },
      env
    )
    expect(revoked.status).toBe(200)
    clearDeviceAuthCache()

    const stale = await app.request(
      '/api/auth/devices',
      { headers: { authorization: `Bearer ${other.deviceToken}` } },
      env
    )
    expect(stale.status).toBe(401)
  })
})
