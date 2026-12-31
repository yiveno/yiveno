import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { getWorkerApiAccessTokenMock } = vi.hoisted(() => ({
  getWorkerApiAccessTokenMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: getWorkerApiAccessTokenMock
}))

import { buildMergedMemoryEnrichment } from '@/application/memory/build-merged-memory-enrichment'

describe('buildMergedMemoryEnrichment', () => {
  beforeEach(() => {
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_test_token')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('默认仅规则路径', async () => {
    const result = await buildMergedMemoryEnrichment({
      source: {
        title: 'Why Hitler still matters - BBC',
        url: 'https://www.youtube.com/watch?v=x',
        domain: 'youtube.com'
      }
    })
    expect(result.path).toBe('rule_only')
    expect(result.proposal).toBeNull()
    // watch+v 结构形态钉 video（非 host 名单）；仍不发明 entity
    expect(result.merged.tags).toContain('video')
    expect(result.merged.entities).toEqual([])
  })

  it('LLM 成功时走 rule_plus_llm', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              proposal: {
                objectType: 'video',
                keywords: ['war', 'documentary'],
                entities: ['BBC'],
                summary: 'WWII related BBC video'
              },
              providerId: 'deepseek',
              model: 'deepseek-flash',
              tokensUsed: 20
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
      )
    )

    const result = await buildMergedMemoryEnrichment({
      source: {
        title: 'Why Hitler still matters',
        url: 'https://www.youtube.com/watch?v=x',
        domain: 'youtube.com'
      },
      requestLlmProposal: true
    })
    expect(result.path).toBe('rule_plus_llm')
    expect(result.proposal?.keywords).toEqual(expect.arrayContaining(['war', 'documentary']))
    expect(result.merged.keywords).toEqual(expect.arrayContaining(['war', 'documentary']))
    expect(result.merged.entities).toEqual(expect.arrayContaining(['BBC']))
    expect(result.merged.summary).toBe('WWII related BBC video')
  })

  it('LLM 失败降级规则', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network_down')
      })
    )

    const result = await buildMergedMemoryEnrichment({
      source: {
        title: 'Lo-fi',
        url: 'https://www.youtube.com/watch?v=y',
        domain: 'youtube.com'
      },
      requestLlmProposal: true
    })
    expect(result.path).toBe('llm_failed_degraded')
    // 降级规则：watch+v 形态仍钉 video（非 host 名单）
    expect(result.merged.tags).toContain('video')
  })

  it('日配额耗尽时返回 quota_exceeded', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: 'quota_exceeded', used: 80, limit: 80 }), {
            status: 429,
            headers: { 'content-type': 'application/json' }
          })
      )
    )

    const result = await buildMergedMemoryEnrichment({
      source: {
        title: 'Some long enough bookmark title',
        url: 'https://example.com/a',
        domain: 'example.com'
      },
      requestLlmProposal: true
    })
    expect(result.path).toBe('quota_exceeded')
    expect(result.proposal).toBeNull()
  })

  it('无 auth token → llm_failed_degraded（enrichment_missing_auth）', async () => {
    getWorkerApiAccessTokenMock.mockResolvedValue(null)
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const result = await buildMergedMemoryEnrichment({
      source: {
        title: 'No token case',
        url: 'https://example.com/b',
        domain: 'example.com'
      },
      requestLlmProposal: true
    })
    expect(result.path).toBe('llm_failed_degraded')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
