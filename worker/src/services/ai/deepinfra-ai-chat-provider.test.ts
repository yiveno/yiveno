/**
 * DeepInfra adapter：reasoning_effort、cached_tokens 映射、prompt_cache_key、错误分类。
 */
import { describe, expect, mock, test } from 'bun:test'
import type { Env } from '../../types/env'
import { DEEPINFRA_OPENAI_CHAT_COMPLETIONS_URL } from '../../config/ai-hosted'
import { AiProviderError } from './ai-provider-error'
import {
  buildChatBody,
  deepinfraAiChatProvider,
  fnv1a32Hex,
  mapDeepInfraPromptCacheMissTokens,
  resolveDeepInfraPromptCacheKey
} from './deepinfra-ai-chat-provider'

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
      // hit 有限且无 miss 字段 → miss = prompt − hit
      expect(result.promptCacheMissTokens).toBe(58)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('上游 prompt_cache_miss_tokens 优先于派生', async () => {
    const fetchMock = mock(async () =>
      okResponse('miss', {
        prompt_tokens: 100,
        completion_tokens: 10,
        total_tokens: 110,
        cached_tokens: 40,
        prompt_cache_miss_tokens: 7
      })
    )
    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      const result = await deepinfraAiChatProvider.complete(createEnv(), { prompt: 'x' })
      expect(result.promptCacheHitTokens).toBe(40)
      expect(result.promptCacheMissTokens).toBe(7)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('无 hit 且无 miss 字段 → 不填 promptCacheMissTokens', () => {
    expect(
      mapDeepInfraPromptCacheMissTokens({ prompt_tokens: 100, completion_tokens: 5 }, undefined)
    ).toBeUndefined()
  })
})

describe('deepinfra · prompt_cache_key', () => {
  test('fnv1a32Hex 稳定 8 位小写 hex', () => {
    expect(fnv1a32Hex('')).toBe('811c9dc5')
    expect(fnv1a32Hex('yiveno')).toMatch(/^[0-9a-f]{8}$/)
    expect(fnv1a32Hex('yiveno')).toBe(fnv1a32Hex('yiveno'))
  })

  test('system ≥ 1000 chars → 注入 prompt_cache_key；短 system / 无 system 不注入', () => {
    const longSystem = 's'.repeat(1000)
    const key = resolveDeepInfraPromptCacheKey(
      [
        { role: 'system', content: longSystem },
        { role: 'user', content: 'u' }
      ],
      'nlu'
    )
    expect(key).toBe(`yiveno:nlu:${fnv1a32Hex(longSystem)}`)

    const bodyWith = JSON.parse(
      buildChatBody(
        DEFAULT_MODEL,
        [
          { role: 'system', content: longSystem },
          { role: 'user', content: 'u' }
        ],
        64,
        0,
        true,
        'nlu'
      )
    ) as { prompt_cache_key?: string }
    expect(bodyWith.prompt_cache_key).toBe(key)

    const shortBody = JSON.parse(
      buildChatBody(
        DEFAULT_MODEL,
        [
          { role: 'system', content: 'short' },
          { role: 'user', content: 'u' }
        ],
        64,
        0,
        true,
        'nlu'
      )
    ) as { prompt_cache_key?: string }
    expect(shortBody.prompt_cache_key).toBeUndefined()

    const noSystem = JSON.parse(
      buildChatBody(DEFAULT_MODEL, [{ role: 'user', content: 'u' }], 64, 0, true, undefined)
    ) as { prompt_cache_key?: string }
    expect(noSystem.prompt_cache_key).toBeUndefined()

    const hostedFallback = resolveDeepInfraPromptCacheKey(
      [{ role: 'system', content: longSystem }],
      undefined
    )
    expect(hostedFallback).toBe(`yiveno:hosted:${fnv1a32Hex(longSystem)}`)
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
