/**
 * DeepInfra adapter：reasoning_effort、cached_tokens 映射、错误分类。
 */
import { describe, expect, mock, test } from 'bun:test'
import type { Env } from '../../types/env'
import { DEEPINFRA_OPENAI_CHAT_COMPLETIONS_URL } from '../../config/ai-hosted'
import { AiProviderError } from './ai-provider-error'
import { deepinfraAiChatProvider } from './deepinfra-ai-chat-provider'

const DEFAULT_MODEL = 'deepseek-ai/DeepSeek-V4.1-Flash-1214'

function createEnv(overrides: Record<string, unknown> = {}): Env {
  return {
    DEEPINFRA_API_KEY: 'deepinfra-test-key',
    AI_HOSTED_MODEL: DEFAULT_MODEL,
    ...overrides
  } as unknown as Env
}

function okResponse(text: string, usage?: Record<string, unknown>): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content: text }, finish_reason: 'stop' }],
      ...(usage ? { usage } : {})
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  )
}

describe('deepinfraAiChatProvider · 请求路由与 reasoning_effort', () => {
  test('OpenAI 兼容 URL + Bearer；disableThinking 注入 reasoning_effort=none', async () => {
    let capturedUrl = ''
    let capturedBody = ''
    const fetchMock = mock(async (input: RequestInfo | URL, init?: RequestInit) => {
      capturedUrl = String(input)
      capturedBody = String(init?.body ?? '')
      const headers = new Headers(init?.headers)
      expect(headers.get('authorization')).toBe('Bearer deepinfra-test-key')
      return okResponse('ok')
    })

    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      await deepinfraAiChatProvider.complete(createEnv(), {
        prompt: 'hello',
        maxTokens: 64,
        temperature: 0,
        disableThinking: true
      })
      expect(capturedUrl).toBe(DEEPINFRA_OPENAI_CHAT_COMPLETIONS_URL)
      const body = JSON.parse(capturedBody) as {
        model?: string
        reasoning_effort?: string
        temperature?: number
      }
      expect(body.model).toBe(DEFAULT_MODEL)
      expect(body.reasoning_effort).toBe('none')
      expect(body.temperature).toBe(0)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

describe('deepinfraAiChatProvider · cached_tokens 记账字段', () => {
  test('usage.cached_tokens → promptCacheHitTokens', async () => {
    const fetchMock = mock(async () =>
      okResponse('cached', {
        prompt_tokens: 100,
        completion_tokens: 10,
        total_tokens: 110,
        cached_tokens: 42
      })
    )
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      const result = await deepinfraAiChatProvider.complete(createEnv(), { prompt: 'x' })
      expect(result.promptCacheHitTokens).toBe(42)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

describe('deepinfraAiChatProvider · 上游错误映射', () => {
  test('429 → rate_limited', async () => {
    const fetchMock = mock(async () => {
      return new Response(JSON.stringify({ error: { message: 'rate limited' } }), {
        status: 429,
        headers: { 'content-type': 'application/json', 'retry-after': '2' }
      })
    })
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      try {
        await deepinfraAiChatProvider.complete(createEnv(), { prompt: 'hello' })
        expect.unreachable('应抛错')
      } catch (err) {
        expect(err).toBeInstanceOf(AiProviderError)
        const e = err as AiProviderError
        expect(e.kind).toBe('rate_limit_minute')
        expect(e.status).toBe(429)
      }
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('500 → upstream_5xx', async () => {
    const fetchMock = mock(async () => {
      return new Response(JSON.stringify({ error: { message: 'internal' } }), {
        status: 500,
        headers: { 'content-type': 'application/json' }
      })
    })
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      try {
        await deepinfraAiChatProvider.complete(createEnv(), { prompt: 'hello' })
        expect.unreachable('应抛错')
      } catch (err) {
        expect(err).toBeInstanceOf(AiProviderError)
        expect((err as AiProviderError).kind).toBe('upstream_5xx')
      }
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
