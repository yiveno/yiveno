/**
 * POST /api/memory/sync/device/watermark 与 /push 防复活拒绝计数路由合约测试。
 */

import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'

import { createApp } from '../app'
import * as memoryItems from '../data-access/memory-items'
import * as supabaseAccess from '../data-access/supabase'
import * as syncDevices from '../data-access/sync-devices'
import { clearDeviceAuthCache, setDeviceAuthCacheForTests } from '../middleware/device-auth'
import { issueDeviceToken } from '../services/auth/device-token-kv'
import { restoreRequireProUserModule } from '../test-support/restore-require-pro-user'
import type { Env } from '../types/env'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_ID = '22222222-2222-4222-8222-222222222222'
const ITEM_ID = '33333333-3333-4333-8333-333333333333'
const NOW = '2026-12-20T00:00:00.000Z'
const SUB_ID = 'sub_Iuaq622bbmmfOGrVTqdXv'
const TEST_SUPABASE_URL = ['https', '://', 'unit.supabase.local'].join('')
const TEST_SITE_URL = ['https', '://', 'unit.site.local'].join('')

function createKvMock(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial))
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

function createBaseEnv(): Env {
  return {
    SUPABASE_URL: TEST_SUPABASE_URL,
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    WEBSITE_URL: TEST_SITE_URL,
    DODO_PAYMENTS_API_KEY: '',
    AI_USAGE_KV: createKvMock() as unknown as Env['AI_USAGE_KV']
  } as unknown as Env
}

async function seedAuthedPro(): Promise<{ env: Env; token: string; deviceId: string }> {
  const env = createBaseEnv()
  const issued = await issueDeviceToken(env, { userId: USER_ID })
  expect(issued.ok).toBe(true)
  if (!issued.ok) throw new Error('issueDeviceToken failed')
  spyOn(supabaseAccess, 'getUserSubscription').mockResolvedValue({
    user_id: USER_ID,
    status: 'active',
    tier: 'pro',
    current_period_start: '2026-08-01T00:00:00.000Z',
    current_period_end: '2099-09-01T00:00:00.000Z',
    provider_subscription_id: SUB_ID,
    verification_status: 'verified',
    last_verified_at: '2026-12-01T00:00:00.000Z'
  } as never)
  return { env, token: issued.deviceToken, deviceId: issued.deviceId }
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

describe('POST /api/memory/sync/device/watermark', () => {
  test('ownerId 不匹配鉴权用户 → 403 owner_mismatch 且零写入', async () => {
    const { env, token } = await seedAuthedPro()
    const upsertSpy = spyOn(syncDevices, 'upsertSyncDeviceWatermark').mockResolvedValue({
      ownerId: USER_ID,
      deviceId: 'dev-1',
      lastPullWatermark: NOW,
      lastSeenAt: NOW
    })
    const app = createApp()
    const res = await app.request(
      '/api/memory/sync/device/watermark',
      {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          ownerId: OTHER_ID,
          lastPullWatermark: NOW
        })
      },
      env
    )
    expect(res.status).toBe(403)
    expect(((await res.json()) as { error: string }).error).toBe('owner_mismatch')
    expect(upsertSpy).not.toHaveBeenCalled()
  })

  test('合法请求复用 device token 身份写入水位', async () => {
    const { env, token, deviceId } = await seedAuthedPro()
    const upsertSpy = spyOn(syncDevices, 'upsertSyncDeviceWatermark').mockResolvedValue({
      ownerId: USER_ID,
      deviceId,
      lastPullWatermark: NOW,
      lastSeenAt: NOW
    })
    const app = createApp()
    const res = await app.request(
      '/api/memory/sync/device/watermark',
      {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          lastPullWatermark: NOW
        })
      },
      env
    )
    expect(res.status).toBe(200)
    expect(upsertSpy).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        ownerId: USER_ID,
        deviceId,
        lastPullWatermark: NOW
      })
    )
  })
})

describe('POST /api/memory/sync/push 防复活明示计数', () => {
  test('返回 rejectedPurgedCount 与 rejectedPurgedIds', async () => {
    const { env, token } = await seedAuthedPro()
    spyOn(memoryItems, 'upsertMemoryItemsWithDetails').mockResolvedValue({
      written: 0,
      rejectedPurgedCount: 1,
      rejectedPurgedIds: [ITEM_ID]
    })
    const app = createApp()
    const res = await app.request(
      '/api/memory/sync/push',
      {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          items: [
            {
              id: ITEM_ID,
              ownerId: USER_ID,
              sourceLocalProfileId: USER_ID,
              type: 'text_excerpt',
              payload: {
                selectedText: 'stale',
                sourceUrl: TEST_SITE_URL,
                pageTitle: 't',
                domain: 'unit.site.local'
              },
              clues: {
                keywords: [],
                entities: [],
                tags: [],
                openCount: 0,
                settledCount: 0,
                dismissCount: 0
              },
              createdAt: NOW,
              updatedAt: NOW
            }
          ]
        })
      },
      env
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      data: { written: number; rejectedPurgedCount: number; rejectedPurgedIds: string[] }
    }
    expect(body.data).toEqual({
      written: 0,
      rejectedPurgedCount: 1,
      rejectedPurgedIds: [ITEM_ID]
    })
  })
})
