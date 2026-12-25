import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fetchMock = vi.fn()
globalThis.fetch = fetchMock as unknown as typeof fetch

const scheduleHostedQuotaActionBackfillMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/data-service/schedule-hosted-quota-backfill', () => ({
  scheduleHostedQuotaActionBackfill: (...args: unknown[]) =>
    scheduleHostedQuotaActionBackfillMock(...args)
}))

import {
  clearEmbedCacheForTests,
  requestWorkerEmbeddings,
  WORKER_EMBED_FETCH_TIMEOUT_MS
} from '@/infrastructure/ai/embed-api-client'
import { WorkerApiError } from '@/infrastructure/ai/worker-api-error'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'
import { logger } from '@/infrastructure/logging/logger'

const TOKEN = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEyMyJ9.aaaaaaaaaaaa'
const TEXT = 'manifest v3'
const VECTOR = new Array(1024).fill(0).map((_, i) => i / 1024)

function okResponse(embeddings: number[][]): Response {
  return new Response(
    JSON.stringify({
      success: true,
      data: { model: '@cf/baai/bge-m3', dim: 1024, embeddings }
    }),
    { status: 200, headers: { 'content-type': 'application/json' } }
  )
}

function errorResponse(status = 401, code = 'unauthorized'): Response {
  return new Response(JSON.stringify({ success: false, error: code }), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

describe('requestWorkerEmbeddings · 缓存行为（A2）', () => {
  beforeEach(() => {
    clearEmbedCacheForTests()
    fetchMock.mockReset()
    scheduleHostedQuotaActionBackfillMock.mockReset()
  })

  afterEach(() => {
    clearEmbedCacheForTests()
  })

  it('P2-03：空输入拒发', async () => {
    await expect(requestWorkerEmbeddings(TOKEN, [])).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(FetchFailureError)
      expect((err as FetchFailureError).message).toBe('empty_embed_input')
      return true
    })
    await expect(requestWorkerEmbeddings(TOKEN, ['  '])).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(FetchFailureError)
      expect((err as FetchFailureError).message).toBe('empty_embed_input')
      return true
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('P2-03：空向量 / 维度不符拒收', async () => {
    fetchMock.mockResolvedValueOnce(okResponse([[]]))
    await expect(requestWorkerEmbeddings(TOKEN, [TEXT])).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(FetchFailureError)
      expect((err as FetchFailureError).message).toBe('empty_embedding')
      return true
    })
    clearEmbedCacheForTests()
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: { model: '@cf/baai/bge-m3', dim: 1024, embeddings: [VECTOR.slice(0, 8)] }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    )
    await expect(requestWorkerEmbeddings(TOKEN, [TEXT])).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(FetchFailureError)
      expect((err as FetchFailureError).message).toBe('embed_vector_dim_mismatch')
      return true
    })
  })

  it('首次请求：调 fetch 并写入缓存', async () => {
    fetchMock.mockResolvedValueOnce(okResponse([VECTOR]))
    const result = await requestWorkerEmbeddings(TOKEN, [TEXT])
    expect(result.embeddings).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('fetch 带 AbortSignal（硬超时常量）', async () => {
    fetchMock.mockResolvedValueOnce(okResponse([VECTOR]))
    await requestWorkerEmbeddings(TOKEN, [TEXT])
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit
    expect(init.signal).toBeInstanceOf(AbortSignal)
    expect(WORKER_EMBED_FETCH_TIMEOUT_MS).toBe(10_000)
  })

  it('TimeoutError 拒绝时错误分类为 timeout', async () => {
    const timeoutErr = new Error('The operation was aborted due to timeout')
    timeoutErr.name = 'TimeoutError'
    fetchMock.mockRejectedValueOnce(timeoutErr)
    await expect(requestWorkerEmbeddings(TOKEN, [TEXT])).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(FetchFailureError)
      expect((err as FetchFailureError).failureKind).toBe('timeout')
      return true
    })
  })

  it('response body 阶段超时归 timeout 不是 invalid_response；不写缓存', async () => {
    const timeoutErr = new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => {
        throw timeoutErr
      }
    })
    await expect(requestWorkerEmbeddings(TOKEN, [TEXT])).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(FetchFailureError)
      expect((err as FetchFailureError).failureKind).toBe('timeout')
      return true
    })
    // 超时未写缓存：下次仍走网络
    fetchMock.mockResolvedValueOnce(okResponse([VECTOR]))
    await requestWorkerEmbeddings(TOKEN, [TEXT])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('同文本 5min 内再次请求：零 fetch，命中缓存', async () => {
    fetchMock.mockResolvedValueOnce(okResponse([VECTOR]))
    await requestWorkerEmbeddings(TOKEN, [TEXT])
    // 第二次同 clue：缓存路径，零网络
    const result = await requestWorkerEmbeddings(TOKEN, [TEXT])
    expect(fetchMock).toHaveBeenCalledTimes(1) // 第二次没触发
    expect(result.embeddings[0]).toEqual(VECTOR)
  })

  it('不同文本：分别缓存，分别 fetch', async () => {
    fetchMock.mockResolvedValueOnce(okResponse([VECTOR]))
    fetchMock.mockResolvedValueOnce(okResponse([VECTOR.slice()]))
    await requestWorkerEmbeddings(TOKEN, ['manifest v3'])
    await requestWorkerEmbeddings(TOKEN, ['cloudflare workers'])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    // 再来一次第一次的文本：仍应命中缓存
    await requestWorkerEmbeddings(TOKEN, ['manifest v3'])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('请求失败：不污染缓存，下次重试仍走网络', async () => {
    fetchMock.mockResolvedValueOnce(errorResponse(500, 'server_error'))
    await expect(requestWorkerEmbeddings(TOKEN, [TEXT])).rejects.toThrow('server_error')
    // 下次同文本仍需走网络（因为失败未写缓存）
    fetchMock.mockResolvedValueOnce(okResponse([VECTOR]))
    const result = await requestWorkerEmbeddings(TOKEN, [TEXT])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(result.embeddings[0]).toEqual(VECTOR)
  })

  it('!ok 抛 WorkerApiError 且 message 仍为裸码', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: 'quota_exceeded',
          tier: 'free',
          used: 100,
          limit: 100,
          remaining: 0
        }),
        { status: 429, headers: { 'content-type': 'application/json' } }
      )
    )
    await expect(requestWorkerEmbeddings(TOKEN, [TEXT])).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(WorkerApiError)
      const e = err as WorkerApiError
      expect(e.message).toBe('quota_exceeded')
      expect(e.detail).toContain('free')
      expect(e.status).toBe(429)
      return true
    })
  })

  it('正式账号 embed 429：顶层 used/limit 零 hosted 配额回填', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: 'quota_exceeded',
          tier: 'free',
          used: 100,
          limit: 100,
          remaining: 0
        }),
        { status: 429, headers: { 'content-type': 'application/json' } }
      )
    )
    await expect(requestWorkerEmbeddings(TOKEN, [TEXT])).rejects.toBeInstanceOf(WorkerApiError)
    expect(scheduleHostedQuotaActionBackfillMock).not.toHaveBeenCalled()
  })

  it('试用 embed 429：tier=trial 才回填', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: 'quota_exceeded',
          tier: 'trial',
          used: 30,
          limit: 30,
          remaining: 0
        }),
        { status: 429, headers: { 'content-type': 'application/json' } }
      )
    )
    await expect(requestWorkerEmbeddings(TOKEN, [TEXT])).rejects.toBeInstanceOf(WorkerApiError)
    expect(scheduleHostedQuotaActionBackfillMock).toHaveBeenCalledTimes(1)
  })

  it('不同 token 隔离缓存：tokenA 的命中不污染 tokenB', async () => {
    fetchMock.mockResolvedValueOnce(okResponse([VECTOR]))
    await requestWorkerEmbeddings(TOKEN, [TEXT])
    const otherToken = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTQ1NiJ9.bbbbbbbbbbbb'
    fetchMock.mockResolvedValueOnce(okResponse([VECTOR.slice()]))
    await requestWorkerEmbeddings(otherToken, [TEXT])
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('多文本批量：部分缓存命中时只请求缺失部分', async () => {
    fetchMock.mockResolvedValueOnce(okResponse([VECTOR]))
    await requestWorkerEmbeddings(TOKEN, ['cached text'])
    // 第二次：1 个 cached + 1 个 fresh
    fetchMock.mockResolvedValueOnce(okResponse([VECTOR.slice()]))
    await requestWorkerEmbeddings(TOKEN, ['cached text', 'fresh text'])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    // 验证第二次 fetch 只发了 1 个文本
    const secondCallBody = JSON.parse(fetchMock.mock.calls[1]?.[1]?.body as string)
    expect(secondCallBody.texts).toEqual(['fresh text'])
  })

  it('cache 容量上限 64 条：超出后淘汰最早条目', async () => {
    // 模拟 65 个不同文本：只填第一条时 cache hit 0；第二条时 cache miss 1；
    // ...第 65 条时应有 1 条被淘汰
    fetchMock.mockImplementation(async (_url, init) => {
      const body = JSON.parse(init?.body as string)
      return okResponse(body.texts.map(() => VECTOR.slice()))
    })
    for (let i = 0; i < 65; i++) {
      await requestWorkerEmbeddings(TOKEN, [`text-${i}`])
    }
    expect(fetchMock).toHaveBeenCalledTimes(65)
    // 重新查 text-0（最早）：应触发 fetch（已被淘汰）
    await requestWorkerEmbeddings(TOKEN, ['text-0'])
    expect(fetchMock).toHaveBeenCalledTimes(66)
    // 重新查 text-64（最新）：应命中
    await requestWorkerEmbeddings(TOKEN, ['text-64'])
    expect(fetchMock).toHaveBeenCalledTimes(66) // 没增加
  })
})

