import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  ensureChromeBookmarksImportedMock,
  getChromeBookmarkImportStatusMock,
  scheduleEnsureChromeBookmarksImportedIfNeededMock,
  ensureMemoryEnrichmentBackfilledMock,
  runSilentMemoryEmbeddingMaintenanceMock,
  scheduleSilentMemoryEmbeddingMaintenanceMock,
  scheduleAsyncMemoryLlmEnrichmentMock,
  getWorkerApiAccessTokenMock,
  getUserSettingsMock,
  listByOwnerMock,
  readChromeStorageLocalMock,
  writeChromeStorageLocalMock,
  requestTrialTokenForCloudNeedMock
} = vi.hoisted(() => ({
  ensureChromeBookmarksImportedMock: vi.fn(),
  getChromeBookmarkImportStatusMock: vi.fn(),
  scheduleEnsureChromeBookmarksImportedIfNeededMock: vi.fn(),
  ensureMemoryEnrichmentBackfilledMock: vi.fn(),
  runSilentMemoryEmbeddingMaintenanceMock: vi.fn(),
  scheduleSilentMemoryEmbeddingMaintenanceMock: vi.fn(),
  scheduleAsyncMemoryLlmEnrichmentMock: vi.fn(),
  getWorkerApiAccessTokenMock: vi.fn(),
  getUserSettingsMock: vi.fn(),
  listByOwnerMock: vi.fn(),
  readChromeStorageLocalMock: vi.fn(),
  writeChromeStorageLocalMock: vi.fn(),
  requestTrialTokenForCloudNeedMock: vi.fn()
}))

vi.mock('@/application/auth/request-trial-token-for-cloud', () => ({
  requestTrialTokenForCloudNeed: requestTrialTokenForCloudNeedMock
}))

vi.mock('@/application/capture/import-chrome-bookmarks-service', () => ({
  ensureChromeBookmarksImported: ensureChromeBookmarksImportedMock,
  getChromeBookmarkImportStatus: getChromeBookmarkImportStatusMock,
  scheduleEnsureChromeBookmarksImportedIfNeeded: scheduleEnsureChromeBookmarksImportedIfNeededMock
}))

vi.mock('@/application/memory/ensure-memory-enrichment-backfill', () => ({
  ensureMemoryEnrichmentBackfilled: ensureMemoryEnrichmentBackfilledMock
}))

vi.mock('@/application/memory/ensure-memory-embedding-maintenance', () => ({
  runSilentMemoryEmbeddingMaintenance: runSilentMemoryEmbeddingMaintenanceMock,
  scheduleSilentMemoryEmbeddingMaintenance: scheduleSilentMemoryEmbeddingMaintenanceMock
}))

vi.mock('@/application/memory/schedule-async-memory-llm-enrichment', () => ({
  scheduleAsyncMemoryLlmEnrichment: scheduleAsyncMemoryLlmEnrichmentMock
}))

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: getWorkerApiAccessTokenMock
}))

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings: getUserSettingsMock
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    listByOwner: listByOwnerMock
  }
}))

vi.mock('@/infrastructure/storage/chrome-storage-local', () => ({
  readChromeStorageLocal: readChromeStorageLocalMock,
  writeChromeStorageLocal: writeChromeStorageLocalMock
}))

vi.mock('@/core/memory/should-request-llm-memory-enrichment', () => ({
  shouldRequestLlmMemoryEnrichment: () => true
}))

import {
  resetColdStartPipelineForTests,
  runColdStartPipeline
} from '@/application/onboarding/cold-start-pipeline-service'
import { COLD_START_PIPELINE_STORAGE_KEY } from '@/core/memory/cold-start-pipeline-state'

