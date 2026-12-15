/**
 * 后台 embed 瞬时失败熔断：回填首条即停 / 暂停零请求 / 超时 30s / 维护跳过入队。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { getSessionEpoch } from '@/core/identity/session-epoch'
import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { MemoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'
import { WorkerApiError } from '@/infrastructure/ai/worker-api-error'

const {
  requestWorkerEmbeddingsMock,
  getWorkerApiAccessTokenMock,
  getUserSettingsMock,
  fetchHostedQuotaMock
} = vi.hoisted(() => ({
  requestWorkerEmbeddingsMock: vi.fn(),
  getWorkerApiAccessTokenMock: vi.fn(),
  getUserSettingsMock: vi.fn(),
  fetchHostedQuotaMock: vi.fn()
}))

vi.mock('@/infrastructure/ai/embed-api-client', async () => {
  const actual = await vi.importActual<typeof import('@/infrastructure/ai/embed-api-client')>(
    '@/infrastructure/ai/embed-api-client'
  )
  return {
    ...actual,
    requestWorkerEmbeddings: requestWorkerEmbeddingsMock
  }
})

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: getWorkerApiAccessTokenMock
}))

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings: getUserSettingsMock
}))

vi.mock('@/infrastructure/ai/hosted-quota-api-client', () => ({
  fetchHostedQuota: fetchHostedQuotaMock
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    getById: vi.fn(),
    listByOwner: vi.fn(),
    putEnrichmentClues: vi.fn()
  }
}))

import {
  resetSilentMemoryEmbeddingMaintenanceForTests,
  runSilentMemoryEmbeddingMaintenance
} from '@/application/memory/ensure-memory-embedding-maintenance'
import {
  backfillMissingMemoryEmbeddings,
  enqueueMissingMemoryEmbeddings,
  resetAsyncMemoryEmbeddingStateForTests,
  runAsyncMemoryEmbedding,
  scheduleAsyncMemoryEmbedding
} from '@/application/memory/schedule-async-memory-embedding'
import {
  isEmbedTransientBreakerOpenSync,
  resetEmbedTransientCircuitBreakerForTests,
  tripEmbedTransientBreaker
} from '@/infrastructure/ai/embed-transient-circuit-breaker'
import { resetEmbedQuotaCircuitBreakerForTests } from '@/infrastructure/ai/embed-quota-circuit-breaker'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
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
    }
  }
}

function defaultSettings() {
  return {
    selectionToolbarEnabled: true,
    selectionToolbarActions: [
      { id: 'save' as const, visible: true },
      { id: 'note' as const, visible: true }
    ],
    aiFeaturesEnabled: true,
    contentExtractEnabled: false,
    linkStatusSweepEnabled: true,
    chromeBookmarkIngestEnabled: true,
    chromeBookmarkSyncEnabled: false,
    mcpReadOnlyEnabled: false,
    recallOutcomePairSoftAdjustEnabled: true,
    dualThreadLocalLearningEnabled: false,
    dualThreadContributeAggregatesEnabled: false,
    behaviorHistoryEnabled: false,
    uiLocalePreference: 'system' as const,
    colorModePreference: 'system' as const,
    accentPreference: 'sage' as const,
    voiceRecallOpenEnabled: true,
    captureEchoEnabled: true,
    voiceResultNotificationEnabled: true
  }
}

function excerptMissing(id: string): MemoryItem {
  return createTextExcerptMemoryItem({
    ownerId: 'o',
    sourceLocalProfileId: 'p',
    payload: {
      selectedText: `excerpt body ${id} long enough for embed`,
      sourceUrl: `https://example.com/${id}`,
      pageTitle: id
    },
    now: () => '2026-11-22T00:00:00.000Z'
  })
}

function wireRepo(items: MemoryItem[]): void {
  const byId = new Map(items.map(item => [item.id, item]))
  vi.mocked(memoryItemRepository.getById).mockImplementation(async id => byId.get(id) ?? null)
  vi.mocked(memoryItemRepository.listByOwner).mockImplementation(async options => {
    const type = options?.type
    if (type === 'text_excerpt') {
      return items.filter(item => item.type === 'text_excerpt')
    }
    if (type === 'bookmark') {
      return items.filter(item => item.type === 'bookmark')
    }
    return items
  })
  vi.mocked(memoryItemRepository.putEnrichmentClues).mockImplementation(async next => {
    byId.set(next.id, next)
  })
}

describe('后台 embed 瞬时失败熔断', () => {
  beforeEach(() => {
    vi.stubGlobal('chrome', createChromeStorageMock())
    resetEmbedQuotaCircuitBreakerForTests()
    resetEmbedTransientCircuitBreakerForTests()
    resetAsyncMemoryEmbeddingStateForTests()
    resetSilentMemoryEmbeddingMaintenanceForTests()
    requestWorkerEmbeddingsMock.mockReset()
    getWorkerApiAccessTokenMock.mockReset()
    getUserSettingsMock.mockReset()
    fetchHostedQuotaMock.mockReset()
    vi.mocked(memoryItemRepository.getById).mockReset()
    vi.mocked(memoryItemRepository.listByOwner).mockReset()
    vi.mocked(memoryItemRepository.putEnrichmentClues).mockReset()

    getWorkerApiAccessTokenMock.mockResolvedValue('device-token')
    getUserSettingsMock.mockResolvedValue(defaultSettings())
    fetchHostedQuotaMock.mockResolvedValue({
      model: '@cf/meta/llama',
      tier: 'anonymous',
      used: 0,
      limit: 15,
      remaining: 15,
      dailyUsed: 0,
      dailyLimit: 15,
      dailyRemaining: 15,
      monthKey: 'lifetime',
      embedUsed: 0,
      embedLimit: 30,
      embedRemaining: 30
    })
  })

  afterEach(() => {
    resetAsyncMemoryEmbeddingStateForTests()
    resetSilentMemoryEmbeddingMaintenanceForTests()
    resetEmbedTransientCircuitBreakerForTests()
    resetEmbedQuotaCircuitBreakerForTests()
  })

  it('首条瞬时失败后只尝试 1 条即停且 transientHit 为真', async () => {
    const a = excerptMissing('a')
    const b = excerptMissing('b')
    const c = excerptMissing('c')
    wireRepo([a, b, c])
    requestWorkerEmbeddingsMock.mockRejectedValue(
      new FetchFailureError({
        failureKind: 'timeout',
        url: 'http://localhost:8787/api/ai/embed',
        message: 'signal timed out'
      })
    )

    const result = await backfillMissingMemoryEmbeddings(
      memoryItemRepository as MemoryItemRepository,
      40
    )

    expect(requestWorkerEmbeddingsMock).toHaveBeenCalledTimes(1)
    expect(result.failed).toBe(1)
    expect(result.written).toBe(0)
    expect(result.transientHit).toBe(true)
    expect(isEmbedTransientBreakerOpenSync()).toBe(true)
  })

  it('暂停中 run 与 enqueue 零请求', async () => {
    const a = excerptMissing('a')
    wireRepo([a])
    tripEmbedTransientBreaker('timeout', getSessionEpoch())
    requestWorkerEmbeddingsMock.mockResolvedValue({
      model: '@cf/baai/bge-m3',
      dim: 4,
      embeddings: [[0.1, 0.2, 0.3, 0.4]]
    })

    const outcome = await runAsyncMemoryEmbedding(
      a.id,
      memoryItemRepository as MemoryItemRepository
    )
    expect(outcome).toBe('transient_paused')
    expect(requestWorkerEmbeddingsMock).toHaveBeenCalledTimes(0)

    scheduleAsyncMemoryEmbedding(a.id)
    expect(requestWorkerEmbeddingsMock).toHaveBeenCalledTimes(0)

    const enqueued = await enqueueMissingMemoryEmbeddings(
      memoryItemRepository as MemoryItemRepository,
      10
    )
    expect(enqueued).toEqual({ enqueued: 0, scanned: 0 })
    expect(vi.mocked(memoryItemRepository.listByOwner)).not.toHaveBeenCalled()
    expect(requestWorkerEmbeddingsMock).toHaveBeenCalledTimes(0)
  })

  it('后台请求超时参数为 30000 且传瞬时失败 info 开关', async () => {
    const a = excerptMissing('a')
    wireRepo([a])
    requestWorkerEmbeddingsMock.mockResolvedValue({
      model: '@cf/baai/bge-m3',
      dim: 4,
      embeddings: [[0.1, 0.2, 0.3, 0.4]]
    })

    await runAsyncMemoryEmbedding(a.id, memoryItemRepository as MemoryItemRepository)

    expect(requestWorkerEmbeddingsMock).toHaveBeenCalledTimes(1)
    expect(requestWorkerEmbeddingsMock.mock.calls[0]![2]).toBe(30_000)
    expect(requestWorkerEmbeddingsMock.mock.calls[0]![3]).toEqual({
      logTransientFailureAsInfo: true
    })
  })

  it('首败全链路无 warn/error；第 3 次失败出现 warn', async () => {
    const a = excerptMissing('a')
    wireRepo([a])
    const timeoutErr = new FetchFailureError({
      failureKind: 'timeout',
      url: 'http://localhost:8787/api/ai/embed',
      message: 'signal timed out'
    })
    requestWorkerEmbeddingsMock.mockRejectedValue(timeoutErr)

    const infoSpy = vi.spyOn(logger, 'info')
    const warnSpy = vi.spyOn(logger, 'warn')
    const errorSpy = vi.spyOn(logger, 'error')

    await runAsyncMemoryEmbedding(a.id, memoryItemRepository as MemoryItemRepository)

    expect(
      warnSpy.mock.calls.some(
        call =>
          String(call[1]).includes('异步 embed 因瞬时失败退避并清空队列') ||
          String(call[1]).includes('embed 瞬时熔断已开启')
      )
    ).toBe(false)
    expect(errorSpy).not.toHaveBeenCalled()
    expect(
      infoSpy.mock.calls.some(call =>
        String(call[1]).includes('异步 embed 因瞬时失败退避并清空队列')
      )
    ).toBe(true)

    infoSpy.mockClear()
    warnSpy.mockClear()
    errorSpy.mockClear()
    resetEmbedTransientCircuitBreakerForTests()
    // 预升到 failureCount=2，再让一次失败升到第 3 档
    const t0 = Date.UTC(2026, 11, 11, 5, 0, 0)
    tripEmbedTransientBreaker('timeout', getSessionEpoch(), t0)
    tripEmbedTransientBreaker('timeout', getSessionEpoch(), t0 + 1)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(t0 + 1 + 30 * 60_000)

    await runAsyncMemoryEmbedding(a.id, memoryItemRepository as MemoryItemRepository)

    expect(
      warnSpy.mock.calls.some(
        call =>
          String(call[1]).includes('异步 embed 因瞬时失败退避并清空队列') ||
          String(call[1]).includes('embed 瞬时熔断已开启')
      )
    ).toBe(true)
    vi.useRealTimers()
    infoSpy.mockRestore()
    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('维护：transientHit 时不入队', async () => {
    const a = excerptMissing('a')
    const b = excerptMissing('b')
    wireRepo([a, b])
    requestWorkerEmbeddingsMock.mockRejectedValue(
      new WorkerApiError('embed_failed', { cause: 'ai_run_failed', status: 502 })
    )

    const result = await runSilentMemoryEmbeddingMaintenance('test_transient')

    expect(result?.transientHit).toBe(true)
    expect(requestWorkerEmbeddingsMock).toHaveBeenCalledTimes(1)
    // 维护已因 transientHit 跳过 enqueue；暂停中再调 enqueue 仍零扫描
    const listCallsAtPause = vi.mocked(memoryItemRepository.listByOwner).mock.calls.length
    await enqueueMissingMemoryEmbeddings(memoryItemRepository as MemoryItemRepository, 10)
    expect(vi.mocked(memoryItemRepository.listByOwner).mock.calls.length).toBe(listCallsAtPause)
  })
})
