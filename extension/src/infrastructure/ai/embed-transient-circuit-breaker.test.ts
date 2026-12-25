/**
 * embed 瞬时失败熔断：分类 / 15·30·60 升档 / storage 重载 / 成功清零 / 6h 重算。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { getSessionEpoch } from '@/core/identity/session-epoch'

import { WorkerApiError } from '@/infrastructure/ai/worker-api-error'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'

import {
  clearEmbedTransientBreaker,
  isEmbedTransientBreakerOpen,
  isEmbedTransientBreakerOpenSync,
  isTransientEmbedError,
  reloadEmbedTransientCircuitBreakerFromStorageForTests,
  resetEmbedTransientCircuitBreakerForTests,
  tripEmbedTransientBreaker,
  tripEmbedTransientBreakerFromError
} from '@/infrastructure/ai/embed-transient-circuit-breaker'
import { logger } from '@/infrastructure/logging/logger'

type StorageMap = Record<string, unknown>

function createChromeStorageMock(initial: StorageMap = {}) {
  const store: StorageMap = { ...initial }
  return {
    storage: {
      local: {
        get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
          if (typeof keys === 'string') {
            return { [keys]: store[keys] }
          }
          if (Array.isArray(keys)) {
            return Object.fromEntries(keys.map(key => [key, store[key]]))
          }
          return { ...store, ...keys }
        }),
        set: vi.fn(async (items: StorageMap) => {
          Object.assign(store, items)
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            delete store[key]
          }
        })
      }
    },
    _store: store
  }
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE

describe('isTransientEmbedError', () => {
  it('timeout / network / ai_run_failed 为真', () => {
    expect(
      isTransientEmbedError(
        new FetchFailureError({
          failureKind: 'timeout',
          url: 'http://localhost:8787/api/ai/embed',
          message: 'signal timed out'
        })
      )
    ).toBe(true)
    expect(
      isTransientEmbedError(
        new FetchFailureError({
          failureKind: 'network',
          url: 'http://localhost:8787/api/ai/embed',
          message: 'Failed to fetch'
        })
      )
    ).toBe(true)
    expect(
      isTransientEmbedError(
        new WorkerApiError('embed_failed', { cause: 'ai_run_failed', status: 502 })
      )
    ).toBe(true)
  })

  it('P2-03：HTTP 500/503 进瞬时熔断白名单', () => {
    expect(
      isTransientEmbedError(
        new WorkerApiError('server_error', { status: 500, failureKind: 'http' })
      )
    ).toBe(true)
    expect(
      isTransientEmbedError(
        new WorkerApiError('kv_not_configured', { status: 503, failureKind: 'http' })
      )
    ).toBe(true)
    expect(
      isTransientEmbedError(
        new FetchFailureError({
          failureKind: 'http',
          url: 'http://localhost:8787/api/ai/embed',
          message: 'server_error',
          status: 500
        })
      )
    ).toBe(true)
    expect(
      isTransientEmbedError(
        new FetchFailureError({
          failureKind: 'http',
          url: 'http://localhost:8787/api/ai/embed',
          message: 'unavailable',
          status: 503
        })
      )
    ).toBe(true)
  })

  it('quota / auth / invalid_response / empty_embedding / aborted / unknown 为假', () => {
    expect(isTransientEmbedError(new Error('quota_exceeded'))).toBe(false)
    expect(isTransientEmbedError(new WorkerApiError('quota_exceeded', { status: 429 }))).toBe(false)
    expect(isTransientEmbedError(new WorkerApiError('invalid_token', { status: 401 }))).toBe(false)
    expect(isTransientEmbedError(new WorkerApiError('unauthorized', { status: 401 }))).toBe(false)
    expect(
      isTransientEmbedError(
        new FetchFailureError({
          failureKind: 'invalid_response',
          url: 'http://localhost:8787/api/ai/embed',
          message: 'invalid_ai_response'
        })
      )
    ).toBe(false)
    expect(isTransientEmbedError(new Error('empty_embedding'))).toBe(false)
    expect(
      isTransientEmbedError(
        new FetchFailureError({
          failureKind: 'aborted',
          url: 'http://localhost:8787/api/ai/embed',
          message: 'aborted'
        })
      )
    ).toBe(false)
    expect(
      isTransientEmbedError(
        new FetchFailureError({
          failureKind: 'unknown',
          url: 'http://localhost:8787/api/ai/embed',
          message: 'boom'
        })
      )
    ).toBe(false)
    expect(
      isTransientEmbedError(new WorkerApiError('embed_failed', { cause: 'other_cause' }))
    ).toBe(false)
    expect(
      isTransientEmbedError(
        new FetchFailureError({
          failureKind: 'http',
          url: 'http://localhost:8787/api/ai/embed',
          message: 'bad_gateway',
          status: 502
        })
      )
    ).toBe(false)
  })
})

describe('embed-transient-circuit-breaker', () => {
  beforeEach(async () => {
    vi.stubGlobal('chrome', createChromeStorageMock())
    resetEmbedTransientCircuitBreakerForTests()
    await Promise.resolve()
  })

  it('连续失败升档 15 / 30 / 60 / 60', () => {
    const t0 = Date.UTC(2026, 11, 11, 0, 0, 0)
    tripEmbedTransientBreaker('timeout', getSessionEpoch(), t0)
    expect(isEmbedTransientBreakerOpenSync(t0)).toBe(true)
    expect(isEmbedTransientBreakerOpenSync(t0 + 15 * MINUTE - 1)).toBe(true)
    expect(isEmbedTransientBreakerOpenSync(t0 + 15 * MINUTE)).toBe(false)

    const t1 = t0 + 15 * MINUTE
    tripEmbedTransientBreaker('network', getSessionEpoch(), t1)
    expect(isEmbedTransientBreakerOpenSync(t1 + 30 * MINUTE - 1)).toBe(true)
    expect(isEmbedTransientBreakerOpenSync(t1 + 30 * MINUTE)).toBe(false)

    const t2 = t1 + 30 * MINUTE
    tripEmbedTransientBreaker('ai_run_failed', getSessionEpoch(), t2)
    expect(isEmbedTransientBreakerOpenSync(t2 + 60 * MINUTE - 1)).toBe(true)
    expect(isEmbedTransientBreakerOpenSync(t2 + 60 * MINUTE)).toBe(false)

    const t3 = t2 + 60 * MINUTE
    tripEmbedTransientBreaker('timeout', getSessionEpoch(), t3)
    expect(isEmbedTransientBreakerOpenSync(t3 + 60 * MINUTE - 1)).toBe(true)
    expect(isEmbedTransientBreakerOpenSync(t3 + 60 * MINUTE)).toBe(false)
  })

  it('storage 重载后仍暂停（模拟 SW 重启）', async () => {
    const now = Date.UTC(2026, 11, 11, 1, 0, 0)
    tripEmbedTransientBreaker('timeout', getSessionEpoch(), now)
    await Promise.resolve()

    await reloadEmbedTransientCircuitBreakerFromStorageForTests()
    expect(await isEmbedTransientBreakerOpen(now + MINUTE)).toBe(true)
    expect(isEmbedTransientBreakerOpenSync(now + MINUTE)).toBe(true)
  })

  it('过期放行；成功清零；超 6 小时重算', async () => {
    const t0 = Date.UTC(2026, 11, 11, 2, 0, 0)
    tripEmbedTransientBreaker('timeout', getSessionEpoch(), t0)
    expect(await isEmbedTransientBreakerOpen(t0 + 15 * MINUTE)).toBe(false)

    // 过期后再 trip → 升到 30 分钟档
    const t1 = t0 + 15 * MINUTE
    tripEmbedTransientBreaker('network', getSessionEpoch(), t1)
    expect(isEmbedTransientBreakerOpenSync(t1 + 15 * MINUTE)).toBe(true)
    expect(isEmbedTransientBreakerOpenSync(t1 + 30 * MINUTE)).toBe(false)

    await clearEmbedTransientBreaker('embed_success')
    expect(isEmbedTransientBreakerOpenSync(t1)).toBe(false)

    // 清零后再 trip → 回到 15 分钟档
    tripEmbedTransientBreaker('timeout', getSessionEpoch(), t1)
    expect(isEmbedTransientBreakerOpenSync(t1 + 15 * MINUTE - 1)).toBe(true)
    expect(isEmbedTransientBreakerOpenSync(t1 + 15 * MINUTE)).toBe(false)

    // 距上次 trip > 6h → failureCount 从 1 重算
    const tFar = t1 + 6 * HOUR + 1
    tripEmbedTransientBreaker('ai_run_failed', getSessionEpoch(), tFar)
    expect(isEmbedTransientBreakerOpenSync(tFar + 15 * MINUTE - 1)).toBe(true)
    expect(isEmbedTransientBreakerOpenSync(tFar + 15 * MINUTE)).toBe(false)
  })

  it('第 1、2 次 trip 记 info，第 3 次记 warn', () => {
    const infoSpy = vi.spyOn(logger, 'info')
    const warnSpy = vi.spyOn(logger, 'warn')
    const t0 = Date.UTC(2026, 11, 11, 3, 0, 0)

    tripEmbedTransientBreaker('timeout', getSessionEpoch(), t0)
    expect(infoSpy.mock.calls.some(call => String(call[1]).includes('embed 瞬时熔断已开启'))).toBe(
      true
    )
    expect(warnSpy.mock.calls.some(call => String(call[1]).includes('embed 瞬时熔断已开启'))).toBe(
      false
    )

    infoSpy.mockClear()
    warnSpy.mockClear()
    tripEmbedTransientBreaker('network', getSessionEpoch(), t0 + 1)
    expect(infoSpy.mock.calls.some(call => String(call[1]).includes('embed 瞬时熔断已开启'))).toBe(
      true
    )
    expect(warnSpy.mock.calls.some(call => String(call[1]).includes('embed 瞬时熔断已开启'))).toBe(
      false
    )

    infoSpy.mockClear()
    warnSpy.mockClear()
    tripEmbedTransientBreaker('ai_run_failed', getSessionEpoch(), t0 + 2)
    expect(warnSpy.mock.calls.some(call => String(call[1]).includes('embed 瞬时熔断已开启'))).toBe(
      true
    )
    expect(infoSpy.mock.calls.some(call => String(call[1]).includes('embed 瞬时熔断已开启'))).toBe(
      false
    )

    infoSpy.mockRestore()
    warnSpy.mockRestore()
  })

  it('tripEmbedTransientBreakerFromError 返回 state；非瞬时返回 null', () => {
    const timeout = new FetchFailureError({
      failureKind: 'timeout',
      url: 'http://localhost:8787/api/ai/embed',
      message: 'signal timed out'
    })
    const state1 = tripEmbedTransientBreakerFromError(
      timeout,
      getSessionEpoch(),
      Date.UTC(2026, 11, 11, 4, 0, 0)
    )
    expect(state1).not.toBeNull()
    expect(state1!.failureCount).toBe(1)
    expect(state1!.lastReason).toBe('timeout')

    const state2 = tripEmbedTransientBreakerFromError(
      new FetchFailureError({
        failureKind: 'network',
        url: 'http://localhost:8787/api/ai/embed',
        message: 'Failed to fetch'
      }),
      getSessionEpoch(),
      Date.UTC(2026, 11, 11, 4, 0, 1)
    )
    expect(state2!.failureCount).toBe(2)

    expect(
      tripEmbedTransientBreakerFromError(new Error('quota_exceeded'), getSessionEpoch())
    ).toBeNull()
    expect(
      tripEmbedTransientBreakerFromError(
        new WorkerApiError('quota_exceeded', { status: 429 }),
        getSessionEpoch()
      )
    ).toBeNull()
  })
})
