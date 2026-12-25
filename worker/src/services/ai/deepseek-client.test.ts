import { describe, expect, test, mock } from 'bun:test'
import type { Env } from '../../types/env'

function createEnv(overrides: Record<string, unknown> = {}): Env {
  return {
    CF_AIG_RUN_TOKEN: 'cf-aig-test-token',
    AI_HOSTED_MODEL: 'deepseek-flash',
    AI_GATEWAY_ACCOUNT_ID: 'acc-test',
    AI_GATEWAY_ID: 'yiveno',
    ...overrides
  } as unknown as Env
}

describe('completeWithDeepSeek', () => {
  test('默认关闭思考模式并返回 content', async () => {
    const fetchMock = mock(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        thinking?: { type?: string }
      }
      expect(body.thinking).toEqual({ type: 'disabled' })

      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    })

    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      const { completeWithDeepSeek } = await import('./deepseek-ai-chat-provider')
      const result = await completeWithDeepSeek(createEnv(), 'hello', { maxTokens: 64 })

      expect(result.text).toBe('{"ok":true}')
      expect(result.model).toBe('deepseek-flash')
      expect(fetchMock).toHaveBeenCalled()
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('content 为空时不回退 reasoning_content（CoT 不泄漏）', async () => {
    const fetchMock = mock(
      async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: { content: '', reasoning_content: '{"ok":true}' },
                finish_reason: 'stop'
              }
            ]
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    )

    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      const { completeWithDeepSeek } = await import('./deepseek-ai-chat-provider')
      await expect(completeWithDeepSeek(createEnv(), 'hello')).rejects.toMatchObject({
        kind: 'empty_response',
        causeMessage: 'deepseek_empty_response:stop'
      })
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('content 与 reasoning_content 均为空时抛出 finish_reason', async () => {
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
      const { completeWithDeepSeek } = await import('./deepseek-ai-chat-provider')
      await expect(completeWithDeepSeek(createEnv(), 'hello')).rejects.toThrow(
        'deepseek_empty_response:length'
      )
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('maxTokens 超过硬上限时钳制到 AI_MAX_COMPLETION_TOKENS', async () => {
    const fetchMock = mock(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { max_tokens?: number }
      expect(body.max_tokens).toBe(1024)

      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    })

    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      const { completeWithDeepSeek } = await import('./deepseek-ai-chat-provider')
      await completeWithDeepSeek(createEnv(), 'hello', { maxTokens: 99999 })
      expect(fetchMock).toHaveBeenCalled()
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('请求打到 gateway.ai.cloudflare.com 且带 BYOK 头', async () => {
    const fetchMock = mock(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      expect(url).toBe(
        'https://gateway.ai.cloudflare.com/v1/acc-test/yiveno/deepseek/chat/completions'
      )
      const headers = new Headers(init?.headers)
      expect(headers.get('cf-aig-authorization')).toBe('Bearer cf-aig-test-token')
      expect(headers.get('cf-aig-byok-alias')).toBe('yiveno-gateway-byok')
      expect(headers.has('authorization')).toBe(false)
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: 'gw-ok' }, finish_reason: 'stop' }]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    })

    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      const { completeWithDeepSeek } = await import('./deepseek-ai-chat-provider')
      const result = await completeWithDeepSeek(createEnv(), 'hello')
      expect(result.text).toBe('gw-ok')
      expect(fetchMock).toHaveBeenCalledTimes(1)
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('Gateway 401 不回退直连', async () => {
    const urls: string[] = []
    const fetchMock = mock(async (input: RequestInfo | URL) => {
      urls.push(String(input))
      return new Response(JSON.stringify({ error: { message: 'Unauthorized' } }), {
        status: 401,
        headers: { 'content-type': 'application/json' }
      })
    })

    const originalFetch = globalThis.fetch
    globalThis.fetch = fetchMock as unknown as typeof fetch

    try {
      const { completeWithDeepSeek } = await import('./deepseek-ai-chat-provider')
      await expect(completeWithDeepSeek(createEnv(), 'hello')).rejects.toThrow(
        'ai_gateway_unauthorized'
      )
      expect(urls).toHaveLength(1)
      expect(urls[0]).toContain('gateway.ai.cloudflare.com')
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})
