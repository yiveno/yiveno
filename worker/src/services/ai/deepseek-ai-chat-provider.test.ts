/**
 * DeepSeek adapter：Gateway BYOK 头；失败不回退直连；结构化错误。
 */
import { describe, expect, mock, test } from 'bun:test'
import type { Env } from '../../types/env'
import { AiProviderError } from './ai-provider-error'
import { deepseekAiChatProvider } from './deepseek-ai-chat-provider'

function createEnv(overrides: Record<string, unknown> = {}): Env {
  return {
    CF_AIG_RUN_TOKEN: 'cf-aig-test-token',
    AI_HOSTED_MODEL: 'deepseek-flash',
    AI_GATEWAY_ACCOUNT_ID: 'acc-test',
    AI_GATEWAY_ID: 'yiveno',
    ...overrides
  } as unknown as Env
}

function okResponse(
  text: string,
  usage?: {
    prompt_tokens?: number
    completion_tokens?: number
    total_tokens?: number
    prompt_cache_hit_tokens?: number
    prompt_cache_miss_tokens?: number
  }
): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: text }, finish_reason: 'stop' }],
      ...(usage ? { usage } : {})
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  )
}

const GATEWAY_URL = 'https://gateway.ai.cloudflare.com/v1/acc-test/yiveno/deepseek/chat/completions'

