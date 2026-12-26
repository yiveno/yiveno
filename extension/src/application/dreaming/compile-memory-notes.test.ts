import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  advanceDreamRunCursor,
  pickPendingSourceIdsAfterCursor,
  startDreamRun,
  type DreamRunCursor
} from '@/core/dreaming/dream-run-cursor'
import { DREAMING_COMPILE_BATCH_SIZE } from '@/core/dreaming/dreaming-constants'
import type { MemoryNoteRecord } from '@/core/dreaming/memory-notes-types'

vi.mock('@/application/dreaming/dreaming-llm-client', () => ({
  requestDreamingCompileBatch: vi.fn()
}))

/** 既有编译测默认门控开；可翻 false 测空转。仓内无独立 dreaming compile dev 开关。 */
const dreamingGate = vi.hoisted(() => ({ preferReadEnabled: true }))

vi.mock('@/core/dreaming/dreaming-constants', async importOriginal => {
  const actual = await importOriginal<typeof import('@/core/dreaming/dreaming-constants')>()
  return {
    ...actual,
    get DREAMING_PREFER_READ_ENABLED() {
      return dreamingGate.preferReadEnabled
    }
  }
})

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: vi.fn(async () => 'tok')
}))

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings: vi.fn(async () => ({ aiFeaturesEnabled: true }))
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getCurrentOwnerId: vi.fn(async () => '11111111-1111-4111-8111-111111111111')
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    listByOwner: vi.fn(async () => []),
    getById: vi.fn(async () => null)
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-repository', () => ({
  memoryNotesRepository: {
    listBySource: vi.fn(async () => []),
    deleteBySource: vi.fn(async () => 0),
    putProposition: vi.fn(async () => null),
    countByOwner: vi.fn(async () => 0),
    sweepOrphans: vi.fn(async () => 0)
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-meta-repository', () => ({
  memoryNotesMetaRepository: {
    getMeta: vi.fn(async () => null),
    readRunCursor: vi.fn(async () => null),
    commitRunCursor: vi.fn(async () => undefined),
    recordCompileUsage: vi.fn(async () => undefined),
    markEmptyCompileSource: vi.fn(async () => undefined),
    clearEmptyCompileSource: vi.fn(async () => undefined)
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-note-embedding-repository', () => ({
  memoryNoteEmbeddingRepository: {
    listBySource: vi.fn(async () => []),
    deleteBySource: vi.fn(async () => 0),
    putRecord: vi.fn(async () => null)
  }
}))

vi.mock('@/application/dreaming/schedule-proposition-embeddings', () => ({
  embedPropositionsForWrittenNotes: vi.fn(async () => ({ written: 0, reused: 0, skipped: 0 }))
}))

import { requestDreamingCompileBatch } from '@/application/dreaming/dreaming-llm-client'
import { embedPropositionsForWrittenNotes } from '@/application/dreaming/schedule-proposition-embeddings'
import {
  compileMemoryNotesTick,
  DREAMING_COMPILE_NOTE_MAX_CHARS,
  DREAMING_COMPILE_TITLE_MAX_CHARS,
  isCompileCatchUpDue,
  maybeCatchUpCompileOnStartup,
  resetCompileMemoryNotesTickInFlightForTests,
  toCompileInput
} from '@/application/dreaming/compile-memory-notes'
import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import { DREAMING_ALARM_PERIOD_MINUTES } from '@/core/dreaming/dreaming-constants'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryNoteEmbeddingRepository } from '@/infrastructure/indexeddb/memory-note-embedding-repository'
import { memoryNotesMetaRepository } from '@/infrastructure/indexeddb/memory-notes-meta-repository'
import { memoryNotesRepository } from '@/infrastructure/indexeddb/memory-notes-repository'

const OWNER_ID = '11111111-1111-4111-8111-111111111111'

function makeStaleNote(sourceId: string, sourceUpdatedAt: string): MemoryNoteRecord {
  return {
    id: `${OWNER_ID}\0${sourceId}\0${0}`,
    ownerId: OWNER_ID,
    sourceMemoryItemId: sourceId,
    sourceType: 'bookmark',
    text: 'old proposition keep me',
    sourceQuote: 'Compile gap source',
    topicAnchor: ['old'],
    dreamRunId: 'dream_old',
    version: 1,
    schemaVersion: 1,
    sourceUpdatedAt,
    createdAt: '2026-07-21T06:00:00.000Z',
    updatedAt: '2026-07-21T06:00:00.000Z'
  }
}

