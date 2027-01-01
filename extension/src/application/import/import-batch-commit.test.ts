import 'fake-indexeddb/auto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { commitImport, IMPORT_COMMIT_CHUNK_SIZE } from '@/application/import/import-commit'
import { prependImportBatchRecord } from '@/application/import/import-batch-record'
import { appendImportNoteEntry, mergeImportNoteOnDuplicate } from '@/application/import/import-note'
import { undoImportBatch } from '@/application/import/import-undo'
import { buildImportDedupeKey } from '@/core/import/dedupe-key'
import type { ImportCandidate } from '@/core/import/import-candidate'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { dreamingDuplicateGroupRepository } from '@/infrastructure/indexeddb/dreaming-duplicate-group-repository'
import { keywordIndexRepository } from '@/infrastructure/indexeddb/keyword-index-repository'
import { indexedDBManager } from '@/infrastructure/indexeddb/manager'
import { resetMemoryDatabaseInitializationForTests } from '@/infrastructure/indexeddb/memory-db'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'

const localProfile: LocalProfile = {
  localProfileId: '11111111-1111-4111-8111-111111111111',
  createdAt: '2027-01-02T06:00:00.000Z',
  schemaVersion: 1
}

const OWNER = localProfile.localProfileId

function makeCandidate(
  partial: Partial<ImportCandidate> & Pick<ImportCandidate, 'text' | 'originPath'>
): ImportCandidate {
  return {
    tags: [],
    dedupeKey: buildImportDedupeKey(partial.text, partial.sourceUrl),
    ...partial,
    text: partial.text
  }
}

function createChromeStorageMock() {
  const bag = new Map<string, unknown>()
  return {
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
        remove: vi.fn(async (keys: string | string[]) => {
          for (const k of Array.isArray(keys) ? keys : [keys]) {
            bag.delete(k)
          }
        })
      }
    },
    bag
  }
}

async function resetDb(): Promise<void> {
  resetMemoryDatabaseInitializationForTests()
  vi.stubGlobal('chrome', createChromeStorageMock())
  await chrome.storage.local.set({ [LOCAL_PROFILE_STORAGE_KEY]: localProfile })
  for (const database of await indexedDB.databases()) {
    if (database.name) {
      indexedDB.deleteDatabase(database.name)
    }
  }
}

function build20kDataset(): ImportCandidate[] {
  const totalUnique = 19_500
  const totalDuplicates = 490
  const totalInvalid = 10
  const list: ImportCandidate[] = []

  for (let i = 0; i < totalUnique; i += 1) {
    const fileIndex = Math.floor(i / 50)
    list.push(
      makeCandidate({
        text: `Batch benchmark excerpt #${i} — knowledge snippet for file ${fileIndex}`,
        title: `Doc ${fileIndex}`,
        sourceLabel: `vault/folder-${fileIndex % 20}/doc-${fileIndex}.md`,
        originPath: `vault/doc-${fileIndex}.md#${i}`
      })
    )
  }

  for (let i = 0; i < totalDuplicates; i += 1) {
    // 跨分块重复：重复前 490 条（跨越多个 500 条分块）
    const orig = list[i * 39]!
    list.push(
      makeCandidate({
        text: orig.text,
        title: orig.title,
        sourceLabel: orig.sourceLabel,
        originPath: `dup/dup-${i}.md`
      })
    )
  }

  for (let i = 0; i < totalInvalid; i += 1) {
    // 空正文触发 schema 校验失败，验证单条失败隔离
    list.push(
      makeCandidate({
        text: '',
        title: `Bad ${i}`,
        originPath: `bad/invalid-${i}.md`
      })
    )
  }

  return list
}

