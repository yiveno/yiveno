/**
 * account-context-api-client：成功解析 / 401·403 / 非法 body。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/infrastructure/data-service/api-env', () => ({
  getDataServiceApiEnv: () => 'http://localhost:8787'
}))

import {
  AccountContextHttpError,
  fetchAccountContext
} from '@/infrastructure/data-service/account-context-api-client'

const accountId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const token = 'ydt_' + 'a'.repeat(64)

describe('account-context-api-client', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        return new Response('not_found', { status: 404 })
      })
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('成功 → 解析 AccountContextData；默认零 reconcile 查询', async () => {
    const fetchMock = globalThis.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            identity: { valid: true, userId: accountId },
            subscription: {
              isPro: false,
              tier: 'free',
              status: 'inactive',
              currentPeriodEnd: null,
              cancelAtPeriodEnd: false,
              planId: null
            },
            subscriptionError: null,
            preferredName: 'Ada',
            preferredNameError: null
          }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    )
    const data = await fetchAccountContext(token)
    expect(data.identity.valid).toBe(true)
    expect(data.preferredName).toBe('Ada')
    expect(String(fetchMock.mock.calls[0]![0])).toBe('http://localhost:8787/api/account/context')
  })

  it('reconcile=true → 带 ?reconcile=1', async () => {
    const fetchMock = globalThis.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: {
            identity: { valid: true, userId: accountId },
            subscription: null,
            subscriptionError: null,
            preferredName: null,
            preferredNameError: null
          }
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    )
    await fetchAccountContext(token, { reconcile: true })
    expect(String(fetchMock.mock.calls[0]![0])).toContain('?reconcile=1')
  })

  it('401 → AccountContextHttpError', async () => {
    const fetchMock = globalThis.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 })
    )
    await expect(fetchAccountContext(token)).rejects.toBeInstanceOf(AccountContextHttpError)
  })

  it('非法 body → 抛 FetchFailureError 类错误', async () => {
    const fetchMock = globalThis.fetch as ReturnType<typeof vi.fn>
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { nope: true } }), { status: 200 })
    )
    await expect(fetchAccountContext(token)).rejects.toThrow()
  })
})
