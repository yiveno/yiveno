/**
 * asset 通道路由：Pro 门禁、owner_mismatch、status 故障隔离、墓碑往返。
 */

import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'

import { createApp } from '../app'
import * as memoryItems from '../data-access/memory-items'
import * as supabaseAccess from '../data-access/supabase'
import * as syncAssets from '../data-access/sync-assets'
import { clearDeviceAuthCache, setDeviceAuthCacheForTests } from '../middleware/device-auth'
import { issueDeviceToken } from '../services/auth/device-token-kv'
import { restoreRequireProUserModule } from '../test-support/restore-require-pro-user'
import type { Env } from '../types/env'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_ID = '22222222-2222-4222-8222-222222222222'
const PREF_ID = '33333333-3333-4333-8333-333333333333'
const NOW = '2026-12-16T00:00:00.000Z'
const SUB_ID = 'sub_Iuaq622bbmmfOGrVTqdXv'
const originalFetch = globalThis.fetch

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

function createBaseEnv(overrides: Record<string, unknown> = {}): Env {
  return {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    WEBSITE_URL: 'https://example.com',
    // 空串 → isActiveProUser 仅走投影，不调 Dodo
    DODO_PAYMENTS_API_KEY: '',
    AI_USAGE_KV: createKvMock() as unknown as Env['AI_USAGE_KV'],
    ...overrides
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

async function seedAuthed(isPro: boolean): Promise<{ env: Env; token: string }> {
  const env = createBaseEnv()
  const issued = await issueDeviceToken(env, { userId: USER_ID })
  expect(issued.ok).toBe(true)
  if (!issued.ok) throw new Error('issueDeviceToken failed')

  spyOn(supabaseAccess, 'getUserSubscription').mockResolvedValue(
    (isPro ? activeProSubscription() : null) as never
  )

  return { env, token: issued.deviceToken }
}

function authHeaders(token: string): HeadersInit {
  return {
    authorization: `Bearer ${token}`,
    'content-type': 'application/json'
  }
}

const alivePref = {
  id: PREF_ID,
  ownerId: USER_ID,
  text: 'prefer short',
  source: 'manual',
  createdAt: NOW,
  updatedAt: NOW
}

const tombstonePref = {
  ...alivePref,
  text: null as string | null,
  deletedAt: NOW
}

const tombstoneNote = {
  ownerId: USER_ID,
  urlKey: 'https://example.com/a',
  url: 'https://example.com/a',
  note: null as string | null,
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: NOW
}

beforeEach(async () => {
  globalThis.fetch = originalFetch
  clearDeviceAuthCache()
  setDeviceAuthCacheForTests(null)
  await restoreRequireProUserModule()
})

afterEach(async () => {
  globalThis.fetch = originalFetch
  clearDeviceAuthCache()
  setDeviceAuthCacheForTests(null)
  mock.restore()
  await restoreRequireProUserModule()
})

describe('POST /api/memory/sync/assets/push', () => {
  test('非 Pro → 403 pro_required', async () => {
    const { env, token } = await seedAuthed(false)
    const upsertSpy = spyOn(syncAssets, 'upsertSyncAssets').mockResolvedValue({
      writtenPreferences: 0,
      writtenBookmarkNotes: 0,
      writtenNoteEntries: 0,
      rejectedPurgedCount: 0
    })
    const app = createApp()
    const res = await app.request(
      '/api/memory/sync/assets/push',
      {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ preference: alivePref })
      },
      env
    )
    expect(res.status).toBe(403)
    expect(((await res.json()) as { error: string }).error).toBe('pro_required')
    expect(upsertSpy).not.toHaveBeenCalled()
  })

  test('owner_mismatch 整批拒绝且零写入', async () => {
    const { env, token } = await seedAuthed(true)
    const upsertSpy = spyOn(syncAssets, 'upsertSyncAssets').mockResolvedValue({
      writtenPreferences: 1,
      writtenBookmarkNotes: 0,
      writtenNoteEntries: 0,
      rejectedPurgedCount: 0
    })
    const app = createApp()
    const res = await app.request(
      '/api/memory/sync/assets/push',
      {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({
          preference: { ...alivePref, ownerId: OTHER_ID }
        })
      },
      env
    )
    expect(res.status).toBe(403)
    expect(((await res.json()) as { error: string }).error).toBe('owner_mismatch')
    expect(upsertSpy).not.toHaveBeenCalled()
  })

  test('混合批：合法 preference + 跨 owner 附注 → owner_mismatch 整批拒绝零写入', async () => {
    const { env, token } = await seedAuthed(true)
    const upsertSpy = spyOn(syncAssets, 'upsertSyncAssets').mockResolvedValue({
      writtenPreferences: 1,
      writtenBookmarkNotes: 1,
      writtenNoteEntries: 0,
      rejectedPurgedCount: 0
    })
    const app = createApp()
    const res = await app.request(
      '/api/memory/sync/assets/push',
      {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({
          preference: alivePref,
          bookmarkNotes: [
            {
              ownerId: OTHER_ID,
              urlKey: 'https://example.com/x',
              url: 'https://example.com/x',
              note: 'cross-owner',
              createdAt: NOW,
              updatedAt: NOW
            }
          ]
        })
      },
      env
    )
    expect(res.status).toBe(403)
    expect(((await res.json()) as { error: string }).error).toBe('owner_mismatch')
    expect(upsertSpy).not.toHaveBeenCalled()
  })

  test('空批 → 400 invalid_payload', async () => {
    const { env, token } = await seedAuthed(true)
    const upsertSpy = spyOn(syncAssets, 'upsertSyncAssets').mockResolvedValue({
      writtenPreferences: 0,
      writtenBookmarkNotes: 0,
      writtenNoteEntries: 0,
      rejectedPurgedCount: 0
    })
    const app = createApp()
    const res = await app.request(
      '/api/memory/sync/assets/push',
      {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({})
      },
      env
    )
    expect(res.status).toBe(400)
    expect(((await res.json()) as { error: string }).error).toBe('invalid_payload')
    expect(upsertSpy).not.toHaveBeenCalled()
  })

  test('bookmarkNotes 超 2000 → 400 invalid_payload', async () => {
    const { env, token } = await seedAuthed(true)
    const upsertSpy = spyOn(syncAssets, 'upsertSyncAssets').mockResolvedValue({
      writtenPreferences: 0,
      writtenBookmarkNotes: 0,
      writtenNoteEntries: 0,
      rejectedPurgedCount: 0
    })
    const notes = Array.from({ length: 2001 }, (_, i) => ({
      ownerId: USER_ID,
      urlKey: `https://example.com/${i}`,
      url: `https://example.com/${i}`,
      note: `n${i}`,
      createdAt: NOW,
      updatedAt: NOW
    }))
    const app = createApp()
    const res = await app.request(
      '/api/memory/sync/assets/push',
      {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({ bookmarkNotes: notes })
      },
      env
    )
    expect(res.status).toBe(400)
    expect(((await res.json()) as { error: string }).error).toBe('invalid_payload')
    expect(upsertSpy).not.toHaveBeenCalled()
  })

  test('存活行 text/note 为 null → 400 invalid_payload', async () => {
    const { env, token } = await seedAuthed(true)
    const upsertSpy = spyOn(syncAssets, 'upsertSyncAssets').mockResolvedValue({
      writtenPreferences: 0,
      writtenBookmarkNotes: 0,
      writtenNoteEntries: 0,
      rejectedPurgedCount: 0
    })
    const app = createApp()
    const prefRes = await app.request(
      '/api/memory/sync/assets/push',
      {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({
          preference: { ...alivePref, text: null }
        })
      },
      env
    )
    expect(prefRes.status).toBe(400)
    expect(((await prefRes.json()) as { error: string }).error).toBe('invalid_payload')

    const noteRes = await app.request(
      '/api/memory/sync/assets/push',
      {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({
          bookmarkNotes: [
            {
              ownerId: USER_ID,
              urlKey: 'https://example.com/a',
              url: 'https://example.com/a',
              note: null,
              createdAt: NOW,
              updatedAt: NOW
            }
          ]
        })
      },
      env
    )
    expect(noteRes.status).toBe(400)
    expect(((await noteRes.json()) as { error: string }).error).toBe('invalid_payload')
    expect(upsertSpy).not.toHaveBeenCalled()
  })

  test('墓碑行 push 后 pull 原样往返', async () => {
    const { env, token } = await seedAuthed(true)
    let storedPref: typeof tombstonePref | null = null
    let storedNotes: Array<typeof tombstoneNote> = []
    spyOn(syncAssets, 'upsertSyncAssets').mockImplementation(async (_env, input) => {
      if (input.preference) storedPref = input.preference as typeof tombstonePref
      storedNotes = (input.bookmarkNotes ?? []) as Array<typeof tombstoneNote>
      return {
        writtenPreferences: input.preference ? 1 : 0,
        writtenBookmarkNotes: storedNotes.length,
        writtenNoteEntries: 0,
        rejectedPurgedCount: 0
      }
    })
    spyOn(syncAssets, 'pullSyncAssets').mockImplementation(async () => ({
      preference: storedPref,
      bookmarkNotes: storedNotes,
      noteEntries: []
    }))

    const app = createApp()
    const pushRes = await app.request(
      '/api/memory/sync/assets/push',
      {
        method: 'POST',
        headers: authHeaders(token),
        body: JSON.stringify({
          preference: tombstonePref,
          bookmarkNotes: [tombstoneNote]
        })
      },
      env
    )
    expect(pushRes.status).toBe(200)
    const pushBody = (await pushRes.json()) as {
      data: {
        written: {
          writtenPreferences: number
          writtenBookmarkNotes: number
          writtenNoteEntries: number
          rejectedPurgedCount: number
        }
      }
    }
    expect(pushBody.data.written).toEqual({
      writtenPreferences: 1,
      writtenBookmarkNotes: 1,
      writtenNoteEntries: 0,
      rejectedPurgedCount: 0
    })

    const pullRes = await app.request(
      '/api/memory/sync/assets/pull',
      {
        method: 'POST',
        headers: authHeaders(token),
        body: '{}'
      },
      env
    )
    expect(pullRes.status).toBe(200)
    const pullBody = (await pullRes.json()) as {
      data: { preference: typeof tombstonePref; bookmarkNotes: Array<typeof tombstoneNote> }
    }
    expect(pullBody.data.preference).toMatchObject({
      text: null,
      deletedAt: NOW
    })
    expect(pullBody.data.bookmarkNotes[0]).toMatchObject({
      note: null,
      deletedAt: NOW
    })
  })
})