describe('commitImport 批量入库与真实进度', () => {
  beforeEach(async () => {
    await resetDb()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('批量去重（库内 + 批内 + 跨分块）且单条失败不回滚整块', async () => {
    await memoryItemRepository.createTextExcerpt({
      payload: { selectedText: 'already-in-db', pageTitle: 'Seed', sourceLabel: 'seed.md' },
      captureEntry: 'import'
    })

    const candidates: ImportCandidate[] = [
      makeCandidate({ text: 'already-in-db', sourceLabel: 'seed.md', originPath: '0.md' }),
      makeCandidate({ text: '', originPath: 'bad-1.md' })
    ]
    for (let i = 0; i < IMPORT_COMMIT_CHUNK_SIZE + 5; i += 1) {
      candidates.push(
        makeCandidate({
          text: `unique-item-${i}`,
          sourceLabel: 'pack.md',
          originPath: `pack.md#${i}`
        })
      )
    }
    // 跨分块重复第 0 条新增
    candidates.push(
      makeCandidate({
        text: 'unique-item-0',
        sourceLabel: 'pack.md',
        note: '跨分块重复补注',
        originPath: 'pack-dup.md'
      })
    )

    const bumpMock = vi.fn(async () => 1)
    const cloudMock = vi.fn()
    const embedMock = vi.fn()

    const report = await commitImport(candidates, { fileName: 'mix-chunk.zip' }, undefined, {
      getOwnerId: async () => OWNER,
      createTextExcerpt: memoryItemRepository.createTextExcerpt.bind(memoryItemRepository),
      createTextExcerptsBatch:
        memoryItemRepository.createTextExcerptsBatch.bind(memoryItemRepository),
      loadActiveTextExcerptDedupeMap:
        memoryItemRepository.loadActiveTextExcerptDedupeMap.bind(memoryItemRepository),
      applyBatchTextExcerptSideEffects:
        memoryItemRepository.applyBatchTextExcerptSideEffects.bind(memoryItemRepository),
      getLocalProfileId: async () => OWNER,
      bumpVaultRevision: bumpMock,
      scheduleCloudSync: cloudMock,
      scheduleEmbeddingMaintenance: embedMock,
      prependBatchRecord: prependImportBatchRecord,
      appendImportNoteEntry,
      mergeImportNoteOnDuplicate
    })

    expect(report.importedCount).toBe(IMPORT_COMMIT_CHUNK_SIZE + 5)
    expect(report.duplicateCount).toBe(2)
    expect(report.failedCount).toBe(1)
    expect(report.failures[0]?.path).toBe('bad-1.md')
    expect(report.notesMergedCount).toBe(1)
    expect(bumpMock).toHaveBeenCalledOnce()
    expect(cloudMock).toHaveBeenCalledOnce()
    expect(embedMock).toHaveBeenCalledOnce()
    expect(embedMock).toHaveBeenCalledWith('file_import')

    const stored = await memoryItemRepository.listAllActiveByOwner({ type: 'text_excerpt' })
    expect(stored).toHaveLength(IMPORT_COMMIT_CHUNK_SIZE + 6)
  })

  it('派生副作用失败（倒排 / Dreaming）不阻断主条目落库', async () => {
    vi.spyOn(keywordIndexRepository, 'applyItemTokenDiffs').mockRejectedValue(
      new Error('keyword_boom')
    )
    vi.spyOn(keywordIndexRepository, 'markDirty').mockRejectedValue(new Error('dirty_boom'))
    vi.spyOn(dreamingDuplicateGroupRepository, 'upsertLinks').mockRejectedValue(
      new Error('dreaming_boom')
    )

    const candidates = Array.from({ length: 12 }, (_, i) =>
      makeCandidate({ text: `resilient-${i}`, originPath: `r-${i}.md` })
    )
    const report = await commitImport(candidates, { fileName: 'resilient.zip' })

    expect(report.importedCount).toBe(12)
    expect(report.failedCount).toBe(0)
    const stored = await memoryItemRepository.listAllActiveByOwner({ type: 'text_excerpt' })
    expect(stored).toHaveLength(12)
  })

  it('导入中途取消：保留已入库条目、收尾副作用各一次、且支持整批撤销', async () => {
    const total = IMPORT_COMMIT_CHUNK_SIZE * 2 + 100
    const candidates = Array.from({ length: total }, (_, i) =>
      makeCandidate({ text: `cancel-item-${i}`, title: `Cancel ${i}`, originPath: `c-${i}.md` })
    )

    const controller = new AbortController()
    const progressLog: Array<[number, number]> = []
    const bumpMock = vi.fn(async () => 1)
    const cloudMock = vi.fn()
    const embedMock = vi.fn()

    const report = await commitImport(
      candidates,
      { fileName: 'cancel.zip', signal: controller.signal },
      (done, t) => {
        progressLog.push([done, t])
        if (done >= IMPORT_COMMIT_CHUNK_SIZE) {
          controller.abort()
        }
      },
      {
        getOwnerId: async () => OWNER,
        createTextExcerpt: memoryItemRepository.createTextExcerpt.bind(memoryItemRepository),
        createTextExcerptsBatch:
          memoryItemRepository.createTextExcerptsBatch.bind(memoryItemRepository),
        loadActiveTextExcerptDedupeMap:
          memoryItemRepository.loadActiveTextExcerptDedupeMap.bind(memoryItemRepository),
        applyBatchTextExcerptSideEffects:
          memoryItemRepository.applyBatchTextExcerptSideEffects.bind(memoryItemRepository),
        getLocalProfileId: async () => OWNER,
        bumpVaultRevision: bumpMock,
        scheduleCloudSync: cloudMock,
        scheduleEmbeddingMaintenance: embedMock,
        prependBatchRecord: prependImportBatchRecord,
        appendImportNoteEntry,
        mergeImportNoteOnDuplicate
      }
    )

    expect(report.cancelled).toBe(true)
    expect(report.importedCount).toBe(IMPORT_COMMIT_CHUNK_SIZE)
    expect(progressLog).toEqual([[IMPORT_COMMIT_CHUNK_SIZE, total]])
    expect(bumpMock).toHaveBeenCalledOnce()
    expect(cloudMock).toHaveBeenCalledOnce()
    expect(embedMock).toHaveBeenCalledOnce()

    const storedBeforeUndo = await memoryItemRepository.listAllActiveByOwner({
      type: 'text_excerpt'
    })
    expect(storedBeforeUndo).toHaveLength(IMPORT_COMMIT_CHUNK_SIZE)

    const undoResult = await undoImportBatch(report.batchId)
    expect(undoResult.deletedCount).toBe(IMPORT_COMMIT_CHUNK_SIZE)
    expect(undoResult.ownerMismatch).toBe(false)

    const storedAfterUndo = await memoryItemRepository.listAllActiveByOwner({
      type: 'text_excerpt'
    })
    expect(storedAfterUndo).toHaveLength(0)
  })

  it('20,000 条压测对比：新批量路径 vs 旧逐条路径（实测耗时、IDB 事务数与计数准确度）', async () => {
    const dataset = build20kDataset()
    expect(dataset).toHaveLength(20_000)

    // 1) 新批量路径
    await resetDb()
    const txSpyBatch = vi.spyOn(indexedDBManager, 'withTransaction')
    const batchProgress: Array<[number, number]> = []
    const batchBump = vi.fn(async () => 1)
    const batchCloud = vi.fn()
    const batchEmbed = vi.fn()

    const batchStart = performance.now()
    const batchReport = await commitImport(
      dataset,
      { fileName: 'bench-20k-batch.zip' },
      (done, total) => {
        batchProgress.push([done, total])
      },
      {
        getOwnerId: async () => OWNER,
        createTextExcerpt: memoryItemRepository.createTextExcerpt.bind(memoryItemRepository),
        createTextExcerptsBatch:
          memoryItemRepository.createTextExcerptsBatch.bind(memoryItemRepository),
        loadActiveTextExcerptDedupeMap:
          memoryItemRepository.loadActiveTextExcerptDedupeMap.bind(memoryItemRepository),
        applyBatchTextExcerptSideEffects:
          memoryItemRepository.applyBatchTextExcerptSideEffects.bind(memoryItemRepository),
        getLocalProfileId: async () => OWNER,
        bumpVaultRevision: batchBump,
        scheduleCloudSync: batchCloud,
        scheduleEmbeddingMaintenance: batchEmbed,
        prependBatchRecord: prependImportBatchRecord,
        appendImportNoteEntry,
        mergeImportNoteOnDuplicate
      }
    )
    const batchElapsedMs = Math.round(performance.now() - batchStart)
    const batchTxCount = txSpyBatch.mock.calls.length
    txSpyBatch.mockRestore()

    expect(batchReport.importedCount).toBe(19_500)
    expect(batchReport.duplicateCount).toBe(490)
    expect(batchReport.failedCount).toBe(10)
    expect(batchReport.cancelled).toBeUndefined()
    expect(batchBump).toHaveBeenCalledOnce()
    expect(batchCloud).toHaveBeenCalledOnce()
    expect(batchEmbed).toHaveBeenCalledOnce()
    expect(batchProgress[batchProgress.length - 1]).toEqual([20_000, 20_000])
    expect(batchElapsedMs).toBeLessThan(60_000)

    // 2) 旧逐条路径（同数据集 20,000 条）
    await resetDb()
    const txSpyLegacy = vi.spyOn(indexedDBManager, 'withTransaction')
    const legacyBump = vi.fn(async () => 1)
    const legacyCloud = vi.fn()
    const legacyEmbed = vi.fn()

    const legacyStart = performance.now()
    const legacyReport = await commitImport(
      dataset,
      { fileName: 'bench-20k-legacy.zip' },
      undefined,
      {
        getOwnerId: async () => OWNER,
        createTextExcerpt: memoryItemRepository.createTextExcerpt.bind(memoryItemRepository),
        bumpVaultRevision: legacyBump,
        scheduleCloudSync: legacyCloud,
        scheduleEmbeddingMaintenance: legacyEmbed,
        prependBatchRecord: prependImportBatchRecord,
        appendImportNoteEntry,
        mergeImportNoteOnDuplicate
      }
    )
    const legacyElapsedMs = Math.round(performance.now() - legacyStart)
    const legacyTxCount = txSpyLegacy.mock.calls.length
    txSpyLegacy.mockRestore()

    expect(legacyReport.importedCount).toBe(19_500)
    expect(legacyReport.duplicateCount).toBe(490)
    expect(legacyReport.failedCount).toBe(10)

    console.info(
      '[BENCH 20K]',
      JSON.stringify({
        totalCandidates: dataset.length,
        batch: {
          elapsedMs: batchElapsedMs,
          txCount: batchTxCount,
          progressCallbacks: batchProgress.length,
          importedCount: batchReport.importedCount,
          duplicateCount: batchReport.duplicateCount,
          failedCount: batchReport.failedCount
        },
        legacy: {
          elapsedMs: legacyElapsedMs,
          txCount: legacyTxCount,
          importedCount: legacyReport.importedCount,
          duplicateCount: legacyReport.duplicateCount,
          failedCount: legacyReport.failedCount
        },
        speedupRatio: Number((legacyElapsedMs / Math.max(1, batchElapsedMs)).toFixed(2)),
        txReductionRatio: Number((legacyTxCount / Math.max(1, batchTxCount)).toFixed(1))
      })
    )

    expect(batchTxCount).toBeLessThan(200)
    expect(legacyTxCount).toBeGreaterThan(50_000)
  }, 300_000)
})
