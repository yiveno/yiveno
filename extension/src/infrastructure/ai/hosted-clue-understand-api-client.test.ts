import { afterEach, describe, expect, it, vi } from 'vitest'

import { HostedCompleteError } from '@/core/recall/understand/clue-llm-failure-kind'
import { classifyExpectedFailureFamily } from '@/infrastructure/debug/link-failure-rate/expected-cause'
import { setLinkFailureRateHook } from '@/infrastructure/dev-hooks/link-failure-rate-hook'
import {
  createHostedClueUnderstandApiCompleter,
  createHostedClueUnderstandApiCompleterDetailed
} from './hosted-clue-understand-api-client'

const messages = [{ role: 'user' as const, content: 'hi' }]
const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
  setLinkFailureRateHook(null)
  vi.restoreAllMocks()
})

describe('createHostedClueUnderstandApiCompleter temperature 透传', () => {
  it('请求体 temperature 取 options.temperature ?? 0', async () => {
    const fetchMock = vi.fn().mockImplementation(
      async () =>
        new Response(JSON.stringify({ text: 'ok' }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
    )
    globalThis.fetch = fetchMock as typeof fetch

    const complete = createHostedClueUnderstandApiCompleter(
      async () => 'token',
      'http://localhost:8787'
    )
    await complete(messages, { taskKind: 'nlu', temperature: 0.8 })
    const body = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string)
    expect(body.temperature).toBe(0.8)

    await complete(messages, { taskKind: 'nlu' })
    const bodyDefault = JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string)
    expect(bodyDefault.temperature).toBe(0)
  })
})

describe('createHostedClueUnderstandApiCompleter 429 tier', () => {
  it('429 + anonymous → anonymous_quota_exhausted', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: 'quota_exceeded',
          tier: 'anonymous',
          used: 15,
          limit: 15,
          dailyUsed: 15,
          dailyLimit: 15
        }),
        { status: 429, headers: { 'content-type': 'application/json' } }
      )
    ) as typeof fetch

    const complete = createHostedClueUnderstandApiCompleter(
      async () => 'token',
      'http://localhost:8787'
    )
    await expect(complete(messages, { taskKind: 'nlu' })).rejects.toMatchObject({
      kind: 'anonymous_quota_exhausted',
      name: 'HostedCompleteError'
    })
  })

  it('429 + free → quota_monthly（不变）', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: 'quota_exceeded',
          tier: 'free',
          used: 60,
          limit: 60,
          dailyUsed: 5,
          dailyLimit: 20
        }),
        { status: 429, headers: { 'content-type': 'application/json' } }
      )
    ) as typeof fetch

    const complete = createHostedClueUnderstandApiCompleter(
      async () => 'token',
      'http://localhost:8787'
    )
    await expect(complete(messages, { taskKind: 'nlu' })).rejects.toMatchObject({
      kind: 'quota_monthly'
    })
  })
})

describe('createHostedClueUnderstandApiCompleter 500 failureKind', () => {
  it('failureKind=timeout → HostedCompleteError.kind=timeout（非 provider_error）', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: 'hosted_complete_failed',
          failureKind: 'timeout',
          retryable: true,
          providerStatus: 408,
          vendorCode: 'deadline',
          latencyMs: 4501
        }),
        { status: 500, headers: { 'content-type': 'application/json' } }
      )
    ) as typeof fetch

    const complete = createHostedClueUnderstandApiCompleter(
      async () => 'token',
      'http://localhost:8787'
    )
    await expect(complete(messages, { taskKind: 'nlu' })).rejects.toMatchObject({
      name: 'HostedCompleteError',
      kind: 'timeout',
      providerStatus: 408,
      vendorCode: 'deadline',
      retryable: true
    })
  })

  it('failureKind=upstream_5xx → provider_error + 归因字段', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: 'hosted_complete_failed',
          failureKind: 'upstream_5xx',
          retryable: true,
          providerStatus: 503
        }),
        { status: 500, headers: { 'content-type': 'application/json' } }
      )
    ) as typeof fetch

    const complete = createHostedClueUnderstandApiCompleter(
      async () => 'token',
      'http://localhost:8787'
    )
    await expect(complete(messages, { taskKind: 'nlu' })).rejects.toMatchObject({
      kind: 'provider_error',
      providerStatus: 503,
      retryable: true,
      workerFailureKind: 'upstream_5xx'
    })
  })
})