describe('runColdStartPipeline', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
    resetColdStartPipelineForTests()
    writeChromeStorageLocalMock.mockImplementation(async (_key: string, value: unknown) => value)
    getUserSettingsMock.mockResolvedValue({
      chromeBookmarkIngestEnabled: true,
      chromeBookmarkSyncEnabled: true
    })
    ensureMemoryEnrichmentBackfilledMock.mockResolvedValue({
      status: 'completed',
      scanned: 3,
      updated: 1,
      version: 3
    })
    runSilentMemoryEmbeddingMaintenanceMock.mockResolvedValue({
      attempted: 0,
      written: 0,
      failed: 0,
      scanned: 0,
      quotaHit: false,
      workerQuotaHit: false,
      transientHit: false
    })
    listByOwnerMock.mockResolvedValue([])
    getWorkerApiAccessTokenMock.mockResolvedValue('tok')
  })

  it('存量已导入（import completed + 无 pipeline 状态）→ migrated_existing；门禁跳过但仍会话补洞', async () => {
    readChromeStorageLocalMock.mockResolvedValue(null)
    getChromeBookmarkImportStatusMock.mockResolvedValue({
      status: 'completed',
      importedCount: 12,
      totalCount: 12
    })

    const promise = runColdStartPipeline()
    await vi.runAllTimersAsync()
    const state = await promise

    expect(state.status).toBe('ready')
    expect(state.releaseReason).toBe('migrated_existing')
    // 全屏 import 阶段不跑；ready 路径仍调度 ensure 补洞
    expect(ensureChromeBookmarksImportedMock).not.toHaveBeenCalled()
    expect(scheduleEnsureChromeBookmarksImportedIfNeededMock).toHaveBeenCalledWith(
      'cold_start_migrated_or_ready'
    )
    expect(scheduleSilentMemoryEmbeddingMaintenanceMock).toHaveBeenCalled()
    expect(ensureMemoryEnrichmentBackfilledMock).toHaveBeenCalled()
    expect(requestTrialTokenForCloudNeedMock).not.toHaveBeenCalled()
    expect(writeChromeStorageLocalMock).toHaveBeenCalledWith(
      COLD_START_PIPELINE_STORAGE_KEY,
      expect.objectContaining({ status: 'ready' })
    )
  })

  it('已 ready 早退时仍调度书签补洞', async () => {
    readChromeStorageLocalMock.mockResolvedValue({
      version: 1,
      status: 'ready',
      stage: 'done',
      releaseReason: 'ingest_disabled',
      importImportedCount: 0,
      rulesScanned: 0,
      rulesUpdated: 0,
      aiEmbedAttempted: 0,
      aiEmbedWritten: 0,
      aiLlmEnqueued: 0,
      startedAt: '2026-10-15T17:03:19.821Z',
      readyAt: '2026-10-15T17:03:19.830Z'
    })

    const promise = runColdStartPipeline()
    await vi.runAllTimersAsync()
    const state = await promise

    expect(state.status).toBe('ready')
    expect(state.releaseReason).toBe('ingest_disabled')
    // migrateExistingIfEligible 对已 ready 直接返回 → 走 migrated 分支
    expect(scheduleEnsureChromeBookmarksImportedIfNeededMock).toHaveBeenCalledWith(
      'cold_start_migrated_or_ready'
    )
    expect(ensureMemoryEnrichmentBackfilledMock).toHaveBeenCalled()
    expect(requestTrialTokenForCloudNeedMock).not.toHaveBeenCalled()
  })

  it('import completed 时即便 installOnboardingDone=false 仍可 migrated_existing', async () => {
    readChromeStorageLocalMock.mockResolvedValue(null)
    getChromeBookmarkImportStatusMock.mockResolvedValue({
      status: 'completed',
      importedCount: 12,
      totalCount: 12
    })

    const promise = runColdStartPipeline()
    await vi.runAllTimersAsync()
    const state = await promise

    expect(state.status).toBe('ready')
    expect(state.releaseReason).toBe('migrated_existing')
    expect(ensureChromeBookmarksImportedMock).not.toHaveBeenCalled()
  })

  it('import 未完成时不迁移，走门禁流水线', async () => {
    let stored: Record<string, unknown> | null = null
    readChromeStorageLocalMock.mockImplementation(async () => stored)
    writeChromeStorageLocalMock.mockImplementation(
      async (_key: string, value: Record<string, unknown>) => {
        stored = value
        return value
      }
    )
    getChromeBookmarkImportStatusMock.mockResolvedValue({
      status: 'running',
      importedCount: 3,
      totalCount: 12
    })
    ensureChromeBookmarksImportedMock.mockResolvedValue({
      status: 'completed',
      importedCount: 12,
      totalCount: 12
    })

    const promise = runColdStartPipeline()
    await vi.runAllTimersAsync()
    const state = await promise

    expect(ensureChromeBookmarksImportedMock).toHaveBeenCalled()
    expect(state.releaseReason).not.toBe('migrated_existing')
    expect(state.status).toBe('ready')
    expect(requestTrialTokenForCloudNeedMock).toHaveBeenCalledTimes(1)
    expect(requestTrialTokenForCloudNeedMock).toHaveBeenCalledWith('cold_start_preparation')
  })

  it('同步关闭：不调 ensure，ingest_disabled 放行（语义=同步未开）', async () => {
    getUserSettingsMock.mockResolvedValue({
      chromeBookmarkIngestEnabled: false,
      chromeBookmarkSyncEnabled: false
    })
    getWorkerApiAccessTokenMock.mockResolvedValue(null)
    listByOwnerMock.mockResolvedValue([])
    let stored: Record<string, unknown> | null = null
    readChromeStorageLocalMock.mockImplementation(async () => stored)
    writeChromeStorageLocalMock.mockImplementation(
      async (_key: string, value: Record<string, unknown>) => {
        stored = value
        return value
      }
    )
    getChromeBookmarkImportStatusMock.mockResolvedValue({
      status: 'pending',
      importedCount: 0
    })

    const promise = runColdStartPipeline()
    await vi.runAllTimersAsync()
    const state = await promise

    expect(ensureChromeBookmarksImportedMock).not.toHaveBeenCalled()
    expect(state.releaseReason).toBe('ingest_disabled')
    expect(state.status).toBe('ready')
    expect(requestTrialTokenForCloudNeedMock).toHaveBeenCalledTimes(1)
    expect(requestTrialTokenForCloudNeedMock).toHaveBeenCalledWith('cold_start_preparation')
  })

  it('同步开启且 import 未完成：幂等调用 ensure 作对齐/等待兜底', async () => {
    getUserSettingsMock.mockResolvedValue({
      chromeBookmarkIngestEnabled: true,
      chromeBookmarkSyncEnabled: true
    })
    let stored: Record<string, unknown> | null = null
    readChromeStorageLocalMock.mockImplementation(async () => stored)
    writeChromeStorageLocalMock.mockImplementation(
      async (_key: string, value: Record<string, unknown>) => {
        stored = value
        return value
      }
    )
    getChromeBookmarkImportStatusMock.mockResolvedValue({
      status: 'pending',
      importedCount: 0
    })
    ensureChromeBookmarksImportedMock.mockResolvedValue({
      status: 'completed',
      importedCount: 5,
      totalCount: 5
    })

    const promise = runColdStartPipeline()
    await vi.runAllTimersAsync()
    const state = await promise

    expect(ensureChromeBookmarksImportedMock).toHaveBeenCalledTimes(1)
    expect(state.status).toBe('ready')
    expect(state.releaseReason).not.toBe('ingest_disabled')
    expect(state.releaseReason).not.toBe('migrated_existing')
  })

  it('未登录：规则后进 AI 阶段，LLM 入队、无 embed，local_ready 放行', async () => {
    getWorkerApiAccessTokenMock.mockResolvedValue(null)
    listByOwnerMock.mockResolvedValue([
      { id: 'item-1', title: 'Example', url: 'https://example.com' }
    ])
    let stored: Record<string, unknown> | null = null
    readChromeStorageLocalMock.mockImplementation(async () => stored)
    writeChromeStorageLocalMock.mockImplementation(
      async (_key: string, value: Record<string, unknown>) => {
        stored = value
        return value
      }
    )
    getChromeBookmarkImportStatusMock.mockResolvedValue({
      status: 'pending',
      importedCount: 0
    })
    ensureChromeBookmarksImportedMock.mockResolvedValue({
      status: 'completed',
      importedCount: 2,
      totalCount: 2
    })

    const promise = runColdStartPipeline()
    await vi.runAllTimersAsync()
    const state = await promise

    expect(runSilentMemoryEmbeddingMaintenanceMock).not.toHaveBeenCalled()
    expect(scheduleAsyncMemoryLlmEnrichmentMock).toHaveBeenCalledWith(
      'item-1',
      expect.objectContaining({ coldStartBatchId: expect.stringMatching(/^cold-start-llm-/) })
    )
    expect(state.releaseReason).toBe('local_ready')
    expect(state.status).toBe('ready')
    expect(state.aiLlmEnqueued).toBe(1)
    expect(state.aiEmbedAttempted).toBe(0)
  })
})