describe('deepseekAiChatProvider · 斜杠模型名回退', () => {
  test('DeepInfra 斜杠模型名 → body.model=deepseek-flash', async () => {
    let capturedBody = ''
    const fetchMock = mock(async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedBody = String(init?.body ?? '')
      return okResponse('slash-fallback')
    })
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      await deepseekAiChatProvider.complete(
        createEnv({ AI_HOSTED_MODEL: 'deepseek-ai/DeepSeek-V4.1-Flash-1214' }),
        { prompt: 'hello', maxTokens: 32 }
      )
      const body = JSON.parse(capturedBody) as { model?: string }
      expect(body.model).toBe('deepseek-flash')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('request.model 含斜杠亦回退 deepseek-flash', async () => {
    let capturedBody = ''
    const fetchMock = mock(async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedBody = String(init?.body ?? '')
      return okResponse('slash-req')
    })
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      await deepseekAiChatProvider.complete(createEnv(), {
        prompt: 'hello',
        model: 'deepseek-ai/DeepSeek-V4.1-Flash-1214'
      })
      const body = JSON.parse(capturedBody) as { model?: string }
      expect(body.model).toBe('deepseek-flash')
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

describe('deepseekAiChatProvider · Gateway BYOK 请求头', () => {
  test('含 cf-aig-authorization / byok-alias / collect-log / skip-cache；不含 Authorization；URL 与 body 不变', async () => {
    let capturedUrl = ''
    let capturedBody = ''
    const fetchMock = mock(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input)
      capturedBody = String(init?.body ?? '')
      const headers = new Headers(init?.headers)
      expect(headers.get('cf-aig-authorization')).toBe('Bearer cf-aig-test-token')
      expect(headers.get('cf-aig-byok-alias')).toBe('yiveno-gateway-byok')
      expect(headers.get('cf-aig-collect-log-payload')).toBe('false')
      expect(headers.get('cf-aig-skip-cache')).toBe('true')
      expect(headers.has('authorization')).toBe(false)
      expect(headers.has('Authorization')).toBe(false)
      return okResponse('byok-ok')
    })

    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      const result = await deepseekAiChatProvider.complete(createEnv(), {
        prompt: 'hello',
        maxTokens: 64
      })
      expect(result.text).toBe('byok-ok')
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(capturedUrl).toBe(GATEWAY_URL)
      const body = JSON.parse(capturedBody) as {
        model?: string
        messages?: unknown
        max_tokens?: number
        thinking?: { type?: string }
      }
      expect(body.model).toBe('deepseek-flash')
      expect(body.max_tokens).toBe(64)
      expect(body.thinking).toEqual({ type: 'disabled' })
      expect(body.messages).toEqual([{ role: 'user', content: 'hello' }])
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

describe('deepseekAiChatProvider · 失败不回退', () => {
  test('Gateway 401 → 诚实报错且只发一次请求', async () => {
    const fetchMock = mock(async () => {
      return new Response(JSON.stringify({ error: { message: 'Unauthorized' } }), {
        status: 401,
        headers: { 'content-type': 'application/json' }
      })
    })

    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      try {
        await deepseekAiChatProvider.complete(createEnv(), { prompt: 'hello' })
        expect.unreachable('应抛错')
      } catch (err) {
        expect(err).toBeInstanceOf(AiProviderError)
        const e = err as AiProviderError
        expect(e.message).toContain('ai_gateway_unauthorized')
        expect(e.message).toContain('CF_AIG_RUN_TOKEN')
        expect(e.message).not.toContain('DEEPSEEK_API_KEY')
        expect(e.status).toBe(401)
      }
      expect(fetchMock).toHaveBeenCalledTimes(1)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('Gateway 500 → 诚实报错且只发一次请求', async () => {
    const fetchMock = mock(async () => {
      return new Response(JSON.stringify({ error: { message: 'server_error', code: '500' } }), {
        status: 500,
        headers: { 'content-type': 'application/json' }
      })
    })

    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      try {
        await deepseekAiChatProvider.complete(createEnv(), { prompt: 'hello' })
        expect.unreachable('应抛错')
      } catch (err) {
        const e = err as AiProviderError
        expect(e.kind).toBe('upstream_5xx')
        expect(e.status).toBe(500)
        expect(JSON.stringify(e.details)).toContain('gateway')
      }
      expect(fetchMock).toHaveBeenCalledTimes(1)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('Gateway 401 且错误码 2009 → BYOK key 拒文案（无直连回退）', async () => {
    const fetchMock = mock(async () => {
      return new Response(JSON.stringify({ error: { message: 'Invalid API key', code: 2009 } }), {
        status: 401,
        headers: { 'content-type': 'application/json' }
      })
    })

    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      try {
        await deepseekAiChatProvider.complete(createEnv(), { prompt: 'hello' })
        expect.unreachable('应抛错')
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        expect(msg).toContain('deepseek_byok_key_rejected')
        expect(msg).toContain('2009')
        expect(msg).toContain('yiveno-gateway-byok')
        expect(msg).not.toContain('DEEPSEEK_API_KEY')
      }
      expect(fetchMock).toHaveBeenCalledTimes(1)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

describe('deepseekAiChatProvider · 缺失配置', () => {
  test('缺 CF_AIG_RUN_TOKEN → misconfigured', async () => {
    try {
      await deepseekAiChatProvider.complete(createEnv({ CF_AIG_RUN_TOKEN: '' }), {
        prompt: 'hello'
      })
      expect.unreachable('应抛错')
    } catch (err) {
      const e = err as AiProviderError
      expect(e.kind).toBe('misconfigured')
      expect(e.message).toContain('CF_AIG_RUN_TOKEN 未配置')
    }
  })

  test('isConfigured：有 token → true；空 → false', () => {
    expect(deepseekAiChatProvider.isConfigured(createEnv())).toBe(true)
    expect(deepseekAiChatProvider.isConfigured(createEnv({ CF_AIG_RUN_TOKEN: '' }))).toBe(false)
    expect(deepseekAiChatProvider.isConfigured(createEnv({ CF_AIG_RUN_TOKEN: '   ' }))).toBe(false)
  })

  test('未配 Gateway account/id → misconfigured（不发 fetch）', async () => {
    const fetchMock = mock(async () => okResponse('should-not-run'))
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch
    try {
      try {
        await deepseekAiChatProvider.complete(
          createEnv({ AI_GATEWAY_ACCOUNT_ID: '', AI_GATEWAY_ID: '' }),
          { prompt: 'hello' }
        )
        expect.unreachable('应抛错')
      } catch (err) {
        const e = err as AiProviderError
        expect(e.kind).toBe('misconfigured')
        expect(e.message).toContain('deepseek_gateway_required')
      }
      expect(fetchMock).toHaveBeenCalledTimes(0)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

describe('deepseekAiChatProvider · prompt cache usage 透传', () => {
  test('usage 含缓存字段 → 结果透传且既有 token 字段不变', async () => {
    const fetchMock = mock(async () =>
      okResponse('cache-ok', {
        prompt_tokens: 100,
        completion_tokens: 20,
        total_tokens: 120,
        prompt_cache_hit_tokens: 80,
        prompt_cache_miss_tokens: 20
      })
    )
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch
    try {
      const result = await deepseekAiChatProvider.complete(createEnv(), { prompt: 'hello' })
      expect(result.text).toBe('cache-ok')
      expect(result.promptTokens).toBe(100)
      expect(result.completionTokens).toBe(20)
      expect(result.tokensUsed).toBe(120)
      expect(result.promptCacheHitTokens).toBe(80)
      expect(result.promptCacheMissTokens).toBe(20)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('usage 无缓存字段 → 两字段为 undefined（不是 0）', async () => {
    const fetchMock = mock(async () =>
      okResponse('no-cache', {
        prompt_tokens: 10,
        completion_tokens: 5,
        total_tokens: 15
      })
    )
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch
    try {
      const result = await deepseekAiChatProvider.complete(createEnv(), { prompt: 'hello' })
      expect(result.promptTokens).toBe(10)
      expect(result.completionTokens).toBe(5)
      expect(result.tokensUsed).toBe(15)
      expect(result.promptCacheHitTokens).toBeUndefined()
      expect(result.promptCacheMissTokens).toBeUndefined()
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

describe('deepseekAiChatProvider · 结构化上游错误', () => {
  test('DeepSeek 402 → payment_required', async () => {
    const fetchMock = mock(
      async () =>
        new Response(
          JSON.stringify({ error: { message: 'Insufficient Balance', code: 'payment_required' } }),
          { status: 402, headers: { 'content-type': 'application/json' } }
        )
    )
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch
    try {
      try {
        await deepseekAiChatProvider.complete(createEnv(), { prompt: 'hello' })
        expect.unreachable('应抛错')
      } catch (err) {
        const e = err as AiProviderError
        expect(e.kind).toBe('payment_required')
        expect(e.status).toBe(402)
        expect(e.vendorCode).toBe('payment_required')
        expect(e.providerId).toBe('deepseek')
      }
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('空响应 → empty_response', async () => {
    const fetchMock = mock(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '' }, finish_reason: 'length' }]
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    )
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch
    try {
      try {
        await deepseekAiChatProvider.complete(createEnv(), { prompt: 'hello' })
        expect.unreachable('应抛错')
      } catch (err) {
        const e = err as AiProviderError
        expect(e.kind).toBe('empty_response')
        expect(e.message).toBe('deepseek_empty_response:length')
        expect(e.status).toBe(200)
      }
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('响应头后 body 挂起被 Abort → failureKind=timeout 且可重试', async () => {
    const fetchMock = mock(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const signal = init?.signal
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const onAbort = () => {
            controller.error(
              Object.assign(new Error('The operation was aborted due to timeout'), {
                name: 'TimeoutError'
              })
            )
          }
          if (signal?.aborted) {
            onAbort()
            return
          }
          signal?.addEventListener('abort', onAbort, { once: true })
        }
      })
      return new Response(stream, {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    })
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch
    try {
      try {
        await deepseekAiChatProvider.complete(createEnv(), {
          prompt: 'hello',
          upstreamTimeoutMs: 30
        })
        expect.unreachable('应抛错')
      } catch (err) {
        const e = err as AiProviderError
        expect(e.kind).toBe('timeout')
        expect(e.providerId).toBe('deepseek')
      }
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
