/**
 * force 选项：已有当前模型向量时仍重算，且输入含最新标题。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

const { requestWorkerEmbeddingsMock, getWorkerApiAccessTokenMock, getUserSettingsMock } =
  vi.hoisted(() => ({
    requestWorkerEmbeddingsMock: vi.fn(),
    getWorkerApiAccessTokenMock: vi.fn(),
    getUserSettingsMock: vi.fn()
  }))

vi.mock('@/infrastructure/ai/embed-api-client', () => ({
  requestWorkerEmbeddings: requestWorkerEmbeddingsMock,
  WORKER_EMBEDDING_MODEL: '@cf/baai/bge-m3'
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: getWorkerApiAccessTokenMock
}))

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings: getUserSettingsMock
}))

vi.mock('@/infrastructure/ai/embed-quota-circuit-breaker', () => ({
  clearEmbedQuotaBreaker: vi.fn(),
  clearEmbedQuotaBreakerIfIdentityChanged: vi.fn(),
  isEmbedQuotaBreakerOpenSync: () => false,
  isWorkerQuotaEmbedError: () => false,
  resetEmbedQuotaCircuitBreakerForTests: vi.fn(),
  tripEmbedQuotaBreakerFromError: vi.fn()
}))

vi.mock('@/infrastructure/ai/embed-transient-circuit-breaker', () => ({
  clearEmbedTransientBreaker: vi.fn(),
  isEmbedTransientBreakerOpen: async () => false,
  isEmbedTransientBreakerOpenSync: () => false,
  isTransientEmbedError: () => false,
  resetEmbedTransientCircuitBreakerForTests: vi.fn(),
  tripEmbedTransientBreakerFromError: vi.fn()
}))

vi.mock('@/application/memory/memory-duplicate-reuse-cache', () => ({
  clearMemoryDuplicateReuseCaches: vi.fn(),
  getCachedEmbeddingReuse: () => null,
  setCachedEmbeddingReuse: vi.fn()
}))

vi.mock('@/application/memory/find-memory-enrichment-donor', () => ({
  findMemoryEmbeddingDonor: vi.fn(async () => null)
}))

vi.mock('@/infrastructure/auth/session-epoch-guard', () => ({
  shouldDiscardStaleEpochWrite: () => false
}))

vi.mock('@/core/identity/session-epoch', () => ({
  getSessionEpoch: () => 1
}))

vi.mock('@/application/memory/bookmark-sync-alignment-cache-state', () => ({
  invalidateBookmarkSyncAlignmentCache: vi.fn()
}))

vi.mock('@/application/memory/indexeddb-write-quota', () => ({
  isIndexedDbQuotaExceededError: () => false,
  markIndexedDbWriteQuotaExhausted: vi.fn()
}))

import {
  resetAsyncMemoryEmbeddingStateForTests,
  runAsyncMemoryEmbedding
} from '@/application/memory/schedule-async-memory-embedding'
import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import type { MemoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'

describe('runAsyncMemoryEmbedding · force', () => {
  afterEach(() => {
    resetAsyncMemoryEmbeddingStateForTests()
    vi.clearAllMocks()
  })

  function settingsOn() {
    getUserSettingsMock.mockResolvedValue({
      aiFeaturesEnabled: true
    })
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_test')
  }

  it('非 force：已有当前模型向量则跳过', async () => {
    settingsOn()
    const item = createTextExcerptMemoryItem({
      ownerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      sourceLocalProfileId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      payload: { selectedText: 'Body with existing embedding vector', pageTitle: '' },
      clues: {
        title: 'Old title',
        titleSource: 'llm',
        embedding: [0.1, 0.2, 0.3],
        embeddingModel: '@cf/baai/bge-m3',
        embeddingDim: 3,
        embeddingTextVersion: 1
      },
      captureEntry: 'manual'
    })
    const repo = {
      getById: vi.fn(async () => item),
      putEnrichmentClues: vi.fn(async () => undefined)
    } as unknown as MemoryItemRepository

    await expect(runAsyncMemoryEmbedding(item.id, repo)).resolves.toBe('skipped')
    expect(requestWorkerEmbeddingsMock).not.toHaveBeenCalled()
  })

  it('force：已有向量仍重算，输入含新标题', async () => {
    settingsOn()
    const item = createTextExcerptMemoryItem({
      ownerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      sourceLocalProfileId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      payload: { selectedText: 'Body with existing embedding vector', pageTitle: '' },
      clues: {
        title: 'New proposition title unique',
        titleSource: 'llm',
        embedding: [0.1, 0.2, 0.3],
        embeddingModel: '@cf/baai/bge-m3',
        embeddingDim: 3
      },
      captureEntry: 'manual'
    })
    const repo = {
      getById: vi.fn(async () => item),
      putEnrichmentClues: vi.fn(async () => undefined)
    } as unknown as MemoryItemRepository

    requestWorkerEmbeddingsMock.mockResolvedValue({
      model: '@cf/baai/bge-m3',
      dim: 3,
      embeddings: [[0.9, 0.8, 0.7]]
    })

    await expect(runAsyncMemoryEmbedding(item.id, repo, { force: true })).resolves.toBe('written')
    expect(requestWorkerEmbeddingsMock).toHaveBeenCalledTimes(1)
    const texts = requestWorkerEmbeddingsMock.mock.calls[0]![1] as string[]
    expect(texts[0]).toContain('New proposition title unique')
  })
})
