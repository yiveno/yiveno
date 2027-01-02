/**
 * 9-102-2：Worker sync 写端点 per-owner 分钟窗限速单测与路由反例。
 * 覆盖：默认 120/分、env 可调、owner 隔离、429 + Retry-After、分钟窗过期恢复、KV 缺失 fail-open。
 */

import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'

import { createApp } from '../../app'
import * as memoryItems from '../../data-access/memory-items'
import * as supabaseAccess from '../../data-access/supabase'
import * as syncMedia from '../../data-access/sync-media'
import { clearDeviceAuthCache, setDeviceAuthCacheForTests } from '../../middleware/device-auth'
import { issueDeviceToken } from '../auth/device-token-kv'
import { restoreRequireProUserModule } from '../../test-support/restore-require-pro-user'
import type { Env } from '../../types/env'
import {
  consumeSyncWriteRateLimit,
  DEFAULT_SYNC_WRITE_RATE_LIMIT_PER_MIN,
  resolveSyncWriteRateLimitPerMin
} from './sync-write-rate-limit'

const USER_A = '11111111-1111-4111-8111-111111111111'
const USER_B = '22222222-2222-4222-8222-222222222222'
const ITEM_ID = '33333333-3333-4333-8333-333333333333'
const SHA = 'a'.repeat(64)
const NOW_ISO = '2026-12-24T00:00:00.000Z'
const SUB_ID = 'sub_Iuaq622bbmmfOGrVTqdXv'

function createKvMock() {
  const store = new Map<string, string>()
  return {
    store,
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => {
      store.set(key, value)
    },
    delete: async (key: string) => {
      store.delete(key)
    }
  }
}

function createBaseEnv(overrides: Partial<Env> = {}): Env {
  return {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    WEBSITE_URL: 'https://example.com',
    DODO_PAYMENTS_API_KEY: '',
    AI_USAGE_KV: createKvMock() as unknown as Env['AI_USAGE_KV'],
    ...overrides
  } as unknown as Env
}

function activeProSubscription(userId: string) {
  return {
    user_id: userId,
    status: 'active',
    tier: 'pro',
    current_period_start: '2026-08-01T00:00:00.000Z',
    current_period_end: '2099-09-01T00:00:00.000Z',
    provider_subscription_id: SUB_ID,
    verification_status: 'verified',
    last_verified_at: '2026-12-01T00:00:00.000Z'
  }
}

beforeEach(async () => {
  clearDeviceAuthCache()
  setDeviceAuthCacheForTests(null)
  await restoreRequireProUserModule()
})

afterEach(async () => {
  clearDeviceAuthCache()
  setDeviceAuthCacheForTests(null)
  mock.restore()
  await restoreRequireProUserModule()
})

describe('sync-write-rate-limit 服务层', () => {
  test('默认 120 批/分/owner；env 可调；非法值回落 120', () => {
    expect(DEFAULT_SYNC_WRITE_RATE_LIMIT_PER_MIN).toBe(120)
    expect(resolveSyncWriteRateLimitPerMin(createBaseEnv())).toBe(120)
    expect(
      resolveSyncWriteRateLimitPerMin(createBaseEnv({ SYNC_WRITE_RATE_LIMIT_PER_MIN: '45' }))
    ).toBe(45)
    expect(
      resolveSyncWriteRateLimitPerMin(createBaseEnv({ SYNC_WRITE_RATE_LIMIT_PER_MIN: '0' }))
    ).toBe(120)
    expect(
      resolveSyncWriteRateLimitPerMin(createBaseEnv({ SYNC_WRITE_RATE_LIMIT_PER_MIN: 'abc' }))
    ).toBe(120)
  })

  test('同分钟窗超限拒放并返回 [1, 60] 秒 Retry-After；跨分钟窗过期自动恢复', async () => {
    const env = createBaseEnv({ SYNC_WRITE_RATE_LIMIT_PER_MIN: '2' })
    const windowStart = Date.parse('2026-12-24T10:00:20.000Z') // 距下分钟 40s

    const r1 = await consumeSyncWriteRateLimit(env, USER_A, windowStart)
    expect(r1).toEqual({ allowed: true, used: 1, limit: 2 })

    const r2 = await consumeSyncWriteRateLimit(env, USER_A, windowStart + 5_000)
    expect(r2).toEqual({ allowed: true, used: 2, limit: 2 })

    const r3 = await consumeSyncWriteRateLimit(env, USER_A, windowStart + 10_000)
    expect(r3).toEqual({ allowed: false, used: 2, limit: 2, retryAfterSeconds: 30 })

    // 另一 owner 不受影响（per-owner 隔离）
    const other = await consumeSyncWriteRateLimit(env, USER_B, windowStart + 10_000)
    expect(other).toEqual({ allowed: true, used: 1, limit: 2 })

    // 进入下一分钟窗（计数窗过期）立即恢复
    const nextWindow = Date.parse('2026-12-24T10:01:00.000Z')
    const recovered = await consumeSyncWriteRateLimit(env, USER_A, nextWindow)
    expect(recovered).toEqual({ allowed: true, used: 1, limit: 2 })
  })

  test('KV 绑定缺失时 fail-open 放行', async () => {
    const env = createBaseEnv()
    delete (env as { AI_USAGE_KV?: unknown }).AI_USAGE_KV
    const outcome = await consumeSyncWriteRateLimit(env, USER_A, Date.now())
    expect(outcome).toEqual({ allowed: true, used: 0, limit: 120, kvSkipped: true })
  })
})