describe('createHostedClueUnderstandApiCompleter abort / timeout / json', () => {
  it('AbortError → probeCause=aborted，探针剔除；真 TimeoutError → timeout 计入', async () => {
    const causes: string[] = []
    setLinkFailureRateHook(input => {
      if (!input.ok && input.cause) {
        causes.push(input.cause)
      }
    })

    globalThis.fetch = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('Aborted', 'AbortError'))
      .mockRejectedValueOnce(
        new DOMException('The operation was aborted due to timeout', 'TimeoutError')
      ) as typeof fetch

    const complete = createHostedClueUnderstandApiCompleter(
      async () => 'token',
      'http://localhost:8787'
    )

    await expect(complete(messages, { taskKind: 'nlu' })).rejects.toMatchObject({
      kind: 'timeout',
      probeCause: 'aborted'
    })
    await expect(complete(messages, { taskKind: 'nlu' })).rejects.toMatchObject({
      kind: 'timeout'
    })

    expect(causes).toEqual(['aborted', 'timeout'])
    expect(classifyExpectedFailureFamily({ cause: 'aborted' })).toBe('aborted')
    expect(classifyExpectedFailureFamily({ cause: 'timeout' })).toBeNull()
  })

  it('response.json 挂起 + AbortSignal → aborted 分类', async () => {
    const abortController = new AbortController()
    let jsonStarted = false
    globalThis.fetch = vi.fn().mockImplementation(async () => {
      return {
        ok: true,
        status: 200,
        json: () => {
          jsonStarted = true
          return new Promise(() => {
            // 永不 resolve；靠外层 signal race 拒约
          })
        }
      } as Response
    }) as typeof fetch

    const complete = createHostedClueUnderstandApiCompleter(
      async () => 'token',
      'http://localhost:8787'
    )
    const pending = complete(messages, {
      taskKind: 'nlu',
      signal: abortController.signal
    })
    // 等 json 挂起后再 abort（避免 abort 抢在 fetch 返回前）
    await vi.waitFor(() => {
      expect(jsonStarted).toBe(true)
    })
    abortController.abort()
    await expect(pending).rejects.toBeInstanceOf(HostedCompleteError)
    await expect(pending).rejects.toMatchObject({ probeCause: 'aborted' })
  })

  it('试用 ytt_ 401 → auth + authSurface=trial', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: 'invalid_token', reason: 'unknown' }), {
        status: 401,
        headers: { 'content-type': 'application/json' }
      })
    ) as typeof fetch

    const complete = createHostedClueUnderstandApiCompleter(
      async () => 'ytt_' + 'a'.repeat(64),
      'http://localhost:8787'
    )
    await expect(complete(messages, { taskKind: 'nlu' })).rejects.toMatchObject({
      kind: 'auth',
      authSurface: 'trial'
    })
  })
})

describe('createHostedClueUnderstandApiCompleterDetailed', () => {
  it('透传 Worker 拆分 prompt/completion token', async () => {
    const fetchMock = vi.fn().mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            text: 'ok',
            tokensUsed: 40,
            promptTokens: 25,
            completionTokens: 15
          }),
          {
            status: 200,
            headers: { 'content-type': 'application/json' }
          }
        )
    )
    globalThis.fetch = fetchMock as typeof fetch

    const detailed = createHostedClueUnderstandApiCompleterDetailed(
      async () => 'token',
      'http://localhost:8787'
    )
    const result = await detailed(messages, { taskKind: 'nlu' })
    expect(result.text).toBe('ok')
    expect(result.usage).toEqual({
      promptTokens: 25,
      completionTokens: 15,
      totalTokens: 40
    })
  })
})
