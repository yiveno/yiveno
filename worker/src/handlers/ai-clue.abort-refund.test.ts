/**
 * ai-clue：abort 后不继续扣费；预扣失败退还。
 */
import { afterEach, describe, expect, mock, test } from 'bun:test'

import type { Env } from '../types/env'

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

function createBaseEnv(kv: ReturnType<typeof createKvMock>): Env {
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
    AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV']
  } as unknown as Env
}

describe('handleClueComplete abort / 预扣退还', () => {
  afterEach(() => {
    mock.restore()
  })

  test('request.signal 已 abort → 500 且 KV 预扣已退还', async () => {
    const kv = createKvMock()
    const abortController = new AbortController()
    abortController.abort()

    const { handleClueComplete } = await import('./ai-clue')
    const response = await handleClueComplete(
      new Request('http://localhost/api/ai/clue/complete', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'cf-connecting-ip': '203.0.113.9'
        },
        body: JSON.stringify({ prompt: 'hello abort' }),
        signal: abortController.signal
      }),
      createBaseEnv(kv)
    )

    expect(response.status).toBe(500)
    const body = (await response.json()) as { error?: string }
    expect(body.error).toBe('clue_complete_failed')

    // 预扣后失败须退还：used 回到 0
    const day = new Date().toISOString().slice(0, 10)
    const key = `clue_ai:203.0.113.9:${day}`
    const usedRaw = await kv.get(key)
    expect(usedRaw === null || usedRaw === '0').toBe(true)
  })

  test('上游失败 → 预扣退还（配额不扣）', async () => {
    const kv = createKvMock()
    const fetchMock = mock(async () => {
      throw new Error('upstream_down')
    })
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      const { handleClueComplete } = await import('./ai-clue')
      const response = await handleClueComplete(
        new Request('http://localhost/api/ai/clue/complete', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'cf-connecting-ip': '203.0.113.10'
          },
          body: JSON.stringify({ prompt: 'hello fail' })
        }),
        createBaseEnv(kv)
      )
      expect(response.status).toBe(500)
      const day = new Date().toISOString().slice(0, 10)
      const key = `clue_ai:203.0.113.10:${day}`
      const usedRaw = await kv.get(key)
      expect(usedRaw === null || usedRaw === '0').toBe(true)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
