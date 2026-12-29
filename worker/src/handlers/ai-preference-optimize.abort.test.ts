/**
 * preference/optimize：abort 后不 commit（与 parse 同口径一类测试）。
 * 不 mock ai-chat-router，避免 Bun mock.module 跨文件污染。
 */
import { afterEach, describe, expect, mock, test } from 'bun:test'

import { mockRequireProUser } from '../test-support/mock-require-pro-user'
import { restoreRequireProUserModule } from '../test-support/restore-require-pro-user'
import type { Env } from '../types/env'

const TEST_USER_ID = '11111111-1111-1111-1111-111111111111'

function createKvMock(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial))
  return {
    store,
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => {
      store.set(key, value)
    }
  }
}

function createBaseEnv(overrides: Record<string, unknown> = {}): Env {
  return {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    WEBSITE_URL: 'https://example.com',
    AI_PROVIDER: 'deepseek',
    CF_AIG_RUN_TOKEN: 'cf-aig-test-token',
    AI_GATEWAY_ACCOUNT_ID: 'acc-test',
    AI_GATEWAY_ID: 'yiveno',
    AI_HOSTED_MODEL: 'deepseek-flash',
    AI_USAGE_KV: createKvMock() as unknown as Env['AI_USAGE_KV'],
    ...overrides
  } as unknown as Env
}

afterEach(async () => {
  await restoreRequireProUserModule()
  mock.restore()
})

describe('handlePreferenceOptimize abort / 不 commit', () => {
  test('request.signal 已 abort → provider_failed 且 KV 未扣（真 abort 守卫）', async () => {
    mock.module('../services/ai/require-pro-user', () => mockRequireProUser(false))

    const { handlePreferenceOptimize } = await import('./ai-preference-optimize')
    const kv = createKvMock()
    const env = createBaseEnv({ AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV'] })
    const abortController = new AbortController()
    abortController.abort()
    const request = new Request('http://localhost/api/ai/preference/optimize', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'I prefer short calm notes', locale: 'en' }),
      signal: abortController.signal
    })

    const response = await handlePreferenceOptimize(request, env, TEST_USER_ID)
    expect(response.status).toBe(502)
    const body = (await response.json()) as { error?: string }
    expect(body.error).toBe('provider_failed')
    expect(kv.store.size).toBe(0)
  })
})
