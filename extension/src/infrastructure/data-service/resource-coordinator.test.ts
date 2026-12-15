/**
 * 协调核：paramKey 隔离、force join 透传 reason、markStale 置脏。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { makeCacheEnvelope } from '@/core/data-service/cache-envelope'
import { bumpSessionEpoch, resetSessionEpochForTests } from '@/core/identity/session-epoch'
import { ResourceCoordinator } from '@/infrastructure/data-service/resource-coordinator'

const accountId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

describe('ResourceCoordinator', () => {
  beforeEach(() => {
    resetSessionEpochForTests()
    vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:8787')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('不同 paramKey 并发不互清', async () => {
    let resolveA!: (v: ReturnType<typeof makeCacheEnvelope>) => void
    let resolveB!: (v: ReturnType<typeof makeCacheEnvelope>) => void
    const fetchRemote = vi.fn(async (input: { params: { reconcile?: boolean } }) => {
      if (input.params.reconcile) {
        return new Promise<ReturnType<typeof makeCacheEnvelope>>(resolve => {
          resolveB = resolve as typeof resolveA
        })
      }
      return new Promise<ReturnType<typeof makeCacheEnvelope>>(resolve => {
        resolveA = resolve
      })
    })

    const coordinator = new ResourceCoordinator<{ ok: boolean }>({
      resourceKey: 'account.context',
      readLocal: async () => null,
      fetchRemote: fetchRemote as never,
      scopeKeyResolver: async () => accountId
    })

    const p0 = coordinator.get({ force: true, forceReason: 'user_explicit_retry' })
    const p1 = coordinator.get({
      force: true,
      forceReason: 'user_explicit_retry',
      params: { reconcile: true }
    })
    await vi.waitFor(() => expect(fetchRemote).toHaveBeenCalledTimes(2))

    const envA = makeCacheEnvelope({
      resourceKey: 'account.context',
      scopeKey: accountId,
      apiEnv: 'http://localhost:8787',
      fetchedAtMs: Date.now(),
      data: { ok: true }
    })
    const envB = makeCacheEnvelope({
      resourceKey: 'account.context',
      scopeKey: accountId,
      apiEnv: 'http://localhost:8787',
      fetchedAtMs: Date.now(),
      data: { ok: true }
    })
    resolveA(envA)
    resolveB(envB)
    await Promise.all([p0, p1])
    expect(fetchRemote).toHaveBeenCalledTimes(2)
  })

  it('force join 透传 forceReason', async () => {
    let resolveFetch!: (v: ReturnType<typeof makeCacheEnvelope>) => void
    const reasons: Array<string | null> = []
    const fetchRemote = vi.fn(async (input: { forceReason: string | null }) => {
      reasons.push(input.forceReason)
      return new Promise<ReturnType<typeof makeCacheEnvelope>>(resolve => {
        resolveFetch = resolve as typeof resolveFetch
      })
    })

    const coordinator = new ResourceCoordinator<{ ok: boolean }>({
      resourceKey: 'account.context',
      readLocal: async () => null,
      fetchRemote: fetchRemote as never,
      scopeKeyResolver: async () => accountId
    })

    const p1 = coordinator.get({ force: true, forceReason: 'user_explicit_retry' })
    const p2 = coordinator.get({ force: true, forceReason: 'post_checkout_return' })
    await vi.waitFor(() => expect(fetchRemote).toHaveBeenCalledTimes(1))
    resolveFetch(
      makeCacheEnvelope({
        resourceKey: 'account.context',
        scopeKey: accountId,
        apiEnv: 'http://localhost:8787',
        fetchedAtMs: Date.now(),
        data: { ok: true }
      })
    )
    await Promise.all([p1, p2])
    // join 后透传最新 forceReason
    expect(reasons[0]).toBe('post_checkout_return')
  })

  it('markStale 无订阅者置脏，下次 get 忽略 fresh 窗', async () => {
    const fetchRemote = vi.fn(async () =>
      makeCacheEnvelope({
        resourceKey: 'account.context',
        scopeKey: accountId,
        apiEnv: 'http://localhost:8787',
        fetchedAtMs: Date.now(),
        data: { ok: true }
      })
    )
    const fresh = makeCacheEnvelope({
      resourceKey: 'account.context',
      scopeKey: accountId,
      apiEnv: 'http://localhost:8787',
      fetchedAtMs: Date.now(),
      data: { ok: true }
    })
    const coordinator = new ResourceCoordinator<{ ok: boolean }>({
      resourceKey: 'account.context',
      readLocal: async () => fresh,
      fetchRemote: fetchRemote as never,
      scopeKeyResolver: async () => accountId
    })

    const hot = await coordinator.get()
    expect(hot.networked).toBe(false)
    expect(fetchRemote).not.toHaveBeenCalled()

    coordinator.markStaleAndMaybeRefresh({ hasVisibleSubscriber: false })
    const afterStale = await coordinator.get()
    expect(afterStale.networked).toBe(true)
    expect(fetchRemote).toHaveBeenCalledTimes(1)
  })

  it('epoch 变化全清 inflight', async () => {
    let resolveFetch!: (v: ReturnType<typeof makeCacheEnvelope>) => void
    const fetchRemote = vi.fn(
      async () =>
        new Promise<ReturnType<typeof makeCacheEnvelope>>(resolve => {
          resolveFetch = resolve as typeof resolveFetch
        })
    )
    const coordinator = new ResourceCoordinator<{ ok: boolean }>({
      resourceKey: 'account.context',
      readLocal: async () => null,
      fetchRemote: fetchRemote as never,
      scopeKeyResolver: async () => accountId
    })

    const pending = coordinator.get({ force: true, forceReason: 'user_explicit_retry' })
    await vi.waitFor(() => expect(fetchRemote).toHaveBeenCalled())
    bumpSessionEpoch('account_switch')
    resolveFetch(
      makeCacheEnvelope({
        resourceKey: 'account.context',
        scopeKey: accountId,
        apiEnv: 'http://localhost:8787',
        fetchedAtMs: Date.now(),
        data: { ok: true }
      })
    )
    await expect(pending).rejects.toThrow(/session_generation_invalidated/)
  })
})
