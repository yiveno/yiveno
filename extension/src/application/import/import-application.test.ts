import { beforeEach, describe, expect, it, vi } from 'vitest'

import { readImportBatchesStoreForTests } from '@/application/import/import-batch-record'
import { commitImport } from '@/application/import/import-commit'
import { previewImport } from '@/application/import/import-preview'
import { undoImportBatch } from '@/application/import/import-undo'
import { mapImportCandidateToCreateInput } from '@/application/import/map-import-candidate'
import { buildImportCandidateDedupeKey } from '@/application/import/import-candidate-dedupe'
import { buildImportDedupeKey } from '@/core/import/dedupe-key'
import type { ImportCandidate } from '@/core/import/import-candidate'
import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
const scheduleLlmMock = vi.hoisted(() => vi.fn())
const enqueueTitleLlmMock = vi.hoisted(() => vi.fn())

vi.mock('@/application/memory/schedule-async-memory-llm-enrichment', () => ({
  scheduleAsyncMemoryLlmEnrichment: scheduleLlmMock,
  enqueuePendingManualExcerptTitleEnrichments: enqueueTitleLlmMock
}))

function candidate(
  partial: Partial<ImportCandidate> & Pick<ImportCandidate, 'text' | 'originPath'>
): ImportCandidate {
  const text = partial.text
  const sourceUrl = partial.sourceUrl
  return {
    tags: [],
    dedupeKey: partial.dedupeKey ?? buildImportDedupeKey(text, sourceUrl),
    ...partial,
    text
  }
}

describe('previewImport', () => {
  it('预览新旧计数与前五抽样', async () => {
    const existingKey = buildImportCandidateDedupeKey({ text: 'dup', sourceUrl: 'https://a.com' })
    const result = await previewImport(
      [
        candidate({ text: 'new1', originPath: 'a.md' }),
        candidate({ text: 'dup', originPath: 'b.md', sourceUrl: 'https://a.com' }),
        candidate({ text: 'new2', originPath: 'c.md' })
      ],
      {
        listActiveTextExcerpts: async () => [
          createTextExcerptMemoryItem({
            ownerId: 'o',
            sourceLocalProfileId: 'p',
            payload: { selectedText: 'dup', sourceUrl: 'https://a.com', pageTitle: '' },
            captureEntry: 'import'
          })
        ]
      }
    )
    expect(result.newCount).toBe(2)
    expect(result.duplicateCount).toBe(1)
    expect(result.sampleNewEntries).toHaveLength(2)
    expect(existingKey).toBeTruthy()
  })

  it('批内重复', async () => {
    const r = await previewImport(
      [
        candidate({ text: 'same', originPath: '1.md' }),
        candidate({ text: 'same', originPath: '2.md' })
      ],
      { listActiveTextExcerpts: async () => [] }
    )
    expect(r.newCount).toBe(1)
    expect(r.withinBatchDuplicateCount).toBe(1)
  })

  it('软删条目不参与库内重复', async () => {
    const r = await previewImport(
      [candidate({ text: 'revive', originPath: 'x.md', sourceUrl: 'https://r.com' })],
      { listActiveTextExcerpts: async () => [] }
    )
    expect(r.duplicateCount).toBe(0)
    expect(r.newCount).toBe(1)
  })
})

