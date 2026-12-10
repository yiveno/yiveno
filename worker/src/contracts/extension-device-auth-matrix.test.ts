/**
 * 扩展 device token 鉴权矩阵契约：声明表 ↔ 路由中间件字面；
 * 正式 device token 不得因中间件错配得 401；匿名在 forbid_403 端点得 403。
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { beforeEach, describe, expect, test } from 'bun:test'

import { createApp } from '../app'
import {
  EXTENSION_DEVICE_AUTH_MATRIX,
  type ExtensionDeviceAuthEndpoint
} from './extension-device-auth-matrix'
import { clearDeviceAuthCache, setDeviceAuthCacheForTests } from '../middleware/device-auth'
import { issueDeviceToken } from '../services/auth/device-token-kv'
import type { Env } from '../types/env'

const SRC_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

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

function createBaseEnv(overrides: Record<string, unknown> = {}): Env {
  return {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    WEBSITE_URL: 'https://example.com',
    AI_USAGE_KV: createKvMock(),
    ...overrides
  } as unknown as Env
}

function routeSource(endpoint: ExtensionDeviceAuthEndpoint): string {
  return readFileSync(join(SRC_ROOT, endpoint.routeFile), 'utf8')
}

describe('EXTENSION_DEVICE_AUTH_MATRIX ↔ 路由中间件', () => {
  test('声明表每条：路由源含期望中间件；forbid_403 须出现 rejectIfAnonymous 或 anonymous_not_allowed', () => {
    for (const endpoint of EXTENSION_DEVICE_AUTH_MATRIX) {
      const source = routeSource(endpoint)
      const rel = endpoint.routePathLiteral
      // 粗检：相对路径字面出现在同文件（避免声明指向已删路由）
      expect(source.includes(`'${rel}'`) || source.includes(`"${rel}"`)).toBe(true)

      if (endpoint.middlewareLiteral === 'none') {
        // 公开/降级路由：声明该相对路径的注册行不得挂 device/supabase 中间件
        const pathLine = source
          .split('\n')
          .find(line => line.includes(`'${rel}'`) || line.includes(`"${rel}"`))
        expect(pathLine).toBeTruthy()
        expect(pathLine).not.toContain('deviceAuth')
        expect(pathLine).not.toContain('supabaseAuth')
        continue
      }
      expect(source).toContain(endpoint.middlewareLiteral)

      if (endpoint.anonymous === 'forbid_403') {
        const rejectSource = endpoint.anonymousRejectFile
          ? readFileSync(join(SRC_ROOT, endpoint.anonymousRejectFile), 'utf8')
          : source
        const hasReject =
          rejectSource.includes('rejectIfAnonymous') ||
          rejectSource.includes('anonymous_not_allowed')
        expect(hasReject).toBe(true)
      }
    }
  })

  test('account mcp/delete 与 research 不得仅挂 supabaseAuth（防回归）', () => {
    const account = readFileSync(join(SRC_ROOT, 'routes/account.ts'), 'utf8')
    expect(account).not.toMatch(/accountRouter\.put\(\s*['"]\/mcp['"].*supabaseAuth\(/s)
    expect(account).not.toMatch(/accountRouter\.post\(\s*['"]\/delete['"].*supabaseAuth\(/s)
    expect(account).toContain("accountRouter.put('/mcp', deviceAuthOrSupabaseAuth()")
    expect(account).toContain("accountRouter.post('/delete', deviceAuthOrSupabaseAuth()")

    const research = readFileSync(join(SRC_ROOT, 'routes/research.ts'), 'utf8')
    expect(research).not.toMatch(/researchRouter\.use\(\s*['"]\*['"]\s*,\s*supabaseAuth\(/)
    expect(research).toContain("researchRouter.use('*', deviceAuthOrSupabaseAuth())")
    expect(research).toContain('rejectIfAnonymous')
  })
})

describe('扩展 device token 运行时：正式不 401 / 匿名 403', () => {
  beforeEach(() => {
    clearDeviceAuthCache()
    setDeviceAuthCacheForTests(null)
  })

  test('正式 device token：PUT /api/account/mcp 不因中间件 401', async () => {
    const kv = createKvMock()
    const env = createBaseEnv({ AI_USAGE_KV: kv })
    const issued = await issueDeviceToken(env, {
      userId: '11111111-1111-4111-8111-111111111111',
      isAnonymous: false
    })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    const app = createApp()
    const response = await app.request(
      '/api/account/mcp',
      {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${issued.deviceToken}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ enabled: true })
      },
      env
    )
    // 双栈已接：不得 401 invalid_token；业务可 200/503
    expect(response.status).not.toBe(401)
    expect([200, 503]).toContain(response.status)
  })

  test('匿名 device token：PUT /api/account/mcp → 403 anonymous_not_allowed', async () => {
    const kv = createKvMock()
    const env = createBaseEnv({ AI_USAGE_KV: kv })
    const issued = await issueDeviceToken(env, {
      userId: '22222222-2222-4222-8222-222222222222',
      isAnonymous: true
    })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    const app = createApp()
    const response = await app.request(
      '/api/account/mcp',
      {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${issued.deviceToken}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ enabled: true })
      },
      env
    )
    expect(response.status).toBe(403)
    const body = (await response.json()) as { error?: string }
    expect(body.error).toBe('anonymous_not_allowed')
  })

  test('匿名 device token：POST /api/account/delete → 403 anonymous_not_allowed', async () => {
    const kv = createKvMock()
    const env = createBaseEnv({ AI_USAGE_KV: kv })
    const issued = await issueDeviceToken(env, {
      userId: '33333333-3333-4333-8333-333333333333',
      isAnonymous: true
    })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    const app = createApp()
    const response = await app.request(
      '/api/account/delete',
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
    expect(response.status).toBe(403)
    const body = (await response.json()) as { error?: string }
    expect(body.error).toBe('anonymous_not_allowed')
  })

  test('正式 device token：POST /api/research/sketch 不因中间件 401', async () => {
    const kv = createKvMock()
    const env = createBaseEnv({ AI_USAGE_KV: kv })
    const issued = await issueDeviceToken(env, {
      userId: '44444444-4444-4444-8444-444444444444',
      isAnonymous: false
    })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    const app = createApp()
    const response = await app.request(
      '/api/research/sketch',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${issued.deviceToken}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ bad: true })
      },
      env
    )
    expect(response.status).not.toBe(401)
    // body 非法 → 400；鉴权已过
    expect(response.status).toBe(400)
  })

  test('匿名 device token：DELETE /api/research/sketch → 403 anonymous_not_allowed', async () => {
    const kv = createKvMock()
    const env = createBaseEnv({ AI_USAGE_KV: kv })
    const issued = await issueDeviceToken(env, {
      userId: '55555555-5555-4555-8555-555555555555',
      isAnonymous: true
    })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    const app = createApp()
    const response = await app.request(
      '/api/research/sketch',
      {
        method: 'DELETE',
        headers: { authorization: `Bearer ${issued.deviceToken}` }
      },
      env
    )
    expect(response.status).toBe(403)
    const body = (await response.json()) as { error?: string }
    expect(body.error).toBe('anonymous_not_allowed')
  })
})
