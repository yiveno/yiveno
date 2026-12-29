/**
 * Dreaming Provider 出口 max_tokens：8 源自适应 3000 须透传，不被全局 1024 钳回。
 */

import { afterEach, describe, expect, mock, test } from 'bun:test'

import { mockRequireProUser } from '../test-support/mock-require-pro-user'
import { restoreRequireProUserModule } from '../test-support/restore-require-pro-user'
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

function createEnv(overrides: Record<string, unknown> = {}): Env {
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

function makeEightSources(): Array<{
  id: string
  type: 'text_excerpt'
  text: string
}> {
  return Array.from({ length: 8 }, (_, index) => ({
    id: `11111111-1111-4111-8111-${String(index).padStart(12, '0')}`,
    type: 'text_excerpt' as const,
    text: `Source ${index + 1} excerpt body for dreaming compile coverage.`
  }))
}

async function importDreamingHandlerAsPro() {
  mock.module('../services/ai/require-pro-user', () => mockRequireProUser(true))
  return import('./ai-dreaming')
}

describe('handleDreamingComplete max_tokens 透传', () => {
  afterEach(async () => {
    // mock.module(Pro=true) 必须用例级收回，否则污染 MCP 非 Pro 等门禁用例
    await restoreRequireProUserModule()
  })

  test('8 源 → 上游 fetch 请求体 max_tokens === 3000', async () => {
    const { handleDreamingComplete } = await importDreamingHandlerAsPro()
    const sources = makeEightSources()
    const llmPayload = {
      results: sources.map(source => ({
        sourceId: source.id,
        propositions: [
          {
            text: `Proposition from ${source.id.slice(-4)}.`,
            sourceQuote: 'excerpt body'
          }
        ]
      }))
    }

    const fetchMock = mock(async (_input: RequestInfo | URL, init?: RequestInit) => {
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(llmPayload) }, finish_reason: 'stop' }],
          usage: { total_tokens: 42, prompt_tokens: 20, completion_tokens: 22 }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    })
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      const response = await handleDreamingComplete(
        new Request('http://localhost/api/ai/dreaming/complete', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sources })
        }),
        createEnv(),
        'dream-max-tokens-user'
      )

      expect(response.status).toBe(200)
      expect(fetchMock).toHaveBeenCalled()
      const firstCall = fetchMock.mock.calls[0] as Parameters<typeof fetch> | undefined
      const requestBody = JSON.parse(String(firstCall?.[1]?.body)) as { max_tokens?: number }
      expect(requestBody.max_tokens).toBe(3000)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
