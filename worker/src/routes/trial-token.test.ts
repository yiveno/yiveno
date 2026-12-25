/**
 * 试用令牌全链：签发 → hosted/embed/quota 计数与耗尽 → 越权拒绝；正式 device 不回归。
 */

import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { createApp } from '../app'
import { clearDeviceAuthCache, setDeviceAuthCacheForTests } from '../middleware/device-auth'
import { issueDeviceToken } from '../services/auth/device-token-kv'
import {
  TRIAL_TOKEN_PREFIX,
  getTrialTokenRecord,
  putInstallTrialIndex,
  putTrialTokenRecord
} from '../services/auth/trial-token-kv'
import {
  HOSTED_SYSTEM_PROMPT_PREFIXES,
  validateHostedSystemPrompt
} from '../services/ai/hosted-system-prompts'
import type { Env } from '../types/env'

function validNluMessages(): Array<{ role: 'system' | 'user'; content: string }> {
  const system = [
    HOSTED_SYSTEM_PROMPT_PREFIXES.nluParse,
    'Output ONLY one JSON object. No markdown, no commentary.',
    '- Do not invent memory ids or database operations. JSON proposal only.'
  ].join('\n')
  expect(validateHostedSystemPrompt('nlu', system)).toBe(true)
  return [
    { role: 'system', content: system },
    { role: 'user', content: 'find that note' }
  ]
}

const INSTALL_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const USER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function createKvMock() {
  const store = new Map<string, string>()
  return {
    store,
    async get(key: string): Promise<string | null> {
      return store.get(key) ?? null
    },
    async put(key: string, value: string, _opts?: { expirationTtl?: number }): Promise<void> {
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

const originalFetch = globalThis.fetch

function installOfflineFetchStub(): void {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (url.includes('challenges.cloudflare.com/turnstile')) {
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    }
    if (url.includes('/rest/v1/') || url.includes('/auth/v1/')) {
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    }
    // DeepSeek / AI Gateway stub
    if (url.includes('chat/completions') || url.includes('deepseek')) {
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'ok' } }],
          model: 'deepseek-flash',
          usage: { total_tokens: 1 }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    }
    return new Response(JSON.stringify({ error: 'stubbed' }), { status: 502 })
  }) as typeof fetch
}

function createEnv(overrides: Record<string, unknown> = {}): Env {
  return {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    WEBSITE_URL: 'https://example.com',
    TURNSTILE_SECRET_KEY: 'secret',
    AI_PROVIDER: 'deepseek',
    CF_AIG_RUN_TOKEN: 'cf-aig-test-token',
    AI_GATEWAY_ACCOUNT_ID: 'acc-test',
    AI_GATEWAY_ID: 'yiveno',
    AI_USAGE_KV: createKvMock(),
    AI: {
      run: async () => ({
        data: [Array.from({ length: 8 }, (_, i) => i * 0.1)]
      })
    },
    ...overrides
  } as unknown as Env
}