describe('compile-memory-notes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    dreamingGate.preferReadEnabled = true
    resetCompileMemoryNotesTickInFlightForTests()
    vi.mocked(getUserSettings).mockResolvedValue({
      aiFeaturesEnabled: true
    } as Awaited<ReturnType<typeof getUserSettings>>)
    vi.mocked(getWorkerApiAccessToken).mockResolvedValue('tok')
    vi.mocked(memoryNotesMetaRepository.readRunCursor).mockResolvedValue(null)
    vi.mocked(memoryNotesRepository.listBySource).mockResolvedValue([])
    vi.mocked(memoryNotesRepository.deleteBySource).mockResolvedValue(0)
    vi.mocked(memoryNoteEmbeddingRepository.deleteBySource).mockResolvedValue(0)
    vi.mocked(memoryNotesRepository.putProposition).mockResolvedValue(null)
  })

  it('DREAMING_PREFER_READ_ENABLED=false 时空转且不调 LLM/embedder', async () => {
    dreamingGate.preferReadEnabled = false
    const result = await compileMemoryNotesTick()
    expect(result).toEqual({
      skipped: true,
      reason: 'prefer_read_disabled',
      processedSources: 0,
      failedSources: 0,
      writtenPropositions: 0,
      deferred: false,
      dreamRunId: null,
      restartedRunForRetry: false
    })
    expect(requestDreamingCompileBatch).not.toHaveBeenCalled()
    expect(embedPropositionsForWrittenNotes).not.toHaveBeenCalled()
    expect(getUserSettings).not.toHaveBeenCalled()
    expect(getWorkerApiAccessToken).not.toHaveBeenCalled()
  })

  it('aiFeaturesEnabled=false 时跳过且不调 LLM', async () => {
    vi.mocked(getUserSettings).mockResolvedValue({
      aiFeaturesEnabled: false
    } as Awaited<ReturnType<typeof getUserSettings>>)
    const result = await compileMemoryNotesTick()
    expect(result.skipped).toBe(true)
    expect(result.reason).toBe('ai_disabled')
    expect(result.failedSources).toBe(0)
    expect(result.restartedRunForRetry).toBe(false)
    expect(requestDreamingCompileBatch).not.toHaveBeenCalled()
  })

  it('配额 deferred 时记延后且不推进游标到未处理源', async () => {
    const cursor = startDreamRun(1)
    const after = advanceDreamRunCursor(cursor, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
    const pending = pickPendingSourceIdsAfterCursor(
      ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'],
      after,
      DREAMING_COMPILE_BATCH_SIZE
    )
    expect(pending).toEqual(['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'])

    vi.mocked(requestDreamingCompileBatch).mockResolvedValue({
      ok: false,
      deferred: true,
      errorCode: 'daily_cap_exceeded'
    })
    const result = await compileMemoryNotesTick()
    expect(result.skipped).toBe(false)
    expect(requestDreamingCompileBatch).not.toHaveBeenCalled()
  })

  it('成功路径：非空缺口 → 调 LLM 且 await recordCompileUsage', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: { title: 'Compile gap source', url: 'https://example.com/gap' },
      now: () => '2026-07-22T06:00:00.000Z'
    })
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([item])
    vi.mocked(memoryItemRepository.getById).mockResolvedValue(item)
    vi.mocked(requestDreamingCompileBatch).mockResolvedValue({
      ok: true,
      model: 'test-model',
      usage: { promptTokens: 12, completionTokens: 34, totalTokens: 46 },
      results: [
        {
          sourceId: item.id,
          status: 'ok',
          propositions: [
            {
              text: 'gap proposition',
              sourceQuote: 'Compile gap source',
              topicAnchor: ['gap']
            }
          ]
        }
      ]
    })

    const result = await compileMemoryNotesTick()

    expect(result.skipped).toBe(false)
    expect(result.processedSources).toBe(1)
    expect(result.failedSources).toBe(0)
    expect(result.restartedRunForRetry).toBe(false)
    expect(requestDreamingCompileBatch).toHaveBeenCalledTimes(1)
    expect(memoryNotesMetaRepository.recordCompileUsage).toHaveBeenCalledWith(OWNER_ID, {
      promptTokens: 12,
      completionTokens: 34,
      totalTokens: 46
    })
    expect(memoryNotesRepository.deleteBySource).toHaveBeenCalled()
  })

  it('omitted 时旧 notes 不删，并开新 run 供重试', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: { title: 'Compile gap source', url: 'https://example.com/gap' },
      now: () => '2026-07-22T06:00:00.000Z'
    })
    const oldNote = makeStaleNote(item.id, '2026-07-21T06:00:00.000Z')
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([item])
    vi.mocked(memoryItemRepository.getById).mockResolvedValue(item)
    vi.mocked(memoryNotesRepository.listBySource).mockResolvedValue([oldNote])
    vi.mocked(requestDreamingCompileBatch).mockResolvedValue({
      ok: true,
      model: 'test-model',
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      results: []
    })

    const result = await compileMemoryNotesTick()

    expect(result.processedSources).toBe(0)
    expect(result.failedSources).toBe(1)
    expect(result.restartedRunForRetry).toBe(true)
    expect(memoryNotesRepository.deleteBySource).not.toHaveBeenCalled()
    expect(memoryNoteEmbeddingRepository.deleteBySource).not.toHaveBeenCalled()
    const lastCommit = vi.mocked(memoryNotesMetaRepository.commitRunCursor).mock.calls.at(-1)
    expect(lastCommit?.[1].lastCursor).toBe('')
    expect(lastCommit?.[1].dreamRunId).not.toBe('dream_old')
  })

  it('dropped 时旧 notes 不删，并开新 run 供重试', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: { title: 'Compile gap source', url: 'https://example.com/gap' },
      now: () => '2026-07-22T06:00:00.000Z'
    })
    const oldNote = makeStaleNote(item.id, '2026-07-21T06:00:00.000Z')
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([item])
    vi.mocked(memoryItemRepository.getById).mockResolvedValue(item)
    vi.mocked(memoryNotesRepository.listBySource).mockResolvedValue([oldNote])
    vi.mocked(requestDreamingCompileBatch).mockResolvedValue({
      ok: true,
      model: 'test-model',
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      results: [
        {
          sourceId: item.id,
          status: 'dropped',
          propositions: []
        }
      ]
    })

    const result = await compileMemoryNotesTick()

    expect(result.processedSources).toBe(0)
    expect(result.failedSources).toBe(1)
    expect(result.restartedRunForRetry).toBe(true)
    expect(memoryNotesRepository.deleteBySource).not.toHaveBeenCalled()
    expect(memoryNoteEmbeddingRepository.deleteBySource).not.toHaveBeenCalled()
  })

  it('empty 时旧 notes 被删，并落 empty 已处理标记', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: { title: 'Compile gap source', url: 'https://example.com/gap' },
      now: () => '2026-07-22T06:00:00.000Z'
    })
    const oldNote = makeStaleNote(item.id, '2026-07-21T06:00:00.000Z')
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([item])
    vi.mocked(memoryItemRepository.getById).mockResolvedValue(item)
    vi.mocked(memoryNotesRepository.listBySource).mockResolvedValue([oldNote])
    vi.mocked(requestDreamingCompileBatch).mockResolvedValue({
      ok: true,
      model: 'test-model',
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      results: [
        {
          sourceId: item.id,
          status: 'empty',
          propositions: []
        }
      ]
    })

    const result = await compileMemoryNotesTick()

    expect(result.processedSources).toBe(1)
    expect(result.failedSources).toBe(0)
    expect(result.restartedRunForRetry).toBe(false)
    expect(memoryNotesRepository.deleteBySource).toHaveBeenCalledWith({
      ownerId: OWNER_ID,
      sourceMemoryItemId: item.id
    })
    expect(memoryNoteEmbeddingRepository.deleteBySource).toHaveBeenCalled()
    expect(memoryNotesMetaRepository.markEmptyCompileSource).toHaveBeenCalledWith(
      OWNER_ID,
      item.id,
      item.updatedAt
    )
  })

  it('empty 来源二次运行：有已处理标记且源未前进 → 零 LLM 调用', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: { title: 'Empty marked source', url: 'https://example.com/empty-marked' },
      now: () => '2026-07-22T06:00:00.000Z'
    })
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([item])
    vi.mocked(memoryItemRepository.getById).mockResolvedValue(item)
    vi.mocked(memoryNotesRepository.listBySource).mockResolvedValue([])
    vi.mocked(memoryNotesMetaRepository.getMeta).mockResolvedValue({
      ownerId: OWNER_ID,
      schemaVersion: 1,
      builtAt: '2026-07-22T06:00:00.000Z',
      itemCount: 0,
      dirty: false,
      lastDreamRunId: 'dream_prev',
      lastCursor: item.id,
      lastRunAt: '2026-07-22T06:00:00.000Z',
      noteHitCounts: {},
      compilePromptTokensTotal: 0,
      compileCompletionTokensTotal: 0,
      compileTotalTokensTotal: 0,
      compileUsageCallCount: 0,
      emptyCompileSourceUpdatedAt: { [item.id]: item.updatedAt }
    })

    const result = await compileMemoryNotesTick()

    expect(result.skipped).toBe(false)
    expect(result.processedSources).toBe(0)
    expect(requestDreamingCompileBatch).not.toHaveBeenCalled()
  })

  it('empty 标记后源 updatedAt 前进 → 重新入队编译', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: { title: 'Empty stale marker', url: 'https://example.com/empty-stale' },
      now: () => '2026-07-23T06:00:00.000Z'
    })
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([item])
    vi.mocked(memoryItemRepository.getById).mockResolvedValue(item)
    vi.mocked(memoryNotesRepository.listBySource).mockResolvedValue([])
    vi.mocked(memoryNotesMetaRepository.getMeta).mockResolvedValue({
      ownerId: OWNER_ID,
      schemaVersion: 1,
      builtAt: '2026-07-22T06:00:00.000Z',
      itemCount: 0,
      dirty: false,
      lastDreamRunId: 'dream_prev',
      lastCursor: '',
      lastRunAt: '2026-07-22T06:00:00.000Z',
      noteHitCounts: {},
      compilePromptTokensTotal: 0,
      compileCompletionTokensTotal: 0,
      compileTotalTokensTotal: 0,
      compileUsageCallCount: 0,
      // 标记停在旧 updatedAt，源已前进
      emptyCompileSourceUpdatedAt: { [item.id]: '2026-07-22T06:00:00.000Z' }
    })
    vi.mocked(requestDreamingCompileBatch).mockResolvedValue({
      ok: true,
      model: 'test-model',
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      results: [
        {
          sourceId: item.id,
          status: 'ok',
          propositions: [
            {
              text: 'requeued prop',
              sourceQuote: 'Empty stale marker',
              topicAnchor: ['requeue']
            }
          ]
        }
      ]
    })
    vi.mocked(memoryNotesRepository.putProposition).mockResolvedValue(
      makeStaleNote(item.id, item.updatedAt)
    )

    const result = await compileMemoryNotesTick()
    expect(result.processedSources).toBe(1)
    expect(requestDreamingCompileBatch).toHaveBeenCalledTimes(1)
    expect(memoryNotesMetaRepository.clearEmptyCompileSource).toHaveBeenCalledWith(
      OWNER_ID,
      item.id
    )
  })

  it('半残行（dropped）保留旧命题，不删 notes', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: { title: 'Half residual source', url: 'https://example.com/half' },
      now: () => '2026-07-22T06:00:00.000Z'
    })
    const oldNote = makeStaleNote(item.id, '2026-07-21T06:00:00.000Z')
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([item])
    vi.mocked(memoryItemRepository.getById).mockResolvedValue(item)
    vi.mocked(memoryNotesRepository.listBySource).mockResolvedValue([oldNote])
    vi.mocked(requestDreamingCompileBatch).mockResolvedValue({
      ok: true,
      model: 'test-model',
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      results: [
        {
          sourceId: item.id,
          status: 'dropped',
          propositions: []
        }
      ]
    })

    const result = await compileMemoryNotesTick()
    expect(result.processedSources).toBe(0)
    expect(result.failedSources).toBe(1)
    expect(memoryNotesRepository.deleteBySource).not.toHaveBeenCalled()
    expect(memoryNotesMetaRepository.markEmptyCompileSource).not.toHaveBeenCalled()
  })

  it('最旧未编译条目在「最新 500」窗外仍被编译（升序取最旧缺口）', async () => {
    const localProfileId = '22222222-2222-4222-8222-222222222222'
    const oldGap = createBookmarkMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: localProfileId,
      payload: { title: 'Old gap outside newest-500', url: 'https://example.com/old-gap' },
      now: () => '2020-01-01T00:00:00.000Z'
    })
    Object.assign(oldGap, { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' })

    const compiledNewer = Array.from({ length: 500 }, (_v, index) => {
      const item = createBookmarkMemoryItem({
        ownerId: OWNER_ID,
        sourceLocalProfileId: localProfileId,
        payload: {
          title: `Compiled newer ${index}`,
          url: `https://example.com/newer-${index}`
        },
        now: () => `2026-01-01T00:00:${String(index % 60).padStart(2, '0')}.000Z`
      })
      Object.assign(item, {
        id: `bbbbbbbb-bbbb-4bbb-8bbb-${String(index).padStart(12, '0')}`
      })
      return item
    })

    const allItems = [oldGap, ...compiledNewer]
    vi.mocked(memoryItemRepository.listByOwner).mockImplementation(async (options = {}) => {
      const sort = options.sort ?? 'newest'
      const limit = options.limit ?? 100
      const offset = options.offset ?? 0
      const sorted = [...allItems].sort((left, right) =>
        sort === 'oldest'
          ? left.updatedAt.localeCompare(right.updatedAt)
          : right.updatedAt.localeCompare(left.updatedAt)
      )
      return sorted.slice(offset, offset + limit)
    })
    vi.mocked(memoryItemRepository.getById).mockImplementation(async id => {
      return allItems.find(row => row.id === id) ?? null
    })
    vi.mocked(memoryNotesRepository.listBySource).mockImplementation(async input => {
      if (input.sourceMemoryItemId === oldGap.id) {
        return []
      }
      // 500 条新条目均已有新鲜命题（sourceUpdatedAt ≥ item.updatedAt → 非 gap）
      const item = allItems.find(row => row.id === input.sourceMemoryItemId)
      return [
        makeStaleNote(input.sourceMemoryItemId, item?.updatedAt ?? '2026-12-31T00:00:00.000Z')
      ]
    })
    vi.mocked(requestDreamingCompileBatch).mockResolvedValue({
      ok: true,
      model: 'test-model',
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      results: [
        {
          sourceId: oldGap.id,
          status: 'ok',
          propositions: [
            {
              text: 'old gap prop',
              sourceQuote: 'Old gap outside newest-500',
              topicAnchor: ['old']
            }
          ]
        }
      ]
    })
    vi.mocked(memoryNotesRepository.putProposition).mockResolvedValue(
      makeStaleNote(oldGap.id, oldGap.updatedAt)
    )

    const result = await compileMemoryNotesTick()

    expect(result.processedSources).toBe(1)
    expect(requestDreamingCompileBatch).toHaveBeenCalledTimes(1)
    expect(vi.mocked(requestDreamingCompileBatch).mock.calls[0]![0][0]!.id).toBe(oldGap.id)
    // 扫描须走 oldest，而非默认 newest 截断
    expect(vi.mocked(memoryItemRepository.listByOwner).mock.calls[0]![0]?.sort).toBe('oldest')
  })

  it('ok 时旧 notes 被替换', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: { title: 'Compile gap source', url: 'https://example.com/gap' },
      now: () => '2026-07-22T06:00:00.000Z'
    })
    const oldNote = makeStaleNote(item.id, '2026-07-21T06:00:00.000Z')
    const written = makeStaleNote(item.id, item.updatedAt)
    written.text = 'new proposition'
    written.dreamRunId = 'dream_new'
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([item])
    vi.mocked(memoryItemRepository.getById).mockResolvedValue(item)
    vi.mocked(memoryNotesRepository.listBySource).mockResolvedValue([oldNote])
    vi.mocked(memoryNotesRepository.putProposition).mockResolvedValue(written)
    vi.mocked(requestDreamingCompileBatch).mockResolvedValue({
      ok: true,
      model: 'test-model',
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      results: [
        {
          sourceId: item.id,
          status: 'ok',
          propositions: [
            {
              text: 'new proposition',
              sourceQuote: 'Compile gap source',
              topicAnchor: ['new']
            }
          ]
        }
      ]
    })

    const result = await compileMemoryNotesTick()

    expect(result.processedSources).toBe(1)
    expect(result.failedSources).toBe(0)
    expect(result.writtenPropositions).toBe(1)
    expect(result.restartedRunForRetry).toBe(false)
    expect(memoryNotesRepository.deleteBySource).toHaveBeenCalled()
    expect(memoryNotesRepository.putProposition).toHaveBeenCalled()
  })

  it('dropped source 下一 tick 被重新编译，重试成功前旧 notes 不变', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: { title: 'Compile gap source', url: 'https://example.com/gap' },
      now: () => '2026-07-22T06:00:00.000Z'
    })
    const oldNote = makeStaleNote(item.id, '2026-07-21T06:00:00.000Z')
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([item])
    vi.mocked(memoryItemRepository.getById).mockResolvedValue(item)
    vi.mocked(memoryNotesRepository.listBySource).mockResolvedValue([oldNote])

    const cursorBox: { current: DreamRunCursor | null } = { current: null }
    vi.mocked(memoryNotesMetaRepository.commitRunCursor).mockImplementation(
      async (_ownerId, cursor) => {
        cursorBox.current = { ...cursor }
      }
    )
    vi.mocked(memoryNotesMetaRepository.readRunCursor).mockImplementation(
      async () => cursorBox.current
    )

    vi.mocked(requestDreamingCompileBatch)
      .mockResolvedValueOnce({
        ok: true,
        model: 'test-model',
        usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
        results: [{ sourceId: item.id, status: 'dropped', propositions: [] }]
      })
      .mockResolvedValueOnce({
        ok: true,
        model: 'test-model',
        usage: { promptTokens: 2, completionTokens: 2, totalTokens: 4 },
        results: [
          {
            sourceId: item.id,
            status: 'ok',
            propositions: [
              {
                text: 'retry proposition',
                sourceQuote: 'Compile gap source',
                topicAnchor: ['retry']
              }
            ]
          }
        ]
      })

    const first = await compileMemoryNotesTick()
    expect(first.failedSources).toBe(1)
    expect(first.restartedRunForRetry).toBe(true)
    expect(memoryNotesRepository.deleteBySource).not.toHaveBeenCalled()
    expect(cursorBox.current?.lastCursor).toBe('')

    const written = makeStaleNote(item.id, item.updatedAt)
    written.text = 'retry proposition'
    vi.mocked(memoryNotesRepository.putProposition).mockResolvedValue(written)

    const second = await compileMemoryNotesTick()
    expect(requestDreamingCompileBatch).toHaveBeenCalledTimes(2)
    expect(second.processedSources).toBe(1)
    expect(second.failedSources).toBe(0)
    expect(second.writtenPropositions).toBe(1)
    expect(second.restartedRunForRetry).toBe(false)
    expect(memoryNotesRepository.deleteBySource).toHaveBeenCalledTimes(1)
  })

  it('isCompileCatchUpDue：从未成功或超期为 true；周期内为 false', () => {
    const now = Date.parse('2026-12-04T12:00:00.000Z')
    expect(isCompileCatchUpDue(null, now)).toBe(true)
    expect(isCompileCatchUpDue(undefined, now)).toBe(true)
    const overdue = new Date(now - DREAMING_ALARM_PERIOD_MINUTES * 60 * 1000).toISOString()
    expect(isCompileCatchUpDue(overdue, now)).toBe(true)
    const recent = new Date(now - 5 * 60 * 1000).toISOString()
    expect(isCompileCatchUpDue(recent, now)).toBe(false)
  })

  it('启动补跑：有缺口且上次成功过期时触发一次 tick', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: { title: 'Catch up source', url: 'https://example.com/catch-up' },
      now: () => '2026-07-22T06:00:00.000Z'
    })
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([item])
    vi.mocked(memoryItemRepository.getById).mockResolvedValue(item)
    vi.mocked(memoryNotesRepository.listBySource).mockResolvedValue([])
    vi.mocked(memoryNotesMetaRepository.getMeta).mockResolvedValue({
      ownerId: OWNER_ID,
      schemaVersion: 1,
      builtAt: '2026-12-01T00:00:00.000Z',
      itemCount: 0,
      dirty: false,
      lastDreamRunId: 'dream_old',
      lastCursor: '',
      lastRunAt: '2026-12-01T00:00:00.000Z',
      noteHitCounts: {},
      compilePromptTokensTotal: 0,
      compileCompletionTokensTotal: 0,
      compileTotalTokensTotal: 0,
      compileUsageCallCount: 0,
      emptyCompileSourceUpdatedAt: {}
    })
    vi.mocked(requestDreamingCompileBatch).mockResolvedValue({
      ok: true,
      model: 'test-model',
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      results: [
        {
          sourceId: item.id,
          status: 'ok',
          propositions: [
            {
              text: 'catch up prop',
              sourceQuote: 'Catch up source',
              topicAnchor: ['catch']
            }
          ]
        }
      ]
    })
    vi.mocked(memoryNotesRepository.putProposition).mockResolvedValue(
      makeStaleNote(item.id, item.updatedAt)
    )

    await maybeCatchUpCompileOnStartup()
    expect(requestDreamingCompileBatch).toHaveBeenCalledTimes(1)
  })

  it('启动补跑：无缺口时不触发 tick', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: { title: 'No gap source', url: 'https://example.com/no-gap' },
      now: () => '2026-07-22T06:00:00.000Z'
    })
    const note = makeStaleNote(item.id, item.updatedAt)
    // sourceUpdatedAt >= item.updatedAt → 非 stale，无缺口
    note.sourceUpdatedAt = item.updatedAt
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([item])
    vi.mocked(memoryNotesRepository.listBySource).mockResolvedValue([note])
    vi.mocked(memoryNotesMetaRepository.getMeta).mockResolvedValue(null)

    await maybeCatchUpCompileOnStartup()
    expect(requestDreamingCompileBatch).not.toHaveBeenCalled()
  })

  it('游标停在高位 UUID、新 gap 条目 UUID 更小时仍被编译（本 tick 回绕一次）', async () => {
    const lowId = '11111111-1111-4111-8111-111111111111'
    const highCursor = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
    const item = createBookmarkMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: { title: 'Wrap gap source', url: 'https://example.com/wrap' },
      now: () => '2026-07-22T06:00:00.000Z'
    })
    // 固定为更小 UUID，模拟游标高位后新增 gap
    Object.assign(item, { id: lowId })

    vi.mocked(memoryNotesMetaRepository.readRunCursor).mockResolvedValue({
      dreamRunId: 'dream_high_cursor',
      lastCursor: highCursor,
      lastRunAt: '2026-12-01T00:00:00.000Z'
    })
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([item])
    vi.mocked(memoryItemRepository.getById).mockResolvedValue(item)
    vi.mocked(memoryNotesRepository.listBySource).mockResolvedValue([])
    vi.mocked(requestDreamingCompileBatch).mockResolvedValue({
      ok: true,
      model: 'test-model',
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      results: [
        {
          sourceId: lowId,
          status: 'ok',
          propositions: [
            {
              text: 'wrap prop',
              sourceQuote: 'Wrap gap source',
              topicAnchor: ['wrap']
            }
          ]
        }
      ]
    })
    vi.mocked(memoryNotesRepository.putProposition).mockResolvedValue(
      makeStaleNote(lowId, item.updatedAt)
    )

    const result = await compileMemoryNotesTick()

    expect(result.skipped).toBe(false)
    expect(result.processedSources).toBe(1)
    expect(requestDreamingCompileBatch).toHaveBeenCalledTimes(1)
    expect(vi.mocked(requestDreamingCompileBatch).mock.calls[0]![0][0]!.id).toBe(lowId)
  })

  it('并发 tick → 第二次 skipped tick_in_flight，不双跑 LLM', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: { title: 'In flight source', url: 'https://example.com/inflight' },
      now: () => '2026-07-22T06:00:00.000Z'
    })
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([item])
    vi.mocked(memoryItemRepository.getById).mockResolvedValue(item)

    let release!: (value: Awaited<ReturnType<typeof requestDreamingCompileBatch>>) => void
    const gate = new Promise<Awaited<ReturnType<typeof requestDreamingCompileBatch>>>(resolve => {
      release = resolve
    })
    vi.mocked(requestDreamingCompileBatch).mockImplementation(() => gate)

    const firstPromise = compileMemoryNotesTick()
    // 等第一趟进入 LLM 等待
    await vi.waitFor(() => {
      expect(requestDreamingCompileBatch).toHaveBeenCalledTimes(1)
    })

    const second = await compileMemoryNotesTick()
    expect(second.skipped).toBe(true)
    expect(second.reason).toBe('tick_in_flight')
    expect(requestDreamingCompileBatch).toHaveBeenCalledTimes(1)

    release({
      ok: true,
      model: 'test-model',
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      results: [
        {
          sourceId: item.id,
          status: 'ok',
          propositions: [
            {
              text: 'inflight prop',
              sourceQuote: 'In flight source',
              topicAnchor: ['inflight']
            }
          ]
        }
      ]
    })
    const first = await firstPromise
    expect(first.skipped).toBe(false)
    expect(first.processedSources).toBe(1)
  })

  it('toCompileInput：title/note 超长 slice 到 schema 上限', () => {
    const longTitle = 'T'.repeat(DREAMING_COMPILE_TITLE_MAX_CHARS + 80)
    const longNote = 'N'.repeat(DREAMING_COMPILE_NOTE_MAX_CHARS + 120)
    const item = createBookmarkMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: { title: longTitle, url: 'https://example.com/poison' },
      clues: { note: longNote },
      now: () => '2026-07-22T06:00:00.000Z'
    })
    const input = toCompileInput(item)
    expect(input).not.toBeNull()
    expect(input!.title).toHaveLength(DREAMING_COMPILE_TITLE_MAX_CHARS)
    expect(input!.note).toHaveLength(DREAMING_COMPILE_NOTE_MAX_CHARS)
  })

  it('延后 tick（无成功处理）不得 touchLastRunAt', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: { title: 'Deferred source', url: 'https://example.com/deferred' },
      now: () => '2026-07-22T06:00:00.000Z'
    })
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([item])
    vi.mocked(memoryItemRepository.getById).mockResolvedValue(item)
    vi.mocked(requestDreamingCompileBatch).mockResolvedValue({
      ok: false,
      deferred: true,
      errorCode: 'daily_cap_exceeded'
    })

    const result = await compileMemoryNotesTick()
    expect(result.deferred).toBe(true)
    expect(result.processedSources).toBe(0)

    const touchFlags = vi
      .mocked(memoryNotesMetaRepository.commitRunCursor)
      .mock.calls.map(call => call[3]?.touchLastRunAt === true)
    expect(touchFlags.every(flag => flag === false)).toBe(true)
  })

  it('成功处理 source 时 touchLastRunAt=true', async () => {
    const item = createBookmarkMemoryItem({
      ownerId: OWNER_ID,
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: { title: 'Success source', url: 'https://example.com/success' },
      now: () => '2026-07-22T06:00:00.000Z'
    })
    vi.mocked(memoryItemRepository.listByOwner).mockResolvedValue([item])
    vi.mocked(memoryItemRepository.getById).mockResolvedValue(item)
    vi.mocked(requestDreamingCompileBatch).mockResolvedValue({
      ok: true,
      model: 'test-model',
      usage: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      results: [
        {
          sourceId: item.id,
          status: 'ok',
          propositions: [
            {
              text: 'success prop',
              sourceQuote: 'Success source',
              topicAnchor: ['ok']
            }
          ]
        }
      ]
    })
    vi.mocked(memoryNotesRepository.putProposition).mockResolvedValue(
      makeStaleNote(item.id, item.updatedAt)
    )

    await compileMemoryNotesTick()
    const touched = vi
      .mocked(memoryNotesMetaRepository.commitRunCursor)
      .mock.calls.some(call => call[3]?.touchLastRunAt === true)
    expect(touched).toBe(true)
  })
})