describe('sync 写路由 429 + Retry-After 集成反例', () => {
  test('POST /api/memory/sync/push 超限返回 429 与 Retry-After，且不打 PostgREST', async () => {
    const env = createBaseEnv({ SYNC_WRITE_RATE_LIMIT_PER_MIN: '1' })
    const issued = await issueDeviceToken(env, { userId: USER_A })
    if (!issued.ok) throw new Error('issueDeviceToken failed')
    spyOn(supabaseAccess, 'getUserSubscription').mockResolvedValue(
      activeProSubscription(USER_A) as never
    )
    const upsertSpy = spyOn(memoryItems, 'upsertMemoryItemsWithDetails').mockResolvedValue({
      written: 1,
      rejectedPurgedCount: 0,
      rejectedPurgedIds: []
    })

    const app = createApp()
    const payload = {
      items: [
        {
          id: ITEM_ID,
          ownerId: USER_A,
          sourceLocalProfileId: USER_A,
          type: 'text_excerpt',
          createdAt: NOW_ISO,
          updatedAt: NOW_ISO,
          clues: {
            keywords: [],
            entities: [],
            tags: [],
            openCount: 0,
            settledCount: 0,
            dismissCount: 0
          },
          payload: {
            selectedText: 'hello',
            sourceUrl: 'https://example.com',
            pageTitle: 't',
            domain: 'example.com'
          }
        }
      ]
    }
    const headers = {
      authorization: `Bearer ${issued.deviceToken}`,
      'content-type': 'application/json'
    }

    const first = await app.request(
      '/api/memory/sync/push',
      { method: 'POST', headers, body: JSON.stringify(payload) },
      env
    )
    expect(first.status).toBe(200)
    expect(upsertSpy).toHaveBeenCalledTimes(1)

    const second = await app.request(
      '/api/memory/sync/push',
      { method: 'POST', headers, body: JSON.stringify(payload) },
      env
    )
    expect(second.status).toBe(429)
    const retryAfter = Number(second.headers.get('Retry-After'))
    expect(retryAfter).toBeGreaterThanOrEqual(1)
    expect(retryAfter).toBeLessThanOrEqual(60)
    const body = (await second.json()) as {
      error: string
      retryAfterSeconds: number
      limit: number
      used: number
    }
    expect(body.error).toBe('sync_rate_limited')
    expect(body.limit).toBe(1)
    expect(body.used).toBe(1)
    expect(body.retryAfterSeconds).toBe(retryAfter)
    // 超限请求未打到 PostgREST
    expect(upsertSpy).toHaveBeenCalledTimes(1)
  })

  test('POST /api/media/refs/push 与 memory/sync 共用同一 per-owner 分钟窗限速', async () => {
    const env = createBaseEnv({ SYNC_WRITE_RATE_LIMIT_PER_MIN: '1' })
    const issued = await issueDeviceToken(env, { userId: USER_A })
    if (!issued.ok) throw new Error('issueDeviceToken failed')
    spyOn(supabaseAccess, 'getUserSubscription').mockResolvedValue(
      activeProSubscription(USER_A) as never
    )
    const refsSpy = spyOn(syncMedia, 'upsertMediaRefs').mockResolvedValue({
      written: 1
    } as never)

    const app = createApp()
    const headers = {
      authorization: `Bearer ${issued.deviceToken}`,
      'content-type': 'application/json'
    }
    const body = JSON.stringify({
      refs: [
        {
          ownerId: USER_A,
          memoryItemId: ITEM_ID,
          sha256: SHA,
          sourceUrl: 'https://example.com/x.png',
          alt: '',
          width: 10,
          height: 10,
          mimeType: 'image/webp',
          byteSize: 500,
          encodedKind: 'webp',
          isAnimated: false,
          hasAlpha: false,
          originalByteSize: 800,
          originalMimeType: 'image/png',
          updatedAt: NOW_ISO
        }
      ]
    })

    const first = await app.request('/api/media/refs/push', { method: 'POST', headers, body }, env)
    expect(first.status).toBe(200)
    expect(refsSpy).toHaveBeenCalledTimes(1)

    const second = await app.request('/api/media/refs/push', { method: 'POST', headers, body }, env)
    expect(second.status).toBe(429)
    expect(Number(second.headers.get('Retry-After'))).toBeGreaterThanOrEqual(1)
    expect(refsSpy).toHaveBeenCalledTimes(1)
  })
})
