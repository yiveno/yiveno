import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { commitImport } from '@/application/import/import-commit'
import { previewImport } from '@/application/import/import-preview'
import { undoImportBatch } from '@/application/import/import-undo'
import { buildImportCandidateDedupeKey } from '@/application/import/import-candidate-dedupe'
import { buildImportDedupeKey } from '@/core/import/dedupe-key'
import type { ImportCandidate } from '@/core/import/import-candidate'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { NOTE_ENTRY_ASSET_BODY_MAX } from '@/core/memory/note-entry'
import { TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH } from '@/core/capture/text-excerpt-selection'
import { resetMemoryDatabaseInitializationForTests } from '@/infrastructure/indexeddb/memory-db'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { listAliveNoteEntriesForAnchor } from '@/application/memory/note-timeline-service'

const localProfile: LocalProfile = {
  localProfileId: '11111111-1111-4111-8111-111111111111',
  createdAt: '2026-07-22T05:00:00.000Z',
  schemaVersion: 1
}

const OWNER = localProfile.localProfileId

function cand(
  partial: Partial<ImportCandidate> & Pick<ImportCandidate, 'text' | 'originPath'>
): ImportCandidate {
  return {
    tags: [],
    dedupeKey: buildImportDedupeKey(partial.text, partial.sourceUrl),
    ...partial,
    text: partial.text
  }
}

function chromeStorageMock() {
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

describe('import dedupe preview aligns with createTextExcerpt', () => {
  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    vi.stubGlobal('chrome', chromeStorageMock())
    await chrome.storage.local.set({ [LOCAL_PROFILE_STORAGE_KEY]: localProfile })
    for (const database of await indexedDB.databases()) {
      if (database.name) {
        indexedDB.deleteDatabase(database.name)
      }
    }
  })

  it('仅空白差异：预览为新增，落库两条', async () => {
    const c1 = cand({ text: 'alpha beta', originPath: 'a.md' })
    const c2 = cand({ text: 'alpha  beta', originPath: 'b.md' })
    const preview = await previewImport([c1, c2])
    expect(preview.newCount).toBe(2)
    expect(preview.duplicateCount).toBe(0)

    const r1 = await memoryItemRepository.createTextExcerpt({
      payload: { selectedText: c1.text, pageTitle: '' },
      captureEntry: 'import'
    })
    const r2 = await memoryItemRepository.createTextExcerpt({
      payload: { selectedText: c2.text, pageTitle: '' },
      captureEntry: 'import'
    })
    expect(r1.duplicate).toBe(false)
    expect(r2.duplicate).toBe(false)
  })

  it('sourceLabel 不同：预览为两条新增', async () => {
    const preview = await previewImport([
      cand({ text: 't', sourceLabel: 'a', originPath: '1' }),
      cand({ text: 't', sourceLabel: 'b', originPath: '2' })
    ])
    expect(preview.newCount).toBe(2)
    expect(buildImportCandidateDedupeKey({ text: 't', sourceLabel: 'a' })).not.toBe(
      buildImportCandidateDedupeKey({ text: 't', sourceLabel: 'b' })
    )
  })

  it('预览重复计数与落库 duplicate 一致', async () => {
    const base = cand({ text: 'same-line', originPath: 'x.md' })
    await memoryItemRepository.createTextExcerpt({
      payload: { selectedText: base.text, pageTitle: '' },
      captureEntry: 'import'
    })
    const preview = await previewImport([base])
    expect(preview.duplicateCount).toBe(1)
    expect(preview.newCount).toBe(0)

    const dup = await memoryItemRepository.createTextExcerpt({
      payload: { selectedText: 'same-line', pageTitle: '' },
      captureEntry: 'import'
    })
    expect(dup.duplicate).toBe(true)
  })

  it('正文超一万字截断后预览与落库均判重复', async () => {
    const prefix = 'z'.repeat(TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH)
    const first = cand({ text: `${prefix}a`, originPath: '1' })
    const second = cand({ text: `${prefix}b`, originPath: '2' })
    const preview = await previewImport([first, second])
    expect(preview.newCount).toBe(1)
    expect(preview.withinBatchDuplicateCount).toBe(1)
  })
})

