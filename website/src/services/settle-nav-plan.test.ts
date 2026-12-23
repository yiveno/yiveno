/**
 * 顶栏档位 settle：pending→pro/free；超时/失败不写假 Free 缓存。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  clearNavIsProCache,
  readNavIsProCache,
  subscribeNavIsProCacheChanged
} from './nav-pro-badge-cache'
import { settleNavPlan } from './settle-nav-plan'
import type { SubscriptionLoadResult } from './subscription'

describe('settleNavPlan', () => {
  beforeEach(() => {
    clearNavIsProCache()
  })

  afterEach(() => {
    clearNavIsProCache()
    vi.useRealTimers()
  })

  it('pending→pro：成功写 userId 绑定缓存并派发事件', async () => {
    const events: Array<{ isPro: boolean | null; userId: string | null }> = []
    const stop = subscribeNavIsProCacheChanged(detail => {
      events.push(detail)
    })
    const load = vi.fn(async (): Promise<SubscriptionLoadResult> => ({
      status: 'ok',
      isPro: true,
      subscription: { tier: 'pro', status: 'active' }
    }))

    const outcome = await settleNavPlan({
      accessToken: 'tok',
      userId: 'user-a',
      load
    })

    expect(outcome).toEqual({ status: 'ok', isPro: true })
    expect(readNavIsProCache('user-a')).toBe(true)
    expect(readNavIsProCache('user-b')).toBeNull()
    expect(events.some(e => e.isPro === true && e.userId === 'user-a')).toBe(true)
    stop()
  })

  it('pending→free：非 Pro 快照写 false 缓存', async () => {
    const load = vi.fn(async (): Promise<SubscriptionLoadResult> => ({
      status: 'ok',
      isPro: false,
      subscription: { tier: 'free', status: 'active' }
    }))

    const outcome = await settleNavPlan({
      accessToken: 'tok',
      userId: 'user-a',
      load
    })

    expect(outcome).toEqual({ status: 'ok', isPro: false })
    expect(readNavIsProCache('user-a')).toBe(false)
  })

  it('拉取失败不写缓存（避免假 Free）', async () => {
    const load = vi.fn(async (): Promise<SubscriptionLoadResult> => ({
      status: 'error',
      errorCode: 'http_500'
    }))

    const outcome = await settleNavPlan({
      accessToken: 'tok',
      userId: 'user-a',
      load
    })

    expect(outcome).toEqual({ status: 'error', errorCode: 'http_500' })
    expect(readNavIsProCache('user-a')).toBeNull()
  })

  it('超时返回 timeout 且不写缓存', async () => {
    vi.useFakeTimers()
    const load = vi.fn(
      () =>
        new Promise<SubscriptionLoadResult>(() => {
          /* 永不 resolve */
        })
    )

    const pending = settleNavPlan({
      accessToken: 'tok',
      userId: 'user-a',
      load,
      timeoutMs: 50
    })
    await vi.advanceTimersByTimeAsync(50)
    const outcome = await pending

    expect(outcome).toEqual({ status: 'error', errorCode: 'timeout' })
    expect(readNavIsProCache('user-a')).toBeNull()
  })
})
