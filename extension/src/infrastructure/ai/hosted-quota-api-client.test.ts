import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { WorkerApiError } from '@/infrastructure/ai/worker-api-error'
import { resetSessionEpochForTests } from '@/core/identity/session-epoch'

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: vi.fn(async () => ({
    accountId: 'acct-1',
    boundAt: '2026-01-01T00:00:00.000Z'
  }))
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import {
  fetchHostedQuota,
  HostedQuotaFetchError,
  isHostedQuotaSnapshot,
  resetHostedQuotaBackoffForTests
} from './hosted-quota-api-client'

const fetchMock = vi.fn()
globalThis.fetch = fetchMock as unknown as typeof fetch

const quotaOkBody = {
  model: 'm',
  tier: 'free' as const,
  used: 1,
  limit: 60,
  remaining: 59,
  dailyUsed: 1,
  dailyLimit: 20,
  dailyRemaining: 19,
  monthKey: '2026-11'
}

beforeEach(() => {
  resetSessionEpochForTests()
})

describe('isHostedQuotaSnapshot', () => {
  const freeBase = {
    model: 'm',
    used: 1,
    limit: 60,
    remaining: 59,
    dailyUsed: 1,
    dailyLimit: 20,
    dailyRemaining: 19,
    monthKey: '2026-11'
  }

  it('放行 free / pro', () => {
    expect(isHostedQuotaSnapshot({ ...freeBase, tier: 'free' })).toBe(true)
    expect(isHostedQuotaSnapshot({ ...freeBase, tier: 'pro', limit: 600 })).toBe(true)
  })

  it('放行 anonymous（monthKey=lifetime + 可选 embed*）', () => {
    expect(
      isHostedQuotaSnapshot({
        model: 'm',
        tier: 'anonymous',
        used: 15,
        limit: 15,
        remaining: 0,
        dailyUsed: 15,
        dailyLimit: 15,
        dailyRemaining: 0,
        monthKey: 'lifetime',
        embedUsed: 3,
        embedLimit: 30,
        embedRemaining: 27
      })
    ).toBe(true)
  })

  it('anonymous 但 monthKey 非 lifetime → 拒绝', () => {
    expect(
      isHostedQuotaSnapshot({
        model: 'm',
        tier: 'anonymous',
        used: 1,
        limit: 15,
        remaining: 14,
        dailyUsed: 1,
        dailyLimit: 15,
        dailyRemaining: 14,
        monthKey: '2026-11'
      })
    ).toBe(false)
  })

  it('未知 tier → 拒绝（不误判为 free/pro）', () => {
    expect(isHostedQuotaSnapshot({ ...freeBase, tier: 'enterprise' })).toBe(false)
  })

  it('旧响应缺 resetsAt → 仍放行', () => {
    expect(isHostedQuotaSnapshot({ ...freeBase, tier: 'free' })).toBe(true)
  })

  it('resetsAt null → 放行（匿名终身档）', () => {
    expect(
      isHostedQuotaSnapshot({
        ...freeBase,
        tier: 'anonymous',
        monthKey: 'lifetime',
        resetsAt: null
      })
    ).toBe(true)
  })

  it('resetsAt 合法 ISO → 放行', () => {
    expect(
      isHostedQuotaSnapshot({
        ...freeBase,
        tier: 'free',
        resetsAt: '2027-01-01T00:00:00.000Z'
      })
    ).toBe(true)
  })

  it('resetsAt 非法类型 → 拒绝', () => {
    expect(isHostedQuotaSnapshot({ ...freeBase, tier: 'free', resetsAt: 123 })).toBe(false)
    expect(isHostedQuotaSnapshot({ ...freeBase, tier: 'free', resetsAt: {} })).toBe(false)
    expect(isHostedQuotaSnapshot({ ...freeBase, tier: 'free', resetsAt: 'not-iso' })).toBe(false)
  })
})