describe('mapImportCandidateToCreateInput', () => {
  it('落库映射全字段与 titleSource user', () => {
    const mapped = mapImportCandidateToCreateInput(
      candidate({
        text: 'Body',
        title: 'My Title',
        sourceUrl: 'https://ex.com/p',
        sourceLabel: 'lbl',
        note: 'note',
        tags: ['t1'],
        createdAt: '2019-06-01T00:00:00.000Z',
        originPath: 'f.md'
      }),
      '2026-01-01T00:00:00.000Z'
    )
    expect(mapped.payload.selectedText).toBe('Body')
    expect(mapped.payload.pageTitle).toBe('My Title')
    expect(mapped.payload.sourceUrl).toBe('https://ex.com/p')
    expect(mapped.payload.sourceLabel).toBe('lbl')
    expect(mapped.clues?.title).toBe('My Title')
    expect(mapped.clues?.titleSource).toBe('user')
    expect(mapped.clues?.note).toBeUndefined()
    expect(mapped.clues?.tags).toEqual(['t1'])
    expect(mapped.captureEntry).toBe('import')
    expect(mapped.createdAt).toBe('2019-06-01T00:00:00.000Z')
  })

  it('无标题 titleSource derived', () => {
    const mapped = mapImportCandidateToCreateInput(
      candidate({ text: 'Line one\nline two', originPath: 't.txt' }),
      '2026-01-01T00:00:00.000Z'
    )
    expect(mapped.clues?.titleSource).toBe('derived')
    expect(mapped.payload.pageTitle).toBe('')
    expect(mapped.clues?.title).toBe('Line one')
  })

  it('createdAt 未来时间回退为不写 createdAt', () => {
    const mapped = mapImportCandidateToCreateInput(
      candidate({
        text: 'x',
        originPath: 'a',
        createdAt: '2099-01-01T00:00:00.000Z'
      }),
      '2026-01-01T00:00:00.000Z'
    )
    expect(mapped.createdAt).toBeUndefined()
  })
})

describe('commitImport', () => {
  const bumpMock = vi.fn(async () => 1)
  const cloudMock = vi.fn()
  const embedMaintMock = vi.fn()
  const prependMock = vi.fn(async () => undefined)

  beforeEach(() => {
    bumpMock.mockClear()
    cloudMock.mockClear()
    embedMaintMock.mockClear()
    prependMock.mockClear()
    scheduleLlmMock.mockClear()
    enqueueTitleLlmMock.mockClear()
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async () => ({})),
          set: vi.fn(async () => undefined),
          remove: vi.fn(async () => undefined)
        }
      }
    })
  })

  it('单条失败不整批回滚；duplicate 计重复', async () => {
    const created = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { selectedText: 'ok', pageTitle: 'T' },
      captureEntry: 'import',
      clues: { title: 'T', titleSource: 'user' }
    })
    const createMock = vi
      .fn()
      .mockResolvedValueOnce({ item: created, duplicate: false, mediaRefCount: 0 })
      .mockResolvedValueOnce({
        item: created,
        duplicate: true,
        mediaRefCount: 0
      })
      .mockRejectedValueOnce(new Error('boom'))

    const report = await commitImport(
      [
        candidate({ text: 'ok', originPath: '1.md', title: 'T' }),
        candidate({ text: 'dup', originPath: '2.md' }),
        candidate({ text: 'fail', originPath: '3.md' })
      ],
      { fileName: 'mix.zip' },
      undefined,
      {
        getOwnerId: async () => 'o',
        createTextExcerpt: createMock,
        bumpVaultRevision: bumpMock,
        scheduleCloudSync: cloudMock,
        scheduleEmbeddingMaintenance: embedMaintMock,
        prependBatchRecord: prependMock,
        appendImportNoteEntry: vi.fn(async () => null),
        mergeImportNoteOnDuplicate: vi.fn(async () => ({ merged: false, noteEntryId: null }))
      }
    )

    expect(report.importedCount).toBe(1)
    expect(report.duplicateCount).toBe(1)
    expect(report.failedCount).toBe(1)
    expect(createMock).toHaveBeenCalledTimes(3)
    expect(bumpMock).toHaveBeenCalledOnce()
    expect(cloudMock).toHaveBeenCalledOnce()
    expect(embedMaintMock).toHaveBeenCalledWith('file_import')
    expect(scheduleLlmMock).not.toHaveBeenCalled()
    expect(enqueueTitleLlmMock).not.toHaveBeenCalled()
  })

  it('进度回调真实计数', async () => {
    const item = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { selectedText: 't', pageTitle: '' },
      captureEntry: 'import'
    })
    const createMock = vi.fn().mockResolvedValue({
      item,
      duplicate: false,
      mediaRefCount: 0
    })
    const progress: number[] = []
    const list = Array.from({ length: 55 }, (_, i) =>
      candidate({ text: `t${i}`, originPath: `${i}.md` })
    )
    await commitImport(
      list,
      { fileName: 'big.csv' },
      (done, total) => {
        progress.push(done)
        expect(total).toBe(55)
      },
      {
        getOwnerId: async () => 'o',
        createTextExcerpt: createMock,
        bumpVaultRevision: bumpMock,
        scheduleCloudSync: cloudMock,
        scheduleEmbeddingMaintenance: embedMaintMock,
        prependBatchRecord: prependMock,
        appendImportNoteEntry: vi.fn(async () => null),
        mergeImportNoteOnDuplicate: vi.fn(async () => ({ merged: false, noteEntryId: null }))
      }
    )
    expect(progress).toContain(50)
    expect(progress[progress.length - 1]).toBe(55)
  })
})

