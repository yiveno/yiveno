/**
 * 页面侧 Backup 组装：剥离 embedding；不经 sendMessage。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getCurrentOwnerIdMock,
  getAccountBindingMock,
  listAllByOwnerIdMock,
  countByOwnerMock,
  listByOwnerUpdatedMock,
  getMetaMock,
  listPreferencesMock,
  listBookmarkNotesMock,
  listPortraitFactsMock,
  listPortraitTombstonesMock,
  exportLoginMigrationBackupMock,
  ensureBookmarkNoteAnnotationBackfillMock,
  ensureNoteEntriesBackfillMock,
  listNoteEntriesMock
} = vi.hoisted(() => ({
  getCurrentOwnerIdMock: vi.fn(),
  getAccountBindingMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  countByOwnerMock: vi.fn(),
  listByOwnerUpdatedMock: vi.fn(),
  getMetaMock: vi.fn(),
  listPreferencesMock: vi.fn(),
  listBookmarkNotesMock: vi.fn(),
  listPortraitFactsMock: vi.fn(),
  listPortraitTombstonesMock: vi.fn(),
  exportLoginMigrationBackupMock: vi.fn(),
  ensureBookmarkNoteAnnotationBackfillMock: vi.fn(async (_ownerIds: readonly string[]) => ({
    written: 0,
    skipped: 0
  })),
  ensureNoteEntriesBackfillMock: vi.fn(async (_ownerIds: readonly string[]) => ({
    written: 0,
    skipped: 0
  })),
  listNoteEntriesMock: vi.fn(async () => [])
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getCurrentOwnerId: (...args: unknown[]) => getCurrentOwnerIdMock(...args),
  getAccountBinding: (...args: unknown[]) => getAccountBindingMock(...args)
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    listAllByOwnerId: (...args: unknown[]) => listAllByOwnerIdMock(...args)
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-repository', () => ({
  memoryNotesRepository: {
    countByOwner: (...args: unknown[]) => countByOwnerMock(...args),
    listByOwnerUpdated: (...args: unknown[]) => listByOwnerUpdatedMock(...args)
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-meta-repository', () => ({
  memoryNotesMetaRepository: {
    getMeta: (...args: unknown[]) => getMetaMock(...args)
  }
}))

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    listByOwner: (...args: unknown[]) => listPreferencesMock(...args)
  }
}))

vi.mock('@/infrastructure/indexeddb/bookmark-note-annotation-repository', () => ({
  bookmarkNoteAnnotationRepository: {
    listByOwner: (...args: unknown[]) => listBookmarkNotesMock(...args)
  }
}))

vi.mock('@/application/memory/ensure-bookmark-note-annotation-backfill', () => ({
  ensureBookmarkNoteAnnotationBackfill: (
    ownerIds: readonly string[]
  ): Promise<{ written: number; skipped: number }> =>
    ensureBookmarkNoteAnnotationBackfillMock(ownerIds)
}))

vi.mock('@/application/memory/note-timeline-service', () => ({
  ensureNoteEntriesBackfill: (
    ownerIds: readonly string[]
  ): Promise<{ written: number; skipped: number }> => ensureNoteEntriesBackfillMock(ownerIds)
}))

vi.mock('@/infrastructure/indexeddb/note-entry-repository', () => ({
  noteEntryRepository: {
    listByOwner: (...args: unknown[]) => listNoteEntriesMock(...(args as []))
  }
}))

vi.mock('@/infrastructure/indexeddb/portrait-facts-repository', () => ({
  portraitFactsRepository: {
    listByOwner: (...args: unknown[]) => listPortraitFactsMock(...args)
  }
}))

vi.mock('@/infrastructure/indexeddb/portrait-tombstones-repository', () => ({
  portraitTombstonesRepository: {
    listByOwner: (...args: unknown[]) => listPortraitTombstonesMock(...args)
  }
}))

vi.mock('@/application/identity/login-migration', () => ({
  exportLoginMigrationBackup: (...args: unknown[]) => exportLoginMigrationBackupMock(...args)
}))

import {
  assembleCurrentOwnerLocalMemoryBackup,
  assembleLoginMigrationLocalMemoryBackup,
  stripEmbeddingsFromBackupItems
} from '@/application/capture/assemble-local-memory-export'
import type { MemoryItem } from '@/core/memory/memory-item'

function excerptWithEmbedding(id: string): MemoryItem {
  return {
    id,
    ownerId: 'owner-1',
    sourceLocalProfileId: 'profile-1',
    type: 'text_excerpt',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    savedAt: '2026-12-01T00:00:00.000Z',
    activeUpdatedAt: '2026-12-01T00:00:00.000Z',
    activeSavedAt: '2026-12-01T00:00:00.000Z',
    payload: {
      selectedText: 'hello',
      pageTitle: 'Page',
      sourceUrl: 'https://example.com/a',
      domain: 'example.com'
    },
    clues: {
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0,
      embedding: Array.from({ length: 8 }, (_, i) => i * 0.1),
      embeddingModel: '@cf/baai/bge-m3',
      embeddingDim: 8,
      embeddingTextVersion: 1
    }
  }
}

describe('assemble-local-memory-export', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getCurrentOwnerIdMock.mockResolvedValue('owner-1')
    countByOwnerMock.mockResolvedValue(0)
    getMetaMock.mockResolvedValue(null)
    listPreferencesMock.mockResolvedValue([])
    listBookmarkNotesMock.mockResolvedValue([])
    listNoteEntriesMock.mockResolvedValue([])
    listPortraitFactsMock.mockResolvedValue([])
    listPortraitTombstonesMock.mockResolvedValue([])
  })

  it('stripEmbeddingsFromBackupItems 去掉 embedding 与本地派生索引键', () => {
    const [stripped] = stripEmbeddingsFromBackupItems([excerptWithEmbedding('a')])
    expect(stripped?.clues.embedding).toBeUndefined()
    expect(stripped?.clues.embeddingModel).toBeUndefined()
    expect(stripped?.clues.embeddingDim).toBeUndefined()
    expect(stripped?.clues.embeddingTextVersion).toBeUndefined()
    expect(stripped).not.toHaveProperty('savedAt')
    expect(stripped).not.toHaveProperty('activeUpdatedAt')
    expect(stripped).not.toHaveProperty('activeSavedAt')
  })

  it('assembleCurrentOwnerLocalMemoryBackup 载荷不含 embedding 与本地派生索引键', async () => {
    listAllByOwnerIdMock.mockResolvedValue([excerptWithEmbedding('item-1')])
    const payload = await assembleCurrentOwnerLocalMemoryBackup()
    expect(listAllByOwnerIdMock).toHaveBeenCalledWith('owner-1', { includeDeleted: true })
    expect(ensureBookmarkNoteAnnotationBackfillMock).toHaveBeenCalledWith(['owner-1'])
    expect(ensureNoteEntriesBackfillMock).toHaveBeenCalledWith(['owner-1'])
    expect(payload.noteEntries).toEqual([])
    expect(payload.items).toHaveLength(1)
    expect(payload.items[0]?.clues.embedding).toBeUndefined()
    expect(payload.items[0]?.clues.embeddingModel).toBeUndefined()
    expect(payload.items[0]?.clues.embeddingDim).toBeUndefined()
    expect(payload.items[0]).not.toHaveProperty('savedAt')
    expect(payload.items[0]).not.toHaveProperty('activeUpdatedAt')
    expect(payload.items[0]).not.toHaveProperty('activeSavedAt')
  })

  it('assembleLoginMigrationLocalMemoryBackup 剥向量；未登录抛 SYNC_NOT_AUTHENTICATED', async () => {
    getAccountBindingMock.mockResolvedValue(null)
    await expect(assembleLoginMigrationLocalMemoryBackup()).rejects.toThrow(
      'SYNC_NOT_AUTHENTICATED'
    )

    getAccountBindingMock.mockResolvedValue({
      accountId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      boundAt: '2026-12-01T00:00:00.000Z'
    })
    exportLoginMigrationBackupMock.mockResolvedValue({
      ownerId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      items: [excerptWithEmbedding('mig-1')],
      memoryNotes: [],
      memoryNotesMeta: null,
      sourceOwnerIds: ['aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'],
      preferences: [],
      bookmarkNoteAnnotations: [],
      noteEntries: [],
      portraitFacts: [],
      portraitTombstones: []
    })
    const payload = await assembleLoginMigrationLocalMemoryBackup()
    expect(payload.items[0]?.clues.embedding).toBeUndefined()
  })
})
