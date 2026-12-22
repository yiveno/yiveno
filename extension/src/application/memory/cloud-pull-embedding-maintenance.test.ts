/**
 * 云增量 pull 写回无向量条目后须调度无感 embedding 维护。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/application/memory/schedule-async-memory-embedding', () => ({
  backfillMissingMemoryEmbeddings: vi.fn(async () => ({
    attempted: 0,
    written: 0,
    failed: 0,
    scanned: 0,
    quotaHit: false,
    workerQuotaHit: false,
    transientHit: false
  })),
  enqueueMissingMemoryEmbeddings: vi.fn(async () => ({ enqueued: 0, scanned: 0 })),
  clearWorkerQuotaEmbedPause: vi.fn(),
  EMBEDDING_BACKFILL_BATCH_LIMIT: 40
}))

vi.mock('@/application/memory/schedule-async-memory-llm-enrichment', () => ({
  enqueuePendingManualExcerptTitleEnrichments: vi.fn(async () => ({
    enqueued: 0,
    scanned: 0
  }))
}))

vi.mock('@/infrastructure/data-service/hosted-quota-service', () => ({
  resolveHostedQuota: vi.fn(async () => ({
    data: {
      model: 'm',
      tier: 'anonymous',
      used: 0,
      limit: 15,
      remaining: 15,
      dailyUsed: 0,
      dailyLimit: 15,
      dailyRemaining: 15,
      monthKey: 'lifetime',
      embedRemaining: 30
    },
    networked: false,
    backgroundRefreshScheduled: false
  }))
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: vi.fn(async () => 'token')
}))

import {
  resetSilentMemoryEmbeddingMaintenanceForTests,
  scheduleEmbeddingMaintenanceAfterCloudPull
} from '@/application/memory/ensure-memory-embedding-maintenance'
import { backfillMissingMemoryEmbeddings } from '@/application/memory/schedule-async-memory-embedding'
import { EMBEDDING_MAINTENANCE_DEFAULT_DELAY_MS } from '@/application/memory/ensure-memory-embedding-maintenance'

describe('scheduleEmbeddingMaintenanceAfterCloudPull', () => {
  afterEach(() => {
    resetSilentMemoryEmbeddingMaintenanceForTests()
    vi.clearAllMocks()
    vi.useRealTimers()
  })

  it('schedules silent embedding maintenance when incremental cloud pull writes changedLocally without embeddings', async () => {
    vi.useFakeTimers()
    scheduleEmbeddingMaintenanceAfterCloudPull(2)
    await vi.advanceTimersByTimeAsync(EMBEDDING_MAINTENANCE_DEFAULT_DELAY_MS)
    expect(backfillMissingMemoryEmbeddings).toHaveBeenCalledTimes(1)
  })

  it('changedLocally 为空不调度', async () => {
    vi.useFakeTimers()
    scheduleEmbeddingMaintenanceAfterCloudPull(0)
    await vi.advanceTimersByTimeAsync(EMBEDDING_MAINTENANCE_DEFAULT_DELAY_MS)
    expect(backfillMissingMemoryEmbeddings).not.toHaveBeenCalled()
  })
})