describe('POST /api/memory/sync/assets/pull', () => {
  test('非 Pro → 403', async () => {
    const { env, token } = await seedAuthed(false)
    const pullSpy = spyOn(syncAssets, 'pullSyncAssets').mockResolvedValue({
      preference: null,
      bookmarkNotes: [],
      noteEntries: []
    })
    const app = createApp()
    const res = await app.request(
      '/api/memory/sync/assets/pull',
      { method: 'POST', headers: authHeaders(token), body: '{}' },
      env
    )
    expect(res.status).toBe(403)
    expect(pullSpy).not.toHaveBeenCalled()
  })

  test('超上限 → 413 asset_pull_limit_exceeded', async () => {
    const { env, token } = await seedAuthed(true)
    spyOn(syncAssets, 'pullSyncAssets').mockRejectedValue(new Error('asset_pull_limit_exceeded'))
    const app = createApp()
    const res = await app.request(
      '/api/memory/sync/assets/pull',
      { method: 'POST', headers: authHeaders(token), body: '{}' },
      env
    )
    expect(res.status).toBe(413)
    expect(((await res.json()) as { error: string }).error).toBe('asset_pull_limit_exceeded')
  })
})

describe('GET /api/memory/sync/status assets', () => {
  test('asset 查询失败 → assets=null 且摘录字段正常', async () => {
    const { env, token } = await seedAuthed(true)
    spyOn(memoryItems, 'getMemorySyncStatus').mockResolvedValue({
      remoteCount: 7,
      latestUpdatedAt: NOW
    })
    spyOn(syncAssets, 'getSyncAssetStatus').mockRejectedValue(new Error('asset_status_failed'))
    const app = createApp()
    const res = await app.request(
      '/api/memory/sync/status',
      { headers: { authorization: `Bearer ${token}` } },
      env
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      data: { remoteCount: number; assets: null }
    }
    expect(body.data.remoteCount).toBe(7)
    expect(body.data.assets).toBeNull()
  })

  test('空表 → assets 计数真实 0', async () => {
    const { env, token } = await seedAuthed(true)
    spyOn(memoryItems, 'getMemorySyncStatus').mockResolvedValue({
      remoteCount: 0,
      latestUpdatedAt: null
    })
    spyOn(syncAssets, 'getSyncAssetStatus').mockResolvedValue({
      preferenceCount: 0,
      bookmarkNoteCount: 0,
      noteEntryCount: 0,
      latestAssetUpdatedAt: null,
      mediaUsedBytes: 0,
      mediaQuotaBytes: 2 * 1024 * 1024 * 1024,
      mediaBlobCount: 0
    })
    const app = createApp()
    const res = await app.request(
      '/api/memory/sync/status',
      { headers: { authorization: `Bearer ${token}` } },
      env
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      data: {
        assets: {
          preferenceCount: number
          bookmarkNoteCount: number
          noteEntryCount: number
          latestAssetUpdatedAt: null
          mediaUsedBytes: number
          mediaQuotaBytes: number
          mediaBlobCount: number
        }
      }
    }
    expect(body.data.assets).toEqual({
      preferenceCount: 0,
      bookmarkNoteCount: 0,
      noteEntryCount: 0,
      latestAssetUpdatedAt: null,
      mediaUsedBytes: 0,
      mediaQuotaBytes: 2 * 1024 * 1024 * 1024,
      mediaBlobCount: 0
    })
  })
})

describe('delete-all / delete-account 覆盖 asset', () => {
  test('delete-all 返回 deletedPreferences / deletedBookmarkNotes', async () => {
    const { env, token } = await seedAuthed(true)
    spyOn(memoryItems, 'deleteAllCloudMemoryForOwner').mockResolvedValue({
      deletedItems: 2,
      deletedBackups: 1,
      deletedPreferences: 1,
      deletedBookmarkNotes: 3,
      deletedNoteEntries: 0,
      deletedMediaRefs: 0,
      deletedMediaBlobs: 0,
      deletedMediaR2Objects: 0
    })
    const app = createApp()
    const res = await app.request(
      '/api/memory/sync/delete-all',
      { method: 'POST', headers: authHeaders(token), body: '{}' },
      env
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      data: {
        deletedPreferences: number
        deletedBookmarkNotes: number
      }
    }
    expect(body.data.deletedPreferences).toBe(1)
    expect(body.data.deletedBookmarkNotes).toBe(3)
  })
})
