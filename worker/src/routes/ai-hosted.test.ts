import { afterEach, describe, expect, test, mock } from 'bun:test'
import { createApp } from '../app'
import { mockRequireProUser } from '../test-support/mock-require-pro-user'
import { restoreRequireProUserModule } from '../test-support/restore-require-pro-user'
import type { Env } from '../types/env'
import {
  HOSTED_SYSTEM_PROMPT_PREFIXES,
  validateHostedSystemPrompt
} from '../services/ai/hosted-system-prompts'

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

async function importHostedHandlersAsPro() {
  mock.module('../services/ai/require-pro-user', () => mockRequireProUser(true))
  return import('../handlers/ai-hosted')
}

/** 构造可通过指纹校验的最小合法 [system, user]（锚行来自 hosted-system-prompts）。 */
function validMessages(
  kind:
    | 'nlu'
    | 'framing_nlg'
    | 'follow_up_nlg'
    | 'narrow_polish'
    | 'portrait_narrative'
    | 'portrait_cluster'
    | 'llm_adjudicate',
  userContent = 'find that note'
): Array<{ role: 'system' | 'user'; content: string }> {
  let system: string
  switch (kind) {
    case 'nlu':
      system = [
        HOSTED_SYSTEM_PROMPT_PREFIXES.nluParse,
        'Output ONLY one JSON object. No markdown, no commentary.',
        '- Do not invent memory ids or database operations. JSON proposal only.'
      ].join('\n')
      break
    case 'framing_nlg':
      system = [
        HOSTED_SYSTEM_PROMPT_PREFIXES.framing_nlg,
        'Return ONLY JSON:',
        '- empty array for top_pick. label matches reply language; value MUST be stable English phrases.'
      ].join('\n')
      break
    case 'follow_up_nlg':
      system = [
        HOSTED_SYSTEM_PROMPT_PREFIXES.follow_up_nlg,
        'Return ONLY a JSON object:',
        '- Never invent memory items, titles, URLs, or facts not in weakCandidateTitles / context.'
      ].join('\n')
      break
    case 'narrow_polish':
      system = [
        HOSTED_SYSTEM_PROMPT_PREFIXES.narrow_polish,
        'Return ONLY a JSON object:',
        '- Forbidden: inventing new words, synonyms, themes, extra tokens, or swapping to a different selected word.'
      ].join('\n')
      break
    case 'portrait_narrative':
      system = [
        HOSTED_SYSTEM_PROMPT_PREFIXES.portrait_narrative,
        '- Use ONLY the given content points. Do not invent, infer, or complete any preference or fact not listed.',
        '- Output plain text as one paragraph. No markdown.'
      ].join('\n')
      break
    case 'portrait_cluster':
      system = [
        HOSTED_SYSTEM_PROMPT_PREFIXES.portrait_cluster,
        '- Every input item must appear in exactly one cluster. No omissions, no duplicates, no invented items.',
        '- Output ONLY one JSON object. No markdown, no commentary.'
      ].join('\n')
      break
    case 'llm_adjudicate':
      system = [
        HOSTED_SYSTEM_PROMPT_PREFIXES.llm_adjudicate,
        'Output ONE JSON object only (no markdown fences) with this shape:',
        '- found if any candidate is strong; weak_only if none strong but at least one weak;'
      ].join('\n')
      break
  }
  expect(validateHostedSystemPrompt(kind, system)).toBe(true)
  return [
    { role: 'system', content: system },
    { role: 'user', content: userContent }
  ]
}

