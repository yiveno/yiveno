import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { createApp } from '../app'
import type { Env } from '../types/env'
import { clearDeviceAuthCache } from '../middleware/device-auth'

const baseEnv = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
  WEBSITE_URL: 'https://example.com'
} as Env

const originalFetch = globalThis.fetch

beforeEach(() => {
  globalThis.fetch = originalFetch
})

afterEach(() => {
  globalThis.fetch = originalFetch
  clearDeviceAuthCache()
})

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

describe('auth routes', () => {
  test('POST /api/auth/extension-session → 410 Gone（改走 device-register）', async () => {
    const app = createApp()
    const response = await app.request('/api/auth/extension-session', { method: 'POST' }, baseEnv)
    expect(response.status).toBe(410)
    const data = (await response.json()) as { error: string }
    expect(data.error).toBe('gone')
  })

  test('POST /api/auth/extension-uninstall-revoke 缺 token → 400', async () => {
    const app = createApp()
    const response = await app.request(
      '/api/auth/extension-uninstall-revoke',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({})
      },
      baseEnv
    )
    expect(response.status).toBe(400)
    const data = (await response.json()) as { error: string }
    expect(data.error).toBe('empty_token')
  })

  test('POST /api/auth/extension-uninstall-revoke 未知 token → 404', async () => {
    const app = createApp()
    const response = await app.request(
      '/api/auth/extension-uninstall-revoke',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token: 'a'.repeat(64) })
      },
      {
        ...baseEnv,
        AI_USAGE_KV: {
          get: async () => null,
          put: async () => undefined,
          delete: async () => undefined
        }
      } as unknown as Env
    )
    expect(response.status).toBe(404)
    const data = (await response.json()) as { error: string }
    expect(data.error).toBe('invalid_token')
  })

  test('遗留 OAuth 与 admin 端点已退役 → 404', async () => {
    const app = createApp()
    for (const path of [
      '/api/auth/providers',
      '/api/auth/start',
      '/api/auth/callback',
      '/api/admin/env/check'
    ]) {
      const response = await app.request(path, {}, baseEnv)
      expect(response.status).toBe(404)
    }
  })
})
