import { afterEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import type { Env } from '../types/env'
import {
  clearDeviceAuthCache,
  DEVICE_AUTH_CACHE_TTL_MS,
  DEVICE_LAST_SEEN_THROTTLE_MS,
  deviceAuth,
  setDeviceAuthCacheForTests
} from './device-auth'
import {
  createDeviceToken,
  deviceTokenKvKey,
  issueDeviceToken,
  putDeviceTokenRecord,
  type DeviceTokenRecord
} from '../services/auth/device-token-kv'
import { deviceAuthOrTrialAuth } from './device-or-trial-auth'

function createKvMock(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial))
  let putCount = 0
  let getCount = 0
  return {
    store,
    getPutCount: () => putCount,
    getGetCount: () => getCount,
    get: async (key: string) => {
      getCount += 1
      return store.get(key) ?? null
    },
    put: async (key: string, value: string) => {
      putCount += 1
      store.set(key, value)
    },
    delete: async (key: string) => {
      store.delete(key)
    }
  }
}

function createEnv(kv: ReturnType<typeof createKvMock>): Env {
  return {
    AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV'],
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key'
  } as unknown as Env
}

afterEach(() => {
  clearDeviceAuthCache()
  setDeviceAuthCacheForTests(null)
})

describe('deviceAuth', () => {
  test('有效正式 token → 200 并设置 userId', async () => {
    const kv = createKvMock()
    const env = createEnv(kv)
    const issued = await issueDeviceToken(env, {
      userId: '22222222-2222-2222-2222-222222222222'
    })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    const app = new Hono<{
      Bindings: Env
      Variables: { supabaseUserId: string; deviceId: string }
    }>()
    app.get('/t', deviceAuth(), c =>
      c.json({
        userId: c.get('supabaseUserId'),
        deviceId: c.get('deviceId')
      })
    )
    const res = await app.request(
      '/t',
      { headers: { authorization: `Bearer ${issued.deviceToken}` } },
      env
    )
    expect(res.status).toBe(200)
    const data = (await res.json()) as { userId: string; deviceId: string }
    expect(data.userId).toBe(issued.userId)
    expect(data.deviceId).toBe(issued.deviceId)
  })

  test('残留匿名 device（isAnonymousAtIssue）→ 403 anonymous_not_allowed', async () => {
    const kv = createKvMock()
    const env = createEnv(kv)
    const token = createDeviceToken()
    const userId = '33333333-3333-3333-3333-333333333333'
    const deviceId = '44444444-4444-4444-4444-444444444444'
    const now = new Date().toISOString()
    const put = await putDeviceTokenRecord(env, token, {
      deviceId,
      userId,
      createdAt: now,
      lastSeenAt: now,
      deviceLabel: 'legacy-anon',
      platform: 'test',
      isAnonymousAtIssue: true
    })
    expect(put.ok).toBe(true)

    const app = new Hono<{ Bindings: Env }>()
    app.get('/t', deviceAuth(), c => c.json({ ok: true }))
    const res = await app.request('/t', { headers: { authorization: `Bearer ${token}` } }, env)
    expect(res.status).toBe(403)
    expect(((await res.json()) as { error: string }).error).toBe('anonymous_not_allowed')
  })

  test('无效 / 已撤销 → 401 invalid_token + reason', async () => {
    const kv = createKvMock()
    const env = createEnv(kv)
    const app = new Hono<{ Bindings: Env }>()
    app.get('/t', deviceAuth(), c => c.json({ ok: true }))

    const bad = createDeviceToken()
    const resBad = await app.request('/t', { headers: { authorization: `Bearer ${bad}` } }, env)
    expect(resBad.status).toBe(401)
    const bodyBad = (await resBad.json()) as { error: string; reason: string }
    expect(bodyBad.error).toBe('invalid_token')
    expect(bodyBad.reason).toBe('unknown')

    const issued = await issueDeviceToken(env, { userId: 'u-rev' })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return
    const raw = await kv.get(deviceTokenKvKey(issued.deviceToken))
    const record = JSON.parse(raw!) as DeviceTokenRecord
    record.revokedAt = new Date().toISOString()
    await kv.put(deviceTokenKvKey(issued.deviceToken), JSON.stringify(record))

    const resRev = await app.request(
      '/t',
      { headers: { authorization: `Bearer ${issued.deviceToken}` } },
      env
    )
    expect(resRev.status).toBe(401)
    const bodyRev = (await resRev.json()) as { error: string; reason: string }
    expect(bodyRev.error).toBe('invalid_token')
    expect(bodyRev.reason).toBe('revoked')
  })

  test('token 格式异常 → 401 malformed', async () => {
    const kv = createKvMock()
    const env = createEnv(kv)
    const app = new Hono<{ Bindings: Env }>()
    app.get('/t', deviceAuth(), c => c.json({ ok: true }))
    const res = await app.request('/t', { headers: { authorization: 'Bearer not-ydt' } }, env)
    expect(res.status).toBe(401)
    const body = (await res.json()) as { error: string; reason: string }
    expect(body.error).toBe('invalid_token')
    expect(body.reason).toBe('malformed')
  })

  test('KV 读失败 → 503 auth_unavailable', async () => {
    const kv = {
      get: async () => {
        throw new Error('kv_transient')
      },
      put: async () => undefined,
      delete: async () => undefined
    }
    const env = {
      AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV'],
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'anon-key'
    } as unknown as Env
    const app = new Hono<{ Bindings: Env }>()
    app.get('/t', deviceAuth(), c => c.json({ ok: true }))
    const token = createDeviceToken()
    const res = await app.request('/t', { headers: { authorization: `Bearer ${token}` } }, env)
    expect(res.status).toBe(503)
    const body = (await res.json()) as { error: string }
    expect(body.error).toBe('auth_unavailable')
  })

  test('内存缓存 TTL：过期前不重复读 KV get 路径仍可用', async () => {
    const kv = createKvMock()
    const env = createEnv(kv)
    const issued = await issueDeviceToken(env, { userId: 'u-cache' })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    const app = new Hono<{ Bindings: Env }>()
    app.get('/t', deviceAuth(), c => c.json({ ok: true }))

    const headers = { authorization: `Bearer ${issued.deviceToken}` }
    expect((await app.request('/t', { headers }, env)).status).toBe(200)

    // 删 KV 键但缓存未过期 → 仍放行
    await kv.delete(deviceTokenKvKey(issued.deviceToken))
    expect((await app.request('/t', { headers }, env)).status).toBe(200)

    // 强制过期缓存
    const cache = new Map()
    setDeviceAuthCacheForTests(cache)
    cache.set(issued.deviceToken, {
      userId: 'u-cache',
      deviceId: 'd',
      email: null,
      expiresAt: Date.now() - 1,
      lastSeenWrittenAt: Date.now(),
      touchInFlight: false
    })
    expect((await app.request('/t', { headers }, env)).status).toBe(401)
    expect(DEVICE_AUTH_CACHE_TTL_MS).toBeGreaterThanOrEqual(30_000)
  })

  test('lastSeenAt 节流：5 分钟内二次鉴权不重复写', async () => {
    const kv = createKvMock()
    const env = createEnv(kv)
    const issued = await issueDeviceToken(env, { userId: 'u-seen' })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    const putsAfterIssue = kv.getPutCount()
    const app = new Hono<{ Bindings: Env }>()
    app.get('/t', deviceAuth(), c => c.json({ ok: true }))
    const headers = { authorization: `Bearer ${issued.deviceToken}` }

    // 首次鉴权：若 issue 刚写过 lastSeen，节流内不应再 put
    await app.request('/t', { headers }, env)
    await app.request('/t', { headers }, env)
    expect(kv.getPutCount()).toBe(putsAfterIssue)
    expect(DEVICE_LAST_SEEN_THROTTLE_MS).toBe(5 * 60_000)
  })

  test('缓存命中且 lastSeen 节流窗内 → 不读 KV', async () => {
    const kv = createKvMock()
    const env = createEnv(kv)
    const issued = await issueDeviceToken(env, { userId: 'u-kv-skip' })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    const app = new Hono<{ Bindings: Env }>()
    app.get('/t', deviceAuth(), c => c.json({ ok: true }))
    const headers = { authorization: `Bearer ${issued.deviceToken}` }

    // 冷路径：灌满内存缓存
    expect((await app.request('/t', { headers }, env)).status).toBe(200)
    const getsAfterWarm = kv.getGetCount()

    // 节流窗内再鉴权：应零 KV get
    expect((await app.request('/t', { headers }, env)).status).toBe(200)
    expect((await app.request('/t', { headers }, env)).status).toBe(200)
    expect(kv.getGetCount()).toBe(getsAfterWarm)
  })

  test('跨节流边界并发鉴权 → 只 touch 一次且 waitUntil 被调用', async () => {
    const kv = createKvMock()
    const env = createEnv(kv)
    const issued = await issueDeviceToken(env, { userId: 'u-touch-once' })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    const waitUntilCalls: Promise<unknown>[] = []
    const executionCtx = {
      waitUntil: (p: Promise<unknown>) => {
        waitUntilCalls.push(p)
      },
      passThroughOnException: () => undefined,
      props: {}
    } as ExecutionContext

    const app = new Hono<{ Bindings: Env }>()
    app.get('/t', deviceAuth(), c => c.json({ ok: true }))
    const req = () =>
      app.fetch(
        new Request('http://localhost/t', {
          headers: { authorization: `Bearer ${issued.deviceToken}` }
        }),
        env,
        executionCtx
      )

    // 冷路径灌缓存（同步 touch 会写 lastSeen）
    expect((await req()).status).toBe(200)
    const getsAfterWarm = kv.getGetCount()
    const putsAfterWarm = kv.getPutCount()

    // 人为把 lastSeen 推到节流窗外
    const cache = new Map()
    setDeviceAuthCacheForTests(cache)
    cache.set(issued.deviceToken, {
      userId: 'u-touch-once',
      deviceId: 'd',
      email: null,
      expiresAt: Date.now() + DEVICE_AUTH_CACHE_TTL_MS,
      lastSeenWrittenAt: Date.now() - DEVICE_LAST_SEEN_THROTTLE_MS - 1,
      touchInFlight: false
    })

    const [a, b] = await Promise.all([req(), req()])
    expect(a.status).toBe(200)
    expect(b.status).toBe(200)
    expect(waitUntilCalls.length).toBe(1)
    await Promise.all(waitUntilCalls)

    // 一次 getDeviceTokenRecord + 后续 put token / index
    expect(kv.getGetCount()).toBeGreaterThan(getsAfterWarm)
    expect(kv.getPutCount()).toBeGreaterThan(putsAfterWarm)

    // 失败后可重试：模拟 touch 失败回退 touchInFlight
    cache.set(issued.deviceToken, {
      userId: 'u-touch-once',
      deviceId: 'd',
      email: null,
      expiresAt: Date.now() + DEVICE_AUTH_CACHE_TTL_MS,
      lastSeenWrittenAt: Date.now() - DEVICE_LAST_SEEN_THROTTLE_MS - 1,
      touchInFlight: false
    })
    const beforeRetryWaits = waitUntilCalls.length
    expect((await req()).status).toBe(200)
    expect(waitUntilCalls.length).toBe(beforeRetryWaits + 1)
  })
})