describe('trial-token 全链', () => {
  beforeEach(() => {
    setDeviceAuthCacheForTests(new Map())
    installOfflineFetchStub()
  })

  afterEach(() => {
    clearDeviceAuthCache()
    setDeviceAuthCacheForTests(null)
    globalThis.fetch = originalFetch
  })

  test('POST /api/auth/trial-token 签发成功', async () => {
    const app = createApp()
    const env = createEnv()
    const res = await app.request(
      '/api/auth/trial-token',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ installId: INSTALL_ID, turnstileToken: 'cf-tok' })
      },
      env
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      success: boolean
      data: { trialToken: string; hostedLimit: number; embedLimit: number; reused: boolean }
    }
    expect(body.success).toBe(true)
    expect(body.data.trialToken.startsWith(TRIAL_TOKEN_PREFIX)).toBe(true)
    expect(body.data.hostedLimit).toBe(500)
    expect(body.data.embedLimit).toBe(1000)
    expect(body.data.reused).toBe(false)
  })

  test('Turnstile 失败 → 400 captcha_failed', async () => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.includes('turnstile')) {
        return new Response(JSON.stringify({ success: false }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      }
      return new Response('{}', { status: 502 })
    }) as typeof fetch

    const app = createApp()
    const res = await app.request(
      '/api/auth/trial-token',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ installId: INSTALL_ID, turnstileToken: 'bad' })
      },
      createEnv()
    )
    expect(res.status).toBe(400)
    const body = (await res.json()) as { error: string }
    expect(body.error).toBe('captcha_failed')
  })

  test('hosted/quota 接受试用令牌；tier=trial', async () => {
    const env = createEnv()
    const token = `${TRIAL_TOKEN_PREFIX}${'c'.repeat(64)}`
    await putTrialTokenRecord(env, token, {
      installId: INSTALL_ID,
      createdAt: new Date().toISOString(),
      hostedUsed: 2,
      embedUsed: 5
    })
    await putInstallTrialIndex(env, INSTALL_ID, {
      trialToken: token,
      createdAt: new Date().toISOString()
    })

    const app = createApp()
    const res = await app.request(
      '/api/ai/hosted/quota',
      { headers: { authorization: `Bearer ${token}` } },
      env
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as {
      tier: string
      used: number
      limit: number
      embedUsed: number
      embedLimit: number
      monthKey: string
      resetsAt: null
    }
    expect(body.tier).toBe('trial')
    expect(body.used).toBe(2)
    expect(body.limit).toBe(500)
    expect(body.embedUsed).toBe(5)
    expect(body.embedLimit).toBe(1000)
    expect(body.monthKey).toBe('lifetime')
    expect(body.resetsAt).toBeNull()
  })

  test('hosted/complete 计数 + 耗尽 429', async () => {
    const env = createEnv()
    const token = `${TRIAL_TOKEN_PREFIX}${'d'.repeat(64)}`
    await putTrialTokenRecord(env, token, {
      installId: INSTALL_ID,
      createdAt: new Date().toISOString(),
      hostedUsed: 499,
      embedUsed: 0
    })

    const app = createApp()
    const ok = await app.request(
      '/api/ai/hosted/complete',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ taskKind: 'nlu', messages: validNluMessages() })
      },
      env
    )
    expect(ok.status).toBe(200)
    const okBody = (await ok.json()) as { quota: { tier: string; used: number } }
    expect(okBody.quota.tier).toBe('trial')
    expect(okBody.quota.used).toBe(500)
    const record = await getTrialTokenRecord(env, token)
    expect(record?.hostedUsed).toBe(500)

    const denied = await app.request(
      '/api/ai/hosted/complete',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ taskKind: 'nlu', messages: validNluMessages() })
      },
      env
    )
    expect(denied.status).toBe(429)
    const body = (await denied.json()) as { error: string; tier: string }
    expect(body.error).toBe('quota_exceeded')
    expect(body.tier).toBe('trial')
  })

  test('embed 试用计数递增；耗尽 429', async () => {
    const env = createEnv()
    const token = `${TRIAL_TOKEN_PREFIX}${'e'.repeat(64)}`
    await putTrialTokenRecord(env, token, {
      installId: INSTALL_ID,
      createdAt: new Date().toISOString(),
      hostedUsed: 0,
      embedUsed: 0
    })

    const app = createApp()
    const ok = await app.request(
      '/api/ai/embed',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ texts: ['hello world'] })
      },
      env
    )
    expect(ok.status).toBe(200)
    const record = await getTrialTokenRecord(env, token)
    expect(record?.embedUsed).toBe(1)

    await putTrialTokenRecord(env, token, {
      installId: INSTALL_ID,
      createdAt: new Date().toISOString(),
      hostedUsed: 0,
      embedUsed: 1000
    })
    const denied = await app.request(
      '/api/ai/embed',
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ texts: ['again'] })
      },
      env
    )
    expect(denied.status).toBe(429)
    const body = (await denied.json()) as { error: string; tier: string }
    expect(body.error).toBe('quota_exceeded')
    expect(body.tier).toBe('trial')
  })

  test('试用令牌访问 dreaming / devices / mcp 一律 403 trial_token_not_allowed', async () => {
    const env = createEnv()
    const token = `${TRIAL_TOKEN_PREFIX}${'f'.repeat(64)}`
    await putTrialTokenRecord(env, token, {
      installId: INSTALL_ID,
      createdAt: new Date().toISOString(),
      hostedUsed: 0,
      embedUsed: 0
    })
    const app = createApp()
    const auth = { authorization: `Bearer ${token}`, 'content-type': 'application/json' }

    const dreaming = await app.request(
      '/api/ai/dreaming/complete',
      { method: 'POST', headers: auth, body: '{}' },
      env
    )
    expect(dreaming.status).toBe(403)
    expect(((await dreaming.json()) as { error: string }).error).toBe('trial_token_not_allowed')

    const devices = await app.request('/api/auth/devices', { headers: auth }, env)
    expect(devices.status).toBe(403)
    expect(((await devices.json()) as { error: string }).error).toBe('trial_token_not_allowed')

    const mcp = await app.request(
      '/api/account/mcp',
      { method: 'PUT', headers: auth, body: JSON.stringify({ enabled: true }) },
      env
    )
    expect(mcp.status).toBe(403)
    expect(((await mcp.json()) as { error: string }).error).toBe('trial_token_not_allowed')

    const sync = await app.request('/api/memory/sync/status', { headers: auth }, env)
    expect(sync.status).toBe(403)
    expect(((await sync.json()) as { error: string }).error).toBe('trial_token_not_allowed')
  })

  test('正式 device token 调 hosted/quota 不回归', async () => {
    const env = createEnv()
    const issued = await issueDeviceToken(env, { userId: USER_ID })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    const app = createApp()
    const res = await app.request(
      '/api/ai/hosted/quota',
      { headers: { authorization: `Bearer ${issued.deviceToken}` } },
      env
    )
    expect(res.status).toBe(200)
    const body = (await res.json()) as { tier: string }
    expect(body.tier).toBe('free')
  })
})