describe('import batch record retention', () => {
  beforeEach(() => {
    const bag = new Map<string, unknown>()
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async (key: string | string[]) => {
            const k = Array.isArray(key) ? key[0]! : key
            const v = bag.get(k)
            return v === undefined ? {} : { [k]: v }
          }),
          set: vi.fn(async (entry: Record<string, unknown>) => {
            for (const [k, v] of Object.entries(entry)) {
              bag.set(k, v)
            }
          }),
          remove: vi.fn(async () => undefined)
        }
      }
    })
  })

  it('批次记录只留五批', async () => {
    const { prependImportBatchRecord } = await import('@/application/import/import-batch-record')
    for (let i = 0; i < 7; i += 1) {
      await prependImportBatchRecord({
        batchId: `b${i}`,
        ownerId: '11111111-1111-4111-8111-111111111111',
        fileName: `f${i}`,
        importedAt: `2026-01-0${i + 1}T00:00:00.000Z`,
        importedCount: 1,
        duplicateCount: 0,
        failedCount: 0,
        noteEntryIds: [],
        items: [{ id: `id${i}`, contentHash: 'abc' }]
      })
    }
    const store = await readImportBatchesStoreForTests()
    expect(store.batches).toHaveLength(5)
    expect(store.batches[0]?.batchId).toBe('b6')
    expect(store.batches[4]?.batchId).toBe('b2')
    expect(store.batches.some(b => b.batchId === 'b0')).toBe(false)
  })
})

