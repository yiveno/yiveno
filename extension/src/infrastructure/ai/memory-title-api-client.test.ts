import { afterEach, describe, expect, it, vi } from 'vitest'

const { getWorkerApiAccessTokenMock } = vi.hoisted(() => ({
  getWorkerApiAccessTokenMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: getWorkerApiAccessTokenMock
}))

import { requestMemoryTitleComplete } from './memory-title-api-client'

const originalFetch = globalThis.fetch

afterEach(() => {
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
})

describe('requestMemoryTitleComplete', () => {
  it('无 token → enrichment_title_missing_auth 且不发 fetch', async () => {
    getWorkerApiAccessTokenMock.mockResolvedValue(null)
    const fetchMock = vi.fn()
    globalThis.fetch = fetchMock as typeof fetch

    await expect(requestMemoryTitleComplete({ text: 'enough body' })).rejects.toThrow(
      'enrichment_title_missing_auth'
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('成功返回 title；配额失败抛错供静默降级', async () => {
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_test_token')
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ title: 'Concrete proposition' }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'quota_exceeded' }), {
          status: 429,
          headers: { 'content-type': 'application/json' }
        })
      )
    globalThis.fetch = fetchMock as typeof fetch

    const ok = await requestMemoryTitleComplete(
      { text: 'enough body text' },
      'http://localhost:8787'
    )
    expect(ok.title).toBe('Concrete proposition')
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer ydt_test_token')
    expect(fetchMock.mock.calls[0]?.[0]).toBe('http://localhost:8787/api/ai/enrichment/title')

    await expect(
      requestMemoryTitleComplete({ text: 'enough body text' }, 'http://localhost:8787')
    ).rejects.toThrow('quota_exceeded')
  })
})
