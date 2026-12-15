/**
 * Batch 0B：账号隔离竞态 — deferred Promise 换号/退出后丢弃写回。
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
  resetEmbedQuotaCircuitBreakerForTests,
  tripEmbedQuotaBreaker
} from '@/infrastructure/ai/embed-quota-circuit-breaker'
import {
  fetchHostedQuota,
  resetHostedQuotaBackoffForTests
} from '@/infrastructure/ai/hosted-quota-api-client'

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

describe('account-session-isolation race', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    resetSessionEpochForTests()
    clearLlmParseCache()
    resetEmbedQuotaCircuitBreakerForTests()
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

  it('embed breaker：trip 后同步 bump → storage 写被丢弃', async () => {
    const epochBefore = getSessionEpoch()
    tripEmbedQuotaBreaker('ydt_' + 'a'.repeat(40))
    bumpSessionEpoch('sign_out')
    expect(getSessionEpoch()).toBe(epochBefore + 1)
    await new Promise<void>(resolve => {
      queueMicrotask(() => resolve())
    })
    expect(writeChromeStorageLocalMock).not.toHaveBeenCalled()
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
