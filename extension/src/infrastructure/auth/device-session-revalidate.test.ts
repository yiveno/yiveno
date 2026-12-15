import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/infrastructure/auth/auth-validation-timestamp', () => ({
  markAuthValidatedNow: vi.fn(async () => undefined),
  shouldRevalidateAuthSession: vi.fn(async () => true)
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

import { shouldRevalidateAuthSession } from '@/infrastructure/auth/auth-validation-timestamp'
import {
  DEVICE_SESSION_PROBE_TIMEOUT_MS,
  revalidateDeviceSession
} from '@/infrastructure/auth/device-session-revalidate'

const session = {
  deviceToken: 'ydt_' + 't'.repeat(64),
  deviceId: '33333333-3333-4333-8333-333333333333',
  userId: '22222222-2222-4222-8222-222222222222',
  createdAt: '2026-11-20T08:00:00.000Z'
}

describe('revalidateDeviceSession', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.example.com')
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('401 → invalid', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 401,
        json: async () => ({ error: 'invalid_token' })
      }))
    )
    const result = await revalidateDeviceSession(session, { force: true })
    expect(result).toEqual({ status: 'invalid', reason: 'device_token_unauthorized' })
  })

  it('非 401 错误 → uncertain', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 503,
        json: async () => ({ error: 'unavailable' })
      }))
    )
    const result = await revalidateDeviceSession(session, { force: true })
    expect(result).toEqual({ status: 'uncertain', reason: 'http_503' })
  })

  it('200 → valid', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ success: true, data: { isPro: false } })
      }))
    )
    const result = await revalidateDeviceSession(session, { force: true })
    expect(result).toEqual({ status: 'valid', session })
  })

  it('节流窗内非 force → skipped，零网络', async () => {
    vi.mocked(shouldRevalidateAuthSession).mockResolvedValueOnce(false)
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const result = await revalidateDeviceSession(session)
    expect(result).toEqual({ status: 'skipped' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('节流窗外非 force → 探活一次', async () => {
    vi.mocked(shouldRevalidateAuthSession).mockResolvedValueOnce(true)
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ success: true })
    }))
    vi.stubGlobal('fetch', fetchMock)
    const result = await revalidateDeviceSession(session)
    expect(result).toEqual({ status: 'valid', session })
    expect(fetchMock).toHaveBeenCalledOnce()
  })

  it('fetch 永不返回 → 超时 uncertain（保留登录态）', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        return new Promise((_resolve, reject) => {
          const signal = init?.signal
          if (!signal) {
            return
          }
          const onAbort = () => {
            const err = new Error('The operation was aborted')
            err.name = 'AbortError'
            reject(err)
          }
          if (signal.aborted) {
            onAbort()
            return
          }
          signal.addEventListener('abort', onAbort, { once: true })
        })
      })
    )

    const pending = revalidateDeviceSession(session, { force: true })
    await vi.advanceTimersByTimeAsync(DEVICE_SESSION_PROBE_TIMEOUT_MS)
    const result = await pending
    expect(result).toEqual({ status: 'uncertain', reason: 'device_probe_timeout' })
  })
})
