/**
 * 称呼拉取：代际失效有界重试。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

const fetchPreferredNameMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/messaging/background-client', () => ({
  fetchPreferredName: (...args: unknown[]) => fetchPreferredNameMock(...args)
}))

import {
  fetchPreferredNameWithGenerationRetry,
  isSessionGenerationInvalidatedError
} from '@/infrastructure/messaging/preferred-name-generation-retry'

describe('preferred-name-generation-retry', () => {
  afterEach(() => {
    fetchPreferredNameMock.mockReset()
  })

  it('识别 session_generation_invalidated', () => {
    expect(
      isSessionGenerationInvalidatedError({
        ok: false,
        errorCode: 'PREFERRED_NAME_UPDATE_FAILED',
        error: 'session_generation_invalidated'
      })
    ).toBe(true)
    expect(isSessionGenerationInvalidatedError({ ok: true, preferredName: 'Ada' })).toBe(false)
  })

  it('登录入口：invalidated 后仍 eligible → 重试 1 次成功', async () => {
    fetchPreferredNameMock
      .mockResolvedValueOnce({
        ok: false,
        errorCode: 'PREFERRED_NAME_UPDATE_FAILED',
        error: 'session_generation_invalidated'
      })
      .mockResolvedValueOnce({ ok: true, preferredName: 'Ada' })

    const response = await fetchPreferredNameWithGenerationRetry({
      isStillEligible: () => true
    })
    expect(response).toEqual({ ok: true, preferredName: 'Ada' })
    expect(fetchPreferredNameMock).toHaveBeenCalledTimes(2)
  })

  it('退登入口：invalidated 后 eligible=false → 不重试', async () => {
    fetchPreferredNameMock.mockResolvedValueOnce({
      ok: false,
      errorCode: 'PREFERRED_NAME_UPDATE_FAILED',
      error: 'session_generation_invalidated'
    })

    const response = await fetchPreferredNameWithGenerationRetry({
      isStillEligible: () => false
    })
    expect(response.ok).toBe(false)
    expect(fetchPreferredNameMock).toHaveBeenCalledTimes(1)
  })

  it('代际连跳：第二次仍 invalidated → 停（不第三次）', async () => {
    fetchPreferredNameMock.mockResolvedValue({
      ok: false,
      errorCode: 'PREFERRED_NAME_UPDATE_FAILED',
      error: 'session_generation_invalidated'
    })

    const response = await fetchPreferredNameWithGenerationRetry({
      isStillEligible: () => true
    })
    expect(response.ok).toBe(false)
    expect(fetchPreferredNameMock).toHaveBeenCalledTimes(2)
  })
})
