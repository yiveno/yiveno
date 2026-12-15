/**
 * Batch 0B.1：账号隔离竞态 — deferred Promise 真构造时序。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const getAccountBindingMock = vi.hoisted(() => vi.fn())
const writeChromeStorageLocalMock = vi.hoisted(() => vi.fn())
const writeChromeStorageSessionMock = vi.hoisted(() => vi.fn())
const removeChromeStorageLocalMock = vi.hoisted(() => vi.fn())
const removeChromeStorageSessionMock = vi.hoisted(() => vi.fn())
const readChromeStorageLocalMock = vi.hoisted(() => vi.fn())
const readChromeStorageSessionMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock
}))

vi.mock('@/infrastructure/storage/chrome-storage-local', () => ({
  readChromeStorageLocal: readChromeStorageLocalMock,
  writeChromeStorageLocal: writeChromeStorageLocalMock,
  removeChromeStorageLocal: removeChromeStorageLocalMock
}))

vi.mock('@/infrastructure/storage/chrome-storage-session', () => ({
  readChromeStorageSession: readChromeStorageSessionMock,
  writeChromeStorageSession: writeChromeStorageSessionMock,
  removeChromeStorageSession: removeChromeStorageSessionMock
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: vi.fn(() => 0),
  flowOk: vi.fn(),
  flowFail: vi.fn(),
  formatFlowError: (e: unknown) => (e instanceof Error ? e.message : String(e))
}))

import {
  bumpSessionEpoch,
  getSessionEpoch,
  resetSessionEpochForTests
} from '@/core/identity/session-epoch'
import {
  clearLlmParseCache,
  getLlmParseCacheSize,
  setCachedLlmParse
} from '@/core/recall/understand/llm-parse-cache'
import { parseRecallClueWithLlm } from '@/core/recall/understand/parse-recall-clue-with-llm'
import {
  clearEmbedQuotaBreaker,
  isEmbedQuotaBreakerOpenSync,
  reloadEmbedQuotaCircuitBreakerFromStorageForTests,
  resetEmbedQuotaCircuitBreakerForTests,
  tripEmbedQuotaBreaker
} from '@/infrastructure/ai/embed-quota-circuit-breaker'
import {
  clearEmbedTransientBreaker,
  isEmbedTransientBreakerOpenSync,
  resetEmbedTransientCircuitBreakerForTests,
  tripEmbedTransientBreaker
} from '@/infrastructure/ai/embed-transient-circuit-breaker'
import {
  fetchHostedQuota,
  resetHostedQuotaBackoffForTests
} from '@/infrastructure/ai/hosted-quota-api-client'
import {
  captureAccountSessionContext,
  isAccountSessionContextCurrent
} from '@/infrastructure/auth/session-epoch-guard'

function deferReject(): {
  promise: Promise<never>
  reject: (error: Error) => void
} {
  let reject!: (error: Error) => void
  const promise = new Promise<never>((_resolve, rej) => {
    reject = rej
  })
  return { promise, reject }
}

function deferResolve<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
} {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(res => {
    resolve = res
  })
  return { promise, resolve }
}

describe('account-session-isolation race', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    resetSessionEpochForTests()
    clearLlmParseCache()
    resetEmbedQuotaCircuitBreakerForTests()
    resetEmbedTransientCircuitBreakerForTests()
    await resetHostedQuotaBackoffForTests()
    getAccountBindingMock.mockResolvedValue({
      accountId: 'acct-1',
      boundAt: '2026-01-01T00:00:00.000Z'
    })
    readChromeStorageLocalMock.mockResolvedValue(null)
    readChromeStorageSessionMock.mockResolvedValue(null)
    writeChromeStorageLocalMock.mockResolvedValue(undefined)
    writeChromeStorageSessionMock.mockResolvedValue(undefined)
    removeChromeStorageLocalMock.mockResolvedValue(undefined)
    removeChromeStorageSessionMock.mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('hosted quota backoff：在途换号后不写 session 退避', async () => {
    const deferred = deferReject()
    const fetchMock = vi.fn(() => deferred.promise as Promise<Response>)
    vi.stubGlobal('fetch', fetchMock)

    const pending = fetchHostedQuota('ydt_token')
    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalled()
    })
    bumpSessionEpoch('account_switch')
    getAccountBindingMock.mockResolvedValue({
      accountId: 'acct-2',
      boundAt: '2026-01-02T00:00:00.000Z'
    })

    deferred.reject(new TypeError('Failed to fetch'))
    await expect(pending).rejects.toMatchObject({ failureKind: 'network' })
    expect(writeChromeStorageSessionMock).not.toHaveBeenCalled()
  })

  it('embed breaker：网络返回前捕获的旧 epoch trip → 不写内存/storage', async () => {
    const epochBefore = getSessionEpoch()
    bumpSessionEpoch('sign_out')
    expect(getSessionEpoch()).toBe(epochBefore + 1)
    tripEmbedQuotaBreaker('ydt_' + 'a'.repeat(40), epochBefore)
    expect(isEmbedQuotaBreakerOpenSync()).toBe(false)
    expect(writeChromeStorageLocalMock).not.toHaveBeenCalled()
  })

  it('embed：同账号错误照常 trip', () => {
    const epoch = getSessionEpoch()
    tripEmbedQuotaBreaker('ydt_' + 'a'.repeat(40), epoch)
    expect(isEmbedQuotaBreakerOpenSync()).toBe(true)
  })

  it('embed 双熔断：在途换号后返回错误不 trip 新账号', () => {
    const epochA = getSessionEpoch()
    bumpSessionEpoch('account_switch')
    tripEmbedQuotaBreaker('ydt_' + 'a'.repeat(40), epochA)
    tripEmbedTransientBreaker('timeout', epochA)
    expect(isEmbedQuotaBreakerOpenSync()).toBe(false)
    expect(isEmbedTransientBreakerOpenSync()).toBe(false)
    expect(writeChromeStorageLocalMock).not.toHaveBeenCalled()
  })

  it('SW 冷启 mirror 加载在途时清理 → 加载返回不复活旧态', async () => {
    const stored = {
      trippedAtMs: Date.now(),
      trippedTokenFingerprint: 'abcdefghijklmnop',
      pausedUntilMs: Date.now() + 86_400_000
    }
    const deferred = deferResolve<typeof stored>()
    readChromeStorageLocalMock.mockImplementationOnce(() => deferred.promise)

    resetEmbedQuotaCircuitBreakerForTests()
    // 模拟冷启：清空镜像后开始加载
    const loadPromise = reloadEmbedQuotaCircuitBreakerFromStorageForTests()
    await vi.waitFor(() => {
      expect(readChromeStorageLocalMock).toHaveBeenCalled()
    })

    await clearEmbedQuotaBreaker('account_session_cleared')
    expect(removeChromeStorageLocalMock).toHaveBeenCalled()
    expect(isEmbedQuotaBreakerOpenSync()).toBe(false)

    deferred.resolve(stored)
    await loadPromise
    expect(isEmbedQuotaBreakerOpenSync()).toBe(false)
  })

  it('注册表 clear embed breaker await 删除；失败可汇总', async () => {
    removeChromeStorageLocalMock.mockRejectedValueOnce(new Error('remove_failed'))
    await expect(clearEmbedQuotaBreaker('account_session_cleared')).rejects.toThrow('remove_failed')
    removeChromeStorageLocalMock.mockResolvedValue(undefined)
    await expect(clearEmbedTransientBreaker('account_session_cleared')).resolves.toBeUndefined()
  })

  it('守卫原语：await 间隙 bump → capture 与 isCurrent 均判失效', async () => {
    const deferred = deferResolve<{ accountId: string; boundAt: string } | null>()
    getAccountBindingMock.mockImplementationOnce(() => deferred.promise)

    const pending = captureAccountSessionContext()
    await vi.waitFor(() => {
      expect(getAccountBindingMock).toHaveBeenCalled()
    })
    const epochBefore = getSessionEpoch()
    bumpSessionEpoch('account_switch')
    deferred.resolve({ accountId: 'acct-1', boundAt: '2026-01-01T00:00:00.000Z' })
    const ctx = await pending
    expect(ctx.epoch).toBe(epochBefore)
    expect(await isAccountSessionContextCurrent(ctx)).toBe(false)

    // isCurrent 自身：await binding 间隙 bump
    const ctx2 = await captureAccountSessionContext()
    const deferred2 = deferResolve<{ accountId: string; boundAt: string } | null>()
    getAccountBindingMock.mockImplementationOnce(() => deferred2.promise)
    const checkPending = isAccountSessionContextCurrent(ctx2)
    await vi.waitFor(() => {
      expect(getAccountBindingMock).toHaveBeenCalled()
    })
    bumpSessionEpoch('sign_out')
    deferred2.resolve({ accountId: 'acct-2', boundAt: '2026-01-02T00:00:00.000Z' })
    await expect(checkPending).resolves.toBe(false)
  })

  it('llm parse cache：completer 在途时 bump → 不写 cache', async () => {
    let resolveComplete!: (text: string) => void
    const complete = () =>
      new Promise<string>(resolve => {
        resolveComplete = resolve
      })

    const pending = parseRecallClueWithLlm('find my cloudflare note', {
      complete,
      useCache: true,
      nowMs: 1000
    })
    await vi.waitFor(() => {
      expect(typeof resolveComplete).toBe('function')
    })
    bumpSessionEpoch('account_switch')
    resolveComplete(
      JSON.stringify({
        intent: 'recall',
        contentTerms: ['cloudflare'],
        confidence: 'high'
      })
    )
    await pending
    expect(getLlmParseCacheSize()).toBe(0)
  })

  it('llm parse cache：同会话写回仍生效', async () => {
    setCachedLlmParse(
      'find my cloudflare note',
      {
        intent: 'recall',
        contentTerms: ['cloudflare'],
        confidence: 'high',
        timeLabel: null,
        objectTypes: null
      },
      { nowMs: 1000 }
    )
    expect(getLlmParseCacheSize()).toBe(1)
  })
})
