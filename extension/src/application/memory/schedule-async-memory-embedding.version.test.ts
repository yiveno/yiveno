/**
 * embeddingTextVersion：同模型旧版/缺版本须回填；写回后 stamp 当前常量。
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
  tripEmbedQuotaBreakerFromError: vi.fn(),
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
  collectMissingEmbeddingItemsForTests,
  hasCurrentModelEmbedding,
  resetAsyncMemoryEmbeddingStateForTests,
  runAsyncMemoryEmbedding
} from '@/application/memory/schedule-async-memory-embedding'
import { CURRENT_EMBEDDING_TEXT_VERSION } from '@/core/memory/build-embedding-text'
import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import type { MemoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'

describe('embeddingTextVersion · hasCurrent / 回填', () => {
  afterEach(() => {
    resetAsyncMemoryEmbeddingStateForTests()
    vi.clearAllMocks()
  })

  function settingsOn() {
    getUserSettingsMock.mockResolvedValue({ aiFeaturesEnabled: true })
    getWorkerApiAccessTokenMock.mockResolvedValue('ydt_test')
  }

  it('recomputes embedding when item embeddingTextVersion is outdated even with same model', async () => {
    settingsOn()
    const outdated = createTextExcerptMemoryItem({
      ownerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      sourceLocalProfileId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      payload: { selectedText: 'Body for outdated embedding text version', pageTitle: '' },
      clues: {
        title: 'Outdated version title',
        embedding: [0.1, 0.2, 0.3],
        embeddingModel: '@cf/baai/bge-m3',
        embeddingDim: 3,
        embeddingTextVersion: 999
      },
      captureEntry: 'manual'
    })
    expect(hasCurrentModelEmbedding(outdated)).toBe(false)

    const { embeddingTextVersion: _drop, ...cluesWithoutVersion } = outdated.clues
    void _drop
    const missingVersion = {
      ...outdated,
      clues: cluesWithoutVersion
    }
    expect(hasCurrentModelEmbedding(missingVersion)).toBe(false)

    const putEnrichmentClues = vi.fn(async (_item: typeof outdated) => undefined)
    const repo = {
      getById: vi.fn(async () => outdated),
      putEnrichmentClues,
      listByOwner: vi.fn(async () => [outdated])
    } as unknown as MemoryItemRepository

    requestWorkerEmbeddingsMock.mockResolvedValue({
      model: '@cf/baai/bge-m3',
      dim: 3,
      embeddings: [[0.9, 0.8, 0.7]]
    })

    await expect(runAsyncMemoryEmbedding(outdated.id, repo)).resolves.toBe('written')
    expect(putEnrichmentClues).toHaveBeenCalled()
    const writtenArg = putEnrichmentClues.mock.calls[0]?.[0]
    expect(writtenArg).toBeDefined()
    expect(writtenArg!.clues.embeddingTextVersion).toBe(CURRENT_EMBEDDING_TEXT_VERSION)

    const collected = await collectMissingEmbeddingItemsForTests(repo, 10)
    expect(collected.excerptEnqueued).toBeGreaterThanOrEqual(1)
  })
})