describe('deviceAuthOrTrialAuth', () => {
  test('ydt_ 走 device；非 ydt_/ytt_ 形态仍 401', async () => {
    const kv = createKvMock()
    const env = createEnv(kv)
    const issued = await issueDeviceToken(env, { userId: 'u-dual' })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    const app = new Hono<{
      Bindings: Env
      Variables: { supabaseUserId: string }
    }>()
    app.get('/t', deviceAuthOrTrialAuth(), c => c.json({ userId: c.get('supabaseUserId') }))

    const ok = await app.request(
      '/t',
      { headers: { authorization: `Bearer ${issued.deviceToken}` } },
      env
    )
    expect(ok.status).toBe(200)

    const bad = await app.request('/t', { headers: { authorization: 'Bearer not-a-jwt' } }, env)
    expect(bad.status).toBe(401)
  })
})

describe('trialAuth', () => {
  test('KV 读失败 → 503 auth_unavailable（不折 401）', async () => {
    const { trialAuth } = await import('./trial-auth')
    const { createTrialToken } = await import('../services/auth/trial-token-kv')
    const kv = {
      get: async () => {
        throw new Error('kv_transient')
      },
      put: async () => undefined,
      delete: async () => undefined
    }
    const env = {
      AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV']
    } as unknown as Env
    const app = new Hono<{ Bindings: Env }>()
    app.get('/t', trialAuth(), c => c.json({ ok: true }))
    const token = createTrialToken()
    const res = await app.request('/t', { headers: { authorization: `Bearer ${token}` } }, env)
    expect(res.status).toBe(503)
    const body = (await res.json()) as { error: string }
    expect(body.error).toBe('auth_unavailable')
  })

  test('令牌真不存在 → 仍 401 invalid_token', async () => {
    const { trialAuth } = await import('./trial-auth')
    const { createTrialToken } = await import('../services/auth/trial-token-kv')
    const kv = {
      get: async () => null,
      put: async () => undefined,
      delete: async () => undefined
    }
    const env = {
      AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV']
    } as unknown as Env
    const app = new Hono<{ Bindings: Env }>()
    app.get('/t', trialAuth(), c => c.json({ ok: true }))
    const token = createTrialToken()
    const res = await app.request('/t', { headers: { authorization: `Bearer ${token}` } }, env)
    expect(res.status).toBe(401)
    const body = (await res.json()) as { error: string; reason?: string }
    expect(body.error).toBe('invalid_token')
    expect(body.reason).toBe('unknown')
  })
})