describe('fetchHostedQuota · 失败分支', () => {
  beforeEach(async () => {
    await resetHostedQuotaBackoffForTests()
    fetchMock.mockReset()
    vi.useRealTimers()
  })

  afterEach(async () => {
    vi.useRealTimers()
    await resetHostedQuotaBackoffForTests()
    fetchMock.mockReset()
  })

  it('!ok 抛 WorkerApiError 且 message 为裸码；detail 含路径', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Internal Server Error', requestId: 'rid-1' }), {
        status: 500,
        headers: { 'content-type': 'application/json', 'x-request-id': 'hdr-1' }
      })
    )
    await expect(fetchHostedQuota('tok')).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(WorkerApiError)
      const e = err as WorkerApiError
      expect(e.message).toBe('Internal Server Error')
      expect(e.requestId).toBe('rid-1')
      expect(e.detail).toContain('rid-1')
      expect(e.detail).toContain('/api/ai/hosted/quota')
      expect(e.status).toBe(500)
      return true
    })
  })

  it('TypeError Failed to fetch → network', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(fetchHostedQuota('tok')).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(HostedQuotaFetchError)
      const e = err as HostedQuotaFetchError
      expect(e.failureKind).toBe('network')
      expect(e.detail).toContain('/api/ai/hosted/quota')
      return true
    })
  })

  it('DOMException TimeoutError → timeout', async () => {
    fetchMock.mockRejectedValueOnce(
      new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    )
    await expect(fetchHostedQuota('tok')).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(HostedQuotaFetchError)
      const e = err as HostedQuotaFetchError
      expect(e.failureKind).toBe('timeout')
      expect(e.detail).toContain('/api/ai/hosted/quota')
      return true
    })
  })

  it('DOMException AbortError → aborted，且下一次仍发请求', async () => {
    fetchMock.mockRejectedValueOnce(new DOMException('Aborted', 'AbortError'))
    await expect(fetchHostedQuota('tok')).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(HostedQuotaFetchError)
      expect((err as HostedQuotaFetchError).failureKind).toBe('aborted')
      return true
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(quotaOkBody), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    )
    await expect(fetchHostedQuota('tok')).resolves.toMatchObject({ tier: 'free' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('200 但 body 空对象 → invalid_response', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({}), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    )
    await expect(fetchHostedQuota('tok')).rejects.toSatisfy((err: unknown) => {
      expect(err).toBeInstanceOf(HostedQuotaFetchError)
      const e = err as HostedQuotaFetchError
      expect(e.failureKind).toBe('invalid_response')
      expect(e.message).toBe('invalid_hosted_quota_response')
      expect(e.status).toBe(200)
      expect(e.detail).toContain('/api/ai/hosted/quota')
      return true
    })
  })

  it('fetch 调用含 AbortSignal', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(quotaOkBody), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    )
    await fetchHostedQuota('tok')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('network 退避：窗口内不发请求；推进后恢复；二次失败更长窗口；成功后清除', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-29T10:00:00.000Z'))

    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))

    await expect(fetchHostedQuota('tok')).rejects.toMatchObject({ failureKind: 'network' })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // 窗口内（30s）：不发请求
    await expect(fetchHostedQuota('tok')).rejects.toMatchObject({ failureKind: 'network' })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // 推进 31s → 恢复发请求并再次失败 → consecutiveFailures=2 → 退避 60s
    vi.advanceTimersByTime(31_000)
    await expect(fetchHostedQuota('tok')).rejects.toMatchObject({ failureKind: 'network' })
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // 再推进 31s（距第二次失败仅 31s < 60s）→ 仍不发请求
    vi.advanceTimersByTime(31_000)
    await expect(fetchHostedQuota('tok')).rejects.toMatchObject({ failureKind: 'network' })
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // 再推进满 61s 窗口（从第二次失败起共 31+30=61s ≥ 60s）
    vi.advanceTimersByTime(30_000)
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(quotaOkBody), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    )
    await expect(fetchHostedQuota('tok')).resolves.toMatchObject({ tier: 'free' })
    expect(fetchMock).toHaveBeenCalledTimes(3)

    // 成功清退避 → 紧接着立即发请求
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(quotaOkBody), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    )
    await expect(fetchHostedQuota('tok')).resolves.toMatchObject({ tier: 'free' })
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })
})
