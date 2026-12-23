/**
 * 媒体路由合约：Pro 门禁、owner_mismatch、配额 413。
 */

import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'

import { createApp } from '../app'
import * as syncMedia from '../data-access/sync-media'
import * as supabaseAccess from '../data-access/supabase'
import { clearDeviceAuthCache, setDeviceAuthCacheForTests } from '../middleware/device-auth'
import { issueDeviceToken } from '../services/auth/device-token-kv'
import { restoreRequireProUserModule } from '../test-support/restore-require-pro-user'
import type { Env } from '../types/env'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_ID = '22222222-2222-4222-8222-222222222222'
const ITEM = '33333333-3333-4333-8333-333333333333'
const SHA = 'c'.repeat(64)
const NOW = '2026-12-24T00:00:00.000Z'
const SUB_ID = 'sub_Iuaq622bbmmfOGrVTqdXv'

function createKvMock() {
  const store = new Map<string, string>()
  return {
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
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    WEBSITE_URL: 'https://example.com',
    DODO_PAYMENTS_API_KEY: '',
    AI_USAGE_KV: createKvMock() as unknown as Env['AI_USAGE_KV']
  } as unknown as Env
}

function activeProSubscription() {
  return {
    user_id: USER_ID,
    status: 'active',
    tier: 'pro',
    current_period_start: '2026-08-01T00:00:00.000Z',
    current_period_end: '2099-09-01T00:00:00.000Z',
    provider_subscription_id: SUB_ID,
    verification_status: 'verified',
    last_verified_at: '2026-12-01T00:00:00.000Z'
  }
}

async function seedAuthed(): Promise<{ env: Env; token: string }> {
  const env = createBaseEnv()
  const issued = await issueDeviceToken(env, { userId: USER_ID })
  if (!issued.ok) throw new Error('issueDeviceToken failed')
  spyOn(supabaseAccess, 'getUserSubscription').mockResolvedValue(activeProSubscription() as never)
  return { env, token: issued.deviceToken }
}

function authHeaders(token: string): HeadersInit {
  return {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json'
  }
}

const baseRef = {
  ownerId: USER_ID,
  memoryItemId: ITEM,
  sha256: SHA,
  sourceUrl: 'https://example.com/x.png',
  alt: '',
  width: 10,
  height: 10,
  mimeType: 'image/webp',
  byteSize: 500,
  encodedKind: 'webp' as const,
  isAnimated: false,
  hasAlpha: false,
  originalByteSize: 800,
  originalMimeType: 'image/png',
  updatedAt: NOW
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

describe('POST /api/media/refs/push', () => {
  test('owner_mismatch → 403', async () => {
    const { env, token } = await seedAuthed()
    spyOn(syncMedia, 'upsertMediaRefs')
    const app = createApp()
    const res = await app.request(
      '/api/media/refs/push',
      {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({
          refs: [{ ...baseRef, ownerId: OTHER_ID }]
        })
      },
      env
    )
    expect(res.status).toBe(403)
    expect(((await res.json()) as { error: string }).error).toBe('owner_mismatch')
  })
})

describe('POST /api/media/presign/put', () => {
  test('配额拒绝 → 413 media_quota_exceeded', async () => {
    const { env, token } = await seedAuthed()
    spyOn(syncMedia, 'reserveMediaUploadSlot').mockRejectedValue(new Error('media_quota_exceeded'))
    const app = createApp()
    const res = await app.request(
      '/api/media/presign/put',
      {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({
          sha256: SHA,
          variant: 'web',
          byteSize: 1000,
          checksumSha256Base64: 'abc'
        })
      },
      env
    )
    expect(res.status).toBe(413)
    expect(((await res.json()) as { error: string }).error).toBe('media_quota_exceeded')
  })
})