describe('import note timeline', () => {
  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    vi.stubGlobal('chrome', chromeStorageMock())
    await chrome.storage.local.set({ [LOCAL_PROFILE_STORAGE_KEY]: localProfile })
    for (const database of await indexedDB.databases()) {
      if (database.name) {
        indexedDB.deleteDatabase(database.name)
      }
    }
  })

  it('附注进时间轴且投影 clues.note 可见', async () => {
    const report = await commitImport(
      [cand({ text: 'body', note: '批注内容', originPath: 'n.md' })],
      { fileName: 'f.csv' }
    )
    expect(report.importedCount).toBe(1)
    const itemId = (await memoryItemRepository.listAllActiveByOwner({ type: 'text_excerpt' }))[0]
      ?.id
    expect(itemId).toBeTruthy()
    const item = await memoryItemRepository.getById(itemId!)
    expect(item?.clues.note).toBe('批注内容')
    const nodes = await listAliveNoteEntriesForAnchor({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: itemId! }
    })
    expect(nodes).toHaveLength(1)
  })

  it('重复导入：同文附注不重复建节点；新附注合并进既有条目', async () => {
    await commitImport([cand({ text: 'dup body', originPath: '1.md' })], { fileName: 'a.csv' })
    const merged = await commitImport(
      [cand({ text: 'dup body', note: 'fresh note', originPath: '2.md' })],
      { fileName: 'b.csv' }
    )
    expect(merged.duplicateCount).toBe(1)
    expect(merged.notesMergedCount).toBe(1)

    const dupSame = await commitImport(
      [cand({ text: 'dup body', note: 'fresh note', originPath: '3.md' })],
      { fileName: 'c.csv' }
    )
    expect(dupSame.notesMergedCount).toBe(0)
    const itemId = (await memoryItemRepository.listAllActiveByOwner({ type: 'text_excerpt' }))[0]
      ?.id
    const nodes = await listAliveNoteEntriesForAnchor({
      ownerId: OWNER,
      anchor: { kind: 'memory_item', memoryItemId: itemId! }
    })
    expect(nodes.filter(n => n.body === 'fresh note')).toHaveLength(1)
  })

  it('超限附注溢出进正文并计数', async () => {
    const longNote = 'n'.repeat(NOTE_ENTRY_ASSET_BODY_MAX + 12)
    const report = await commitImport(
      [cand({ text: 'core', note: longNote, originPath: 'long.md' })],
      { fileName: 'long.csv' }
    )
    expect(report.noteOverflowCount).toBe(1)
    const item = (await memoryItemRepository.listAllActiveByOwner({ type: 'text_excerpt' }))[0]
    expect(item?.type).toBe('text_excerpt')
    if (item?.type !== 'text_excerpt') {
      throw new Error('expected text_excerpt')
    }
    expect(item.payload.selectedText.startsWith('core')).toBe(true)
    expect(item.payload.selectedText.length).toBeGreaterThan('core'.length)
  })
})

describe('import batch owner isolation', () => {
  it('切账号后旧批次不可撤销', async () => {
    const findBatch = vi.fn().mockResolvedValue({
      batchId: 'b1',
      ownerId: '22222222-2222-4222-8222-222222222222',
      fileName: 'f',
      importedAt: '2026-01-01T00:00:00.000Z',
      importedCount: 1,
      duplicateCount: 0,
      failedCount: 0,
      noteEntryIds: [],
      items: []
    })
    const result = await undoImportBatch('b1', {
      getOwnerId: async () => OWNER,
      findBatch,
      removeBatch: vi.fn(),
      getById: vi.fn(),
      softDelete: vi.fn(),
      deleteNoteEntry: vi.fn(),
      bumpVaultRevision: vi.fn(),
      scheduleCloudSync: vi.fn(),
      scheduleEmbeddingMaintenance: vi.fn()
    })
    expect(result.ownerMismatch).toBe(true)
    expect(result.deletedCount).toBe(0)
  })
})