describe('undoImportBatch', () => {
  it('撤销删未改、保留已改', async () => {
    const unchanged = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { selectedText: 'keep-del', pageTitle: 'T' },
      captureEntry: 'import',
      clues: { title: 'T', titleSource: 'user', note: 'n' }
    })
    const edited = createTextExcerptMemoryItem({
      ownerId: 'o',
      sourceLocalProfileId: 'p',
      payload: { selectedText: 'edited body', pageTitle: 'T' },
      captureEntry: 'import',
      clues: { title: 'T', titleSource: 'user' }
    })

    const { computeImportItemContentHash } =
      await import('@/application/import/import-content-hash')

    const findBatch = vi.fn().mockResolvedValue({
      batchId: 'batch-1',
      ownerId: 'o',
      fileName: 'f',
      importedAt: '2026-01-01T00:00:00.000Z',
      importedCount: 2,
      duplicateCount: 0,
      failedCount: 0,
      noteEntryIds: [],
      items: [
        {
          id: unchanged.id,
          contentHash: computeImportItemContentHash({
            text: 'keep-del',
            title: 'T',
            note: 'n'
          })
        },
        {
          id: edited.id,
          contentHash: computeImportItemContentHash({
            text: 'orig',
            title: 'T'
          })
        }
      ]
    })
    const getById = vi.fn(async (id: string) => {
      if (id === unchanged.id) {
        return unchanged
      }
      if (id === edited.id) {
        return edited
      }
      return null
    })
    const softDelete = vi.fn(async (id: string) => (id === unchanged.id ? unchanged : null))
    const removeBatch = vi.fn(async () => undefined)

    const result = await undoImportBatch('batch-1', {
      getOwnerId: async () => 'o',
      findBatch,
      removeBatch,
      getById,
      softDelete,
      deleteNoteEntry: vi.fn(async () => null),
      bumpVaultRevision: vi.fn(async () => 1),
      scheduleCloudSync: vi.fn(),
      scheduleEmbeddingMaintenance: vi.fn()
    })

    expect(result.deletedCount).toBe(1)
    expect(result.retainedEditedCount).toBe(1)
    expect(softDelete).toHaveBeenCalledWith(unchanged.id)
    expect(removeBatch).toHaveBeenCalledWith('batch-1')
  })

  it('undoImportBatch 分块走 getManyByIds + softDeleteMany，透传 done/total 进度且保留已改动条目', async () => {
    const { computeImportItemContentHash } =
      await import('@/application/import/import-content-hash')

    const TOTAL = 450
    const EDITED_INDEXES = new Set([0, 200, 449])
    const allItems = Array.from({ length: TOTAL }, (_, idx) => {
      const isEdited = EDITED_INDEXES.has(idx)
      return createTextExcerptMemoryItem({
        ownerId: 'o',
        sourceLocalProfileId: 'p',
        payload: {
          selectedText: isEdited ? `edited-${idx}` : `orig-${idx}`,
          pageTitle: `Title-${idx}`
        },
        captureEntry: 'import',
        clues: { title: `Title-${idx}`, titleSource: 'user' }
      })
    })
    const itemById = new Map(allItems.map(item => [item.id, item]))

    const findBatch = vi.fn().mockResolvedValue({
      batchId: 'batch-chunked',
      ownerId: 'o',
      fileName: 'bulk.md',
      importedAt: '2027-01-01T00:00:00.000Z',
      importedCount: TOTAL,
      duplicateCount: 0,
      failedCount: 0,
      noteEntryIds: [],
      items: allItems.map((item, idx) => ({
        id: item.id,
        contentHash: computeImportItemContentHash({
          text: `orig-${idx}`,
          title: `Title-${idx}`
        })
      }))
    })

    const getManyByIds = vi.fn(async (ids: readonly string[]) =>
      ids
        .map(id => itemById.get(id))
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
    )
    const softDeleteMany = vi.fn(
      async (ids: readonly string[], _options?: { totalCountHint?: number }) => ({
        deletedIds: [...ids],
        notFoundIds: [],
        failedIds: [],
        newlyDeletedCount: ids.length,
        hasDeletedExcerpt: true,
        hasDeletedBookmark: false
      })
    )
    const getById = vi.fn()
    const softDelete = vi.fn()
    const removeBatch = vi.fn(async () => undefined)
    const progressSnapshots: Array<[number, number]> = []

    const result = await undoImportBatch(
      'batch-chunked',
      {
        getOwnerId: async () => 'o',
        findBatch,
        removeBatch,
        getById,
        getManyByIds,
        softDelete,
        softDeleteMany,
        deleteNoteEntry: vi.fn(async () => null),
        bumpVaultRevision: vi.fn(async () => 1),
        scheduleCloudSync: vi.fn(),
        scheduleEmbeddingMaintenance: vi.fn()
      },
      (done, total) => {
        progressSnapshots.push([done, total])
      }
    )

    expect(result.deletedCount).toBe(TOTAL - EDITED_INDEXES.size)
    expect(result.retainedEditedCount).toBe(EDITED_INDEXES.size)
    expect(result.missingCount).toBe(0)
    expect(getById).not.toHaveBeenCalled()
    expect(softDelete).not.toHaveBeenCalled()
    // 450 条按 200 分块：200 / 200 / 50 共 3 轮
    expect(getManyByIds).toHaveBeenCalledTimes(3)
    expect(softDeleteMany).toHaveBeenCalledTimes(3)
    for (const call of softDeleteMany.mock.calls) {
      expect(call[1]?.totalCountHint).toBe(TOTAL)
    }
    expect(progressSnapshots).toEqual([
      [0, 450],
      [200, 450],
      [400, 450],
      [450, 450]
    ])
    expect(removeBatch).toHaveBeenCalledWith('batch-chunked')
  })
})