describe('hosted ai routes', () => {
  afterEach(async () => {
    // importHostedHandlersAsPro / 非 Pro 分支的 mock.module 必须收回
    await restoreRequireProUserModule()
  })

  test('GET /api/ai/hosted/quota rejects missing authorization', async () => {
    const app = createApp()
    const response = await app.request('/api/ai/hosted/quota', {}, createBaseEnv())

    expect(response.status).toBe(401)
  })

  test('handleHostedComplete rejects bare prompt → missing_messages', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()

    const response = await handleHostedComplete(
      new Request('http://localhost/api/ai/hosted/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ prompt: '整理书签' })
      }),
      createBaseEnv(),
      TEST_USER_ID
    )

    expect(response.status).toBe(400)
    const data = (await response.json()) as { error: string }
    expect(data.error).toBe('missing_messages')
  })

  test('handleHostedComplete rejects empty body → missing_messages', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()

    const response = await handleHostedComplete(
      new Request('http://localhost/api/ai/hosted/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({})
      }),
      createBaseEnv(),
      TEST_USER_ID
    )

    expect(response.status).toBe(400)
    const data = (await response.json()) as { error: string }
    expect(data.error).toBe('missing_messages')
  })

  test('handleHostedComplete rejects assistant role → invalid_messages', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()
    const response = await handleHostedComplete(
      new Request('http://localhost/api/ai/hosted/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          messages: [
            { role: 'system', content: HOSTED_SYSTEM_PROMPT_PREFIXES.nluParse },
            { role: 'assistant', content: 'hi' }
          ]
        })
      }),
      createBaseEnv(),
      TEST_USER_ID
    )
    expect(response.status).toBe(400)
    const data = (await response.json()) as { error: string }
    expect(data.error).toBe('invalid_messages')
  })

  test('handleHostedComplete rejects unknown system → invalid_system_prompt', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()
    const response = await handleHostedComplete(
      new Request('http://localhost/api/ai/hosted/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          messages: [
            { role: 'system', content: 'you are a helpful assistant' },
            { role: 'user', content: 'hi' }
          ]
        })
      }),
      createBaseEnv(),
      TEST_USER_ID
    )
    expect(response.status).toBe(400)
    const data = (await response.json()) as { error: string }
    expect(data.error).toBe('invalid_system_prompt')
  })

  test('handleHostedComplete rejects non-hosted taskKind → invalid_task_kind', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()
    const response = await handleHostedComplete(
      new Request('http://localhost/api/ai/hosted/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          taskKind: 'enrichment',
          messages: validMessages('nlu')
        })
      }),
      createBaseEnv(),
      TEST_USER_ID
    )
    expect(response.status).toBe(400)
    const data = (await response.json()) as { error: string }
    expect(data.error).toBe('invalid_task_kind')
  })

  test('handleHostedComplete accepts portrait_narrative with valid fingerprint', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()
    const kv = createKvMock()
    const fetchMock = mock(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '你喜欢 github.com。' } }],
            usage: { prompt_tokens: 20, completion_tokens: 8, total_tokens: 28 }
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    )
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch
    try {
      const response = await handleHostedComplete(
        new Request('http://localhost/api/ai/hosted/complete', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            taskKind: 'portrait_narrative',
            messages: validMessages('portrait_narrative', 'content points…')
          })
        }),
        createBaseEnv({ AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV'] }),
        TEST_USER_ID
      )
      expect(response.status).toBe(200)
      const data = (await response.json()) as { taskKind: string; text: string }
      expect(data.taskKind).toBe('portrait_narrative')
      expect(data.text).toContain('github.com')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('handleHostedComplete rejects portrait_narrative bad fingerprint → invalid_system_prompt', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()
    const response = await handleHostedComplete(
      new Request('http://localhost/api/ai/hosted/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          taskKind: 'portrait_narrative',
          messages: [
            { role: 'system', content: 'wrong portrait system prompt' },
            { role: 'user', content: 'hi' }
          ]
        })
      }),
      createBaseEnv(),
      TEST_USER_ID
    )
    expect(response.status).toBe(400)
    const data = (await response.json()) as { error: string }
    expect(data.error).toBe('invalid_system_prompt')
  })

  test('handleHostedComplete accepts portrait_cluster with valid fingerprint', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()
    const kv = createKvMock()
    const fetchMock = mock(
      async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    clusters: [{ label: 'fruit', items: ['apple', 'pear'] }]
                  })
                }
              }
            ],
            usage: { prompt_tokens: 20, completion_tokens: 8, total_tokens: 28 }
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    )
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch
    try {
      const response = await handleHostedComplete(
        new Request('http://localhost/api/ai/hosted/complete', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            taskKind: 'portrait_cluster',
            messages: validMessages('portrait_cluster', '["apple","pear"]')
          })
        }),
        createBaseEnv({ AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV'] }),
        TEST_USER_ID
      )
      expect(response.status).toBe(200)
      const data = (await response.json()) as { taskKind: string; text: string }
      expect(data.taskKind).toBe('portrait_cluster')
      expect(data.text).toContain('fruit')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('handleHostedComplete rejects portrait_cluster bad fingerprint → invalid_system_prompt', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()
    const response = await handleHostedComplete(
      new Request('http://localhost/api/ai/hosted/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          taskKind: 'portrait_cluster',
          messages: [
            { role: 'system', content: 'wrong cluster system prompt' },
            { role: 'user', content: 'hi' }
          ]
        })
      }),
      createBaseEnv(),
      TEST_USER_ID
    )
    expect(response.status).toBe(400)
    const data = (await response.json()) as { error: string }
    expect(data.error).toBe('invalid_system_prompt')
  })

  test('handleHostedComplete rejects unknown taskKind → invalid_task_kind', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()
    const response = await handleHostedComplete(
      new Request('http://localhost/api/ai/hosted/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          taskKind: 'not_a_real_kind',
          messages: validMessages('nlu')
        })
      }),
      createBaseEnv(),
      TEST_USER_ID
    )
    expect(response.status).toBe(400)
    const data = (await response.json()) as { error: string }
    expect(data.error).toBe('invalid_task_kind')
  })

  test('handleHostedComplete returns daily_cap_exceeded when day limit reached', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()
    const dayKey = `ai_usage_day:${TEST_USER_ID}:${new Date().toISOString().slice(0, 10)}`

    const response = await handleHostedComplete(
      new Request('http://localhost/api/ai/hosted/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: validMessages('nlu') })
      }),
      createBaseEnv({
        AI_HOSTED_DAILY_CAP: '1',
        AI_USAGE_KV: createKvMock({ [dayKey]: '1' }) as unknown as Env['AI_USAGE_KV']
      }),
      TEST_USER_ID
    )

    expect(response.status).toBe(429)
    const data = (await response.json()) as { error: string; dailyLimit: number }
    expect(data.error).toBe('daily_cap_exceeded')
    expect(data.dailyLimit).toBe(1)
  })

  test('handleHostedComplete returns quota_exceeded when limit reached', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()
    const monthKey = `ai_usage:${TEST_USER_ID}:${new Date().toISOString().slice(0, 7)}`

    const response = await handleHostedComplete(
      new Request('http://localhost/api/ai/hosted/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ messages: validMessages('nlu') })
      }),
      createBaseEnv({
        AI_HOSTED_MONTHLY_QUOTA: '1',
        AI_USAGE_KV: createKvMock({ [monthKey]: '1' }) as unknown as Env['AI_USAGE_KV']
      }),
      TEST_USER_ID
    )

    expect(response.status).toBe(429)
    const data = (await response.json()) as { error: string; limit: number }
    expect(data.error).toBe('quota_exceeded')
    expect(data.limit).toBe(1)
  })

  test('handleHostedComplete proxies DeepSeek and increments quota', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()
    const monthKey = `ai_usage:${TEST_USER_ID}:${new Date().toISOString().slice(0, 7)}`
    const kv = createKvMock()

    const fetchMock = mock(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"folders":[]}' } }],
            usage: { prompt_tokens: 30, completion_tokens: 12, total_tokens: 42 }
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    )
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      const response = await handleHostedComplete(
        new Request('http://localhost/api/ai/hosted/complete', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ messages: validMessages('nlu'), maxTokens: 128 })
        }),
        createBaseEnv({
          AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV']
        }),
        TEST_USER_ID
      )

      expect(response.status).toBe(200)
      const data = (await response.json()) as {
        text: string
        provider: string
        model: string
        taskKind: string
        tokensUsed?: number
        promptTokens?: number
        completionTokens?: number
        quota: { used: number; limit: number }
      }
      expect(data.text).toBe('{"folders":[]}')
      expect(data.provider).toBe('hosted')
      expect(data.model).toBe('deepseek-flash')
      expect(data.taskKind).toBe('nlu')
      expect(data.tokensUsed).toBe(42)
      expect(data.promptTokens).toBe(30)
      expect(data.completionTokens).toBe(12)
      expect(data.quota.used).toBe(1)
      expect(await kv.get(monthKey)).toBe('1')
      expect(fetchMock).toHaveBeenCalled()
      const firstFetchCall = fetchMock.mock.calls[0] as Parameters<typeof fetch> | undefined
      const fetchInit = firstFetchCall?.[1]
      const requestBody = JSON.parse(String(fetchInit?.body)) as {
        thinking?: { type?: string }
        model?: string
      }
      expect(requestBody.thinking).toEqual({ type: 'disabled' })
      expect(requestBody.model).toBe('deepseek-flash')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('taskKind=framing_nlg 走 AI_HOSTED_MODEL_NLG 覆盖', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()
    const kv = createKvMock()
    const fetchMock = mock(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: 'ok' } }],
            usage: { total_tokens: 3 }
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    )
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      const response = await handleHostedComplete(
        new Request('http://localhost/api/ai/hosted/complete', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            messages: validMessages('framing_nlg', 'polish'),
            taskKind: 'framing_nlg',
            maxTokens: 64
          })
        }),
        createBaseEnv({
          AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV'],
          AI_HOSTED_MODEL_NLG: 'deepseek-chat'
        }),
        TEST_USER_ID
      )

      expect(response.status).toBe(200)
      const data = (await response.json()) as { model: string; taskKind: string }
      expect(data.taskKind).toBe('framing_nlg')
      expect(data.model).toBe('deepseek-chat')
      const firstFetchCall = fetchMock.mock.calls[0] as Parameters<typeof fetch> | undefined
      const requestBody = JSON.parse(String(firstFetchCall?.[1]?.body)) as {
        model?: string
        max_tokens?: number
      }
      expect(requestBody.model).toBe('deepseek-chat')
      expect(requestBody.max_tokens).toBe(64)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('taskKind=narrow_polish 过大 maxTokens 钳到 128', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()
    const kv = createKvMock()
    const fetchMock = mock(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: 'ok' } }],
            usage: { total_tokens: 2 }
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    )
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      const response = await handleHostedComplete(
        new Request('http://localhost/api/ai/hosted/complete', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            messages: validMessages('narrow_polish', 'polish'),
            taskKind: 'narrow_polish',
            maxTokens: 400
          })
        }),
        createBaseEnv({
          AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV']
        }),
        TEST_USER_ID
      )

      expect(response.status).toBe(200)
      const firstFetchCall = fetchMock.mock.calls[0] as Parameters<typeof fetch> | undefined
      const requestBody = JSON.parse(String(firstFetchCall?.[1]?.body)) as { max_tokens?: number }
      expect(requestBody.max_tokens).toBe(128)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('handleHostedQuota returns quota for pro user', async () => {
    const { handleHostedQuota } = await importHostedHandlersAsPro()

    const response = await handleHostedQuota(
      new Request('http://localhost/api/ai/hosted/quota'),
      createBaseEnv(),
      TEST_USER_ID
    )

    expect(response.status).toBe(200)
    const data = (await response.json()) as { model: string; limit: number }
    expect(data.model).toBe('deepseek-flash')
    expect(data.limit).toBe(20000)
  })

  test('handleHostedQuota returns free tier limit when not pro', async () => {
    mock.module('../services/ai/require-pro-user', () => mockRequireProUser(false))
    const { handleHostedQuota } = await import('../handlers/ai-hosted')

    const response = await handleHostedQuota(
      new Request('http://localhost/api/ai/hosted/quota'),
      createBaseEnv(),
      TEST_USER_ID
    )

    expect(response.status).toBe(200)
    const data = (await response.json()) as { tier: string; limit: number; dailyLimit: number }
    expect(data.tier).toBe('free')
    expect(data.limit).toBe(2000)
    expect(data.dailyLimit).toBe(200)
  })

  test('handleHostedQuota：订阅查询抛错 → 503，不折 Free', async () => {
    const { SupabaseDataAccessError } = await import('../data-access/supabase')
    const boom = async () => {
      throw new SupabaseDataAccessError('PGRST301')
    }
    mock.module('../services/ai/require-pro-user', () => ({
      isActiveProUser: boom,
      resolveActiveProAccess: boom
    }))
    const { handleHostedQuota } = await import('../handlers/ai-hosted')
    const response = await handleHostedQuota(
      new Request('http://localhost/api/ai/hosted/quota'),
      createBaseEnv(),
      TEST_USER_ID
    )
    expect(response.status).toBe(503)
    const body = (await response.json()) as { error: string; reasonCode?: string; tier?: string }
    expect(body.error).toBe('subscription_status_failed')
    expect(body.reasonCode).toBe('PGRST301')
    expect(body.tier).toBeUndefined()
  })

  test('handleHostedComplete：订阅查询抛错 → 503，不扣配额', async () => {
    const { SupabaseDataAccessError } = await import('../data-access/supabase')
    const boom = async () => {
      throw new SupabaseDataAccessError('PGRST301')
    }
    mock.module('../services/ai/require-pro-user', () => ({
      isActiveProUser: boom,
      resolveActiveProAccess: boom
    }))
    const { handleHostedComplete } = await import('../handlers/ai-hosted')
    const env = createBaseEnv()
    const kv = env.AI_USAGE_KV as unknown as { store: Map<string, string> }
    const putsBefore = kv.store.size

    const response = await handleHostedComplete(
      new Request('http://localhost/api/ai/hosted/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          taskKind: 'nlu',
          messages: validMessages('nlu')
        })
      }),
      env,
      TEST_USER_ID
    )
    expect(response.status).toBe(503)
    const body = (await response.json()) as { error: string; reasonCode?: string; tier?: string }
    expect(body.error).toBe('subscription_status_failed')
    expect(body.reasonCode).toBe('PGRST301')
    expect(body.tier).toBeUndefined()
    expect(kv.store.size).toBe(putsBefore)
  })

  test('handleHostedComplete：peek KV 抛错 → 503 kv_unavailable（非 provider_error）', async () => {
    mock.module('../services/ai/require-pro-user', () => mockRequireProUser(true))
    const { handleHostedComplete } = await import('../handlers/ai-hosted')
    const kv = {
      get: async () => {
        throw new Error('kv_peek_boom')
      },
      put: async () => undefined,
      delete: async () => undefined
    }
    const response = await handleHostedComplete(
      new Request('http://localhost/api/ai/hosted/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          taskKind: 'nlu',
          messages: validMessages('nlu')
        })
      }),
      createBaseEnv({ AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV'] }),
      TEST_USER_ID
    )
    expect(response.status).toBe(503)
    const body = (await response.json()) as {
      error: string
      failureKind?: string
    }
    expect(body.error).toBe('kv_unavailable')
    expect(body.failureKind).toBeUndefined()
  })

  test('handleHostedComplete accepts valid parse messages（缺省 taskKind=nlu）', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()
    const originalFetch = globalThis.fetch
    const fetchMock = mock(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"intent":"recall"}' } }],
            usage: { total_tokens: 10 }
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    )
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      const response = await handleHostedComplete(
        new Request('http://localhost/api/ai/hosted/complete', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            messages: validMessages('nlu')
          })
        }),
        createBaseEnv(),
        TEST_USER_ID
      )

      expect(response.status).toBe(200)
      const data = (await response.json()) as { text: string; provider: string; taskKind: string }
      expect(data.provider).toBe('hosted')
      expect(data.taskKind).toBe('nlu')
      expect(data.text).toContain('intent')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('provider 失败后 used 不变', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()
    const monthKey = `ai_usage:${TEST_USER_ID}:${new Date().toISOString().slice(0, 7)}`
    const kv = createKvMock({ [monthKey]: '2' })
    const originalFetch = globalThis.fetch
    globalThis.fetch = mock(async () => {
      throw new Error('provider down')
    }) as unknown as typeof fetch

    try {
      const response = await handleHostedComplete(
        new Request('http://localhost/api/ai/hosted/complete', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ messages: validMessages('nlu') })
        }),
        createBaseEnv({ AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV'] }),
        TEST_USER_ID
      )
      expect(response.status).toBe(500)
      const data = (await response.json()) as { error: string }
      expect(data.error).toBe('hosted_complete_failed')
      expect(kv.store.get(monthKey)).toBe('2')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('hosted_complete_failed 日志带真实 kind；响应含 failureKind/retryable', async () => {
    type Captured = { message: string; entry: Record<string, unknown> }
    const cases: Array<{
      label: string
      expectedKind: string
      fetchImpl: () => Promise<Response>
    }> = [
      {
        label: 'network',
        expectedKind: 'network',
        fetchImpl: async () => {
          throw new Error('provider down')
        }
      },
      {
        label: 'timeout',
        expectedKind: 'timeout',
        fetchImpl: async () => {
          const err = new Error('The operation was aborted')
          err.name = 'AbortError'
          throw err
        }
      },
      {
        label: 'upstream_5xx',
        expectedKind: 'upstream_5xx',
        fetchImpl: async () =>
          new Response(JSON.stringify({ error: { message: 'overloaded' } }), {
            status: 503,
            headers: { 'content-type': 'application/json' }
          })
      },
      {
        label: 'http_4xx',
        expectedKind: 'http_4xx',
        fetchImpl: async () =>
          new Response(JSON.stringify({ error: { message: 'bad request' } }), {
            status: 400,
            headers: { 'content-type': 'application/json' }
          })
      },
      {
        label: 'invalid_response',
        expectedKind: 'invalid_response',
        fetchImpl: async () =>
          new Response('not-json{{{', {
            status: 200,
            headers: { 'content-type': 'application/json' }
          })
      }
    ]

    for (const c of cases) {
      const { handleHostedComplete } = await importHostedHandlersAsPro()
      const prevTestLogs = process.env.WORKER_TEST_LOGS
      process.env.WORKER_TEST_LOGS = '1'
      const captured: Captured[] = []
      const originalError = console.error
      console.error = ((raw?: unknown) => {
        if (typeof raw !== 'string') return
        try {
          const entry = JSON.parse(raw) as Record<string, unknown>
          const message = typeof entry.message === 'string' ? entry.message : ''
          captured.push({ message, entry })
        } catch {
          /* ignore */
        }
      }) as typeof console.error

      const originalFetch = globalThis.fetch
      globalThis.fetch = mock(c.fetchImpl) as unknown as typeof fetch
      const clueProbe = 'SECRET_CLUE_SHOULD_NOT_APPEAR_IN_LOG'
      try {
        const response = await handleHostedComplete(
          new Request('http://localhost/api/ai/hosted/complete', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ messages: validMessages('nlu', clueProbe) })
          }),
          createBaseEnv(),
          TEST_USER_ID
        )
        expect(response.status).toBe(500)
        const data = (await response.json()) as {
          error: string
          failureKind: string
          retryable: boolean
          latencyMs: number
          providerStatus?: number
          vendorCode?: string
        }
        expect(data.error).toBe('hosted_complete_failed')
        expect(data.failureKind).toBe(c.expectedKind)
        expect(typeof data.retryable).toBe('boolean')
        expect(typeof data.latencyMs).toBe('number')
        // 禁止把 clue/用户正文塞进错误 JSON
        expect(JSON.stringify(data)).not.toContain(clueProbe)

        const failed = captured.find(row => row.message === 'hosted_complete_failed')
        expect(failed).toBeDefined()
        expect(failed!.entry.kind).toBe(c.expectedKind)
        // outcome = 真实失败类（不再一律 provider_error）
        expect(failed!.entry.outcome).toBe(c.expectedKind)
        expect(typeof failed!.entry.latencyMs).toBe('number')
        expect(typeof failed!.entry.retryable).toBe('boolean')
        const blob = JSON.stringify(failed!.entry)
        expect(blob).not.toContain(clueProbe)
      } finally {
        globalThis.fetch = originalFetch
        console.error = originalError
        if (prevTestLogs === undefined) {
          delete process.env.WORKER_TEST_LOGS
        } else {
          process.env.WORKER_TEST_LOGS = prevTestLogs
        }
      }
    }
  })

  test('429 后重试成功：上游调 2 次、配额只扣 1', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()
    const monthKey = `ai_usage:${TEST_USER_ID}:${new Date().toISOString().slice(0, 7)}`
    const kv = createKvMock({ [monthKey]: '3' })
    let fetchCalls = 0
    const originalFetch = globalThis.fetch
    globalThis.fetch = mock(async () => {
      fetchCalls += 1
      if (fetchCalls === 1) {
        return new Response(JSON.stringify({ error: { message: 'slow down' } }), {
          status: 429,
          headers: { 'content-type': 'application/json', 'retry-after': '0' }
        })
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"intent":"find"}' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    }) as unknown as typeof fetch

    try {
      const response = await handleHostedComplete(
        new Request('http://localhost/api/ai/hosted/complete', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ messages: validMessages('nlu') })
        }),
        createBaseEnv({ AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV'] }),
        TEST_USER_ID
      )
      expect(response.status).toBe(200)
      const data = (await response.json()) as { text: string }
      expect(data.text).toContain('intent')
      expect(fetchCalls).toBe(2)
      expect(kv.store.get(monthKey)).toBe('4')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('401 不重试：上游只调 1 次、不扣配额', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()
    const monthKey = `ai_usage:${TEST_USER_ID}:${new Date().toISOString().slice(0, 7)}`
    const kv = createKvMock({ [monthKey]: '3' })
    let fetchCalls = 0
    const originalFetch = globalThis.fetch
    globalThis.fetch = mock(async () => {
      fetchCalls += 1
      return new Response(JSON.stringify({ error: { message: 'unauthorized', code: '2009' } }), {
        status: 401,
        headers: { 'content-type': 'application/json' }
      })
    }) as unknown as typeof fetch

    try {
      const response = await handleHostedComplete(
        new Request('http://localhost/api/ai/hosted/complete', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ messages: validMessages('nlu') })
        }),
        createBaseEnv({ AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV'] }),
        TEST_USER_ID
      )
      expect(response.status).toBe(500)
      const data = (await response.json()) as {
        error: string
        failureKind: string
        retryable: boolean
        providerStatus: number
      }
      expect(data.failureKind).toBe('auth_failed')
      expect(data.retryable).toBe(false)
      expect(data.providerStatus).toBe(401)
      expect(fetchCalls).toBe(1)
      expect(kv.store.get(monthKey)).toBe('3')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('校验失败不扣配额（missing_messages）', async () => {
    const { handleHostedComplete } = await importHostedHandlersAsPro()
    const monthKey = `ai_usage:${TEST_USER_ID}:${new Date().toISOString().slice(0, 7)}`
    const kv = createKvMock({ [monthKey]: '4' })
    let fetchCalls = 0
    const originalFetch = globalThis.fetch
    globalThis.fetch = mock(async () => {
      fetchCalls += 1
      return new Response('{}', { status: 200 })
    }) as unknown as typeof fetch

    try {
      const response = await handleHostedComplete(
        new Request('http://localhost/api/ai/hosted/complete', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ prompt: '整理书签' })
        }),
        createBaseEnv({ AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV'] }),
        TEST_USER_ID
      )
      expect(response.status).toBe(400)
      const data = (await response.json()) as { error: string }
      expect(data.error).toBe('missing_messages')
      expect(kv.store.get(monthKey)).toBe('4')
      expect(fetchCalls).toBe(0)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