describe('requestWorkerEmbeddings · 瞬时失败日志级别', () => {
  beforeEach(() => {
    clearEmbedCacheForTests()
    fetchMock.mockReset()
    scheduleHostedQuotaActionBackfillMock.mockReset()
  })

  afterEach(() => {
    clearEmbedCacheForTests()
    vi.restoreAllMocks()
  })

  it('开关开 + timeout：只记 info，不记 error', async () => {
    const infoSpy = vi.spyOn(logger, 'info')
    const errorSpy = vi.spyOn(logger, 'error')
    const timeoutErr = new Error('The operation was aborted due to timeout')
    timeoutErr.name = 'TimeoutError'
    fetchMock.mockRejectedValueOnce(timeoutErr)

    await expect(
      requestWorkerEmbeddings(TOKEN, [TEXT], WORKER_EMBED_FETCH_TIMEOUT_MS, {
        logTransientFailureAsInfo: true
      })
    ).rejects.toBeInstanceOf(FetchFailureError)

    expect(
      infoSpy.mock.calls.some(call => String(call[1]).includes('Worker embed 请求：失败'))
    ).toBe(true)
    expect(
      errorSpy.mock.calls.some(call => String(call[1]).includes('Worker embed 请求：失败'))
    ).toBe(false)
  })

  it('开关开 + quota：仍记 error', async () => {
    const errorSpy = vi.spyOn(logger, 'error')
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: 'quota_exceeded',
          tier: 'free',
          used: 100,
          limit: 100,
          remaining: 0
        }),
        { status: 429, headers: { 'content-type': 'application/json' } }
      )
    )

    await expect(
      requestWorkerEmbeddings(TOKEN, [TEXT], WORKER_EMBED_FETCH_TIMEOUT_MS, {
        logTransientFailureAsInfo: true
      })
    ).rejects.toBeInstanceOf(WorkerApiError)

    expect(
      errorSpy.mock.calls.some(call => String(call[1]).includes('Worker embed 请求：失败'))
    ).toBe(true)
  })

  it('开关关 + timeout：仍记 error', async () => {
    const errorSpy = vi.spyOn(logger, 'error')
    const timeoutErr = new Error('The operation was aborted due to timeout')
    timeoutErr.name = 'TimeoutError'
    fetchMock.mockRejectedValueOnce(timeoutErr)

    await expect(requestWorkerEmbeddings(TOKEN, [TEXT])).rejects.toBeInstanceOf(FetchFailureError)

    expect(
      errorSpy.mock.calls.some(call => String(call[1]).includes('Worker embed 请求：失败'))
    ).toBe(true)
  })

  it('开关开 + ai_run_failed：只记 info，不记 error', async () => {
    const infoSpy = vi.spyOn(logger, 'info')
    const errorSpy = vi.spyOn(logger, 'error')
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'embed_failed', cause: 'ai_run_failed' }), {
        status: 502,
        headers: { 'content-type': 'application/json' }
      })
    )

    await expect(
      requestWorkerEmbeddings(TOKEN, [TEXT], WORKER_EMBED_FETCH_TIMEOUT_MS, {
        logTransientFailureAsInfo: true
      })
    ).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(WorkerApiError)
      expect((err as WorkerApiError).code).toBe('embed_failed')
      expect((err as WorkerApiError).cause).toBe('ai_run_failed')
      return true
    })

    expect(
      infoSpy.mock.calls.some(call => String(call[1]).includes('Worker embed 请求：失败'))
    ).toBe(true)
    expect(
      errorSpy.mock.calls.some(call => String(call[1]).includes('Worker embed 请求：失败'))
    ).toBe(false)
  })
})
