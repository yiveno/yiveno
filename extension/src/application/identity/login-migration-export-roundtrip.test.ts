/**
 * 登录迁移 Export → 统一信封 → parse → import 往返（单桶 + 多桶）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  listOwnerBucketSummariesMock,
  listAllByOwnerIdMock,
  countByOwnerMock,
  listByOwnerUpdatedMock,
  getMetaMock,
  getCurrentOwnerIdMock,
  putManyMock,
  getByIdMock,
  putNoteRecordMock,
  putMetaMock,
  invalidateBookmarkSyncAlignmentCacheMock,
  bumpMemoryVaultRevisionMock,
  listPreferencesByOwnerMock,
  listBookmarkNotesByOwnerMock,
  listPortraitFactsByOwnerMock,
  listPortraitTombstonesByOwnerMock,
  listPrefDistinctOwnerIdsMock,
  listBookmarkNoteDistinctOwnerIdsMock,
  listFactDistinctOwnerIdsMock,
  listMediaDistinctOwnerIdsMock,
  emptyDistinctOwnersMock,
  putPreferencesManyMock,
  putPortraitFactsManyMock,
  putPortraitTombstonesManyMock,
  getPreferenceByIdMock,
  getPortraitFactByIdMock,
  getPortraitTombstoneByIdMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  listOwnerBucketSummariesMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  countByOwnerMock: vi.fn(),
  listByOwnerUpdatedMock: vi.fn(),
  getMetaMock: vi.fn(),
  getCurrentOwnerIdMock: vi.fn(),
  putManyMock: vi.fn(),
  getByIdMock: vi.fn(),
  putNoteRecordMock: vi.fn(),
  putMetaMock: vi.fn(),
  invalidateBookmarkSyncAlignmentCacheMock: vi.fn(),
  bumpMemoryVaultRevisionMock: vi.fn(),
  listPreferencesByOwnerMock: vi.fn(),
  listBookmarkNotesByOwnerMock: vi.fn(),
  listPortraitFactsByOwnerMock: vi.fn(),
  listPortraitTombstonesByOwnerMock: vi.fn(),
  listPrefDistinctOwnerIdsMock: vi.fn(),
  listBookmarkNoteDistinctOwnerIdsMock: vi.fn(),
  listFactDistinctOwnerIdsMock: vi.fn(),
  listMediaDistinctOwnerIdsMock: vi.fn(),
  emptyDistinctOwnersMock: vi.fn(async () => []),
  putPreferencesManyMock: vi.fn(),
  putPortraitFactsManyMock: vi.fn(),
  putPortraitTombstonesManyMock: vi.fn(),
  getPreferenceByIdMock: vi.fn(),
  getPortraitFactByIdMock: vi.fn(),
  getPortraitTombstoneByIdMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock,
  getOrCreateLocalProfile: getOrCreateLocalProfileMock,
  getCurrentOwnerId: getCurrentOwnerIdMock
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    listOwnerBucketSummaries: listOwnerBucketSummariesMock,
    listAllByOwnerId: listAllByOwnerIdMock,
    putMany: putManyMock,
    listDistinctExcerptDedupeMetaOwnerIds: emptyDistinctOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-repository', () => ({
  memoryNotesRepository: {
    countByOwner: countByOwnerMock,
    listByOwnerUpdated: listByOwnerUpdatedMock,
    getById: getByIdMock,
    putNoteRecord: putNoteRecordMock,
    listDistinctOwnerIds: emptyDistinctOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-meta-repository', () => ({
  memoryNotesMetaRepository: {
    getMeta: getMetaMock,
    putMeta: putMetaMock,
    listDistinctOwnerIds: emptyDistinctOwnersMock
  }
}))

vi.mock('@/infrastructure/identity/residual-provenance-service', () => ({
  getResidualProvenanceMap: vi.fn(async () => ({})),
  clearResidualProvenanceForOwners: vi.fn(),
  clearSignOutRemapMarker: vi.fn(),
  getSignOutRemapMarker: vi.fn(async () => null)
}))

vi.mock('@/application/memory/bookmark-sync-alignment-cache', () => ({
  invalidateBookmarkSyncAlignmentCache: invalidateBookmarkSyncAlignmentCacheMock
}))

vi.mock('@/infrastructure/storage/memory-vault-revision-storage', () => ({
  bumpMemoryVaultRevision: bumpMemoryVaultRevisionMock
}))

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    listByOwner: listPreferencesByOwnerMock,
    countByOwner: async (ownerId: string) => {
      const rows = await listPreferencesByOwnerMock(ownerId)
      return Array.isArray(rows) ? rows.length : 0
    },
    listDistinctOwnerIds: listPrefDistinctOwnerIdsMock,
    getById: getPreferenceByIdMock,
    put: vi.fn(async (row: unknown) => row),
    putMany: putPreferencesManyMock
  }
}))

vi.mock('@/infrastructure/indexeddb/bookmark-note-annotation-repository', () => ({
  backfillBookmarkNoteAnnotationsFromBookmarks: vi.fn(async () => ({ written: 0, skipped: 0 })),
  bookmarkNoteAnnotationRepository: {
    listByOwner: listBookmarkNotesByOwnerMock,
    listDistinctOwnerIds: listBookmarkNoteDistinctOwnerIdsMock,
    put: vi.fn(async (row: unknown) => row),
    getByUrlKey: vi.fn(async () => null)
  }
}))

vi.mock('@/application/memory/note-timeline-service', () => ({
  ensureNoteEntriesBackfill: vi.fn(async () => ({ written: 0, skipped: 0 }))
}))

vi.mock('@/infrastructure/indexeddb/note-entry-repository', () => ({
  noteEntryRepository: {
    listByOwner: vi.fn(async () => []),
    listDistinctOwnerIds: emptyDistinctOwnersMock,
    put: vi.fn(async (row: unknown) => row),
    getById: vi.fn(async () => null)
  }
}))

vi.mock('@/infrastructure/indexeddb/portrait-facts-repository', () => ({
  portraitFactsRepository: {
    listByOwner: listPortraitFactsByOwnerMock,
    listDistinctOwnerIds: listFactDistinctOwnerIdsMock,
    getById: getPortraitFactByIdMock,
    put: vi.fn(async (row: unknown) => row),
    putMany: putPortraitFactsManyMock
  }
}))

vi.mock('@/infrastructure/indexeddb/portrait-tombstones-repository', () => ({
  portraitTombstonesRepository: {
    listByOwner: listPortraitTombstonesByOwnerMock,
    getById: getPortraitTombstoneByIdMock,
    putMany: putPortraitTombstonesManyMock,
    deleteById: vi.fn(async () => true),
    listDistinctOwnerIds: emptyDistinctOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-media-repository', () => ({
  memoryMediaRepository: {
    listDistinctOwnerIds: listMediaDistinctOwnerIdsMock,
    // 残留探测：ownerHasMigratableResidualAssets → countByOwner（与 login-migration.test 对齐）
    countByOwner: vi.fn(async () => ({ refs: 0, blobs: 0, meta: 0 })),
    releaseMediaForMemoryItems: vi.fn(async () => undefined)
  }
}))

vi.mock('@/infrastructure/indexeddb/behavior-stats-repository', () => ({
  behaviorStatsRepository: { listDistinctOwnerIds: emptyDistinctOwnersMock }
}))
vi.mock('@/infrastructure/indexeddb/keyword-index-repository', () => ({
  keywordIndexRepository: {
    listDistinctOwnerIds: emptyDistinctOwnersMock,
    listDistinctOwnerIdsFromPostings: emptyDistinctOwnersMock
  }
}))
vi.mock('@/infrastructure/storage/portrait-suppression-storage', () => ({
  listPortraitSuppressionOwnerIds: emptyDistinctOwnersMock,
  listPortraitSuppressions: vi.fn(async () => [])
}))
vi.mock('@/infrastructure/indexeddb/page-preview-repository', () => ({
  pagePreviewRepository: { listDistinctOwnerIds: emptyDistinctOwnersMock }
}))
vi.mock('@/infrastructure/indexeddb/region-preview-repository', () => ({
  regionPreviewRepository: { listDistinctOwnerIds: emptyDistinctOwnersMock }
}))
vi.mock('@/infrastructure/indexeddb/memory-link-status-repository', () => ({
  memoryLinkStatusRepository: { listDistinctOwnerIds: emptyDistinctOwnersMock }
}))
vi.mock('@/infrastructure/indexeddb/dreaming-duplicate-group-repository', () => ({
  dreamingDuplicateGroupRepository: { listDistinctOwnerIds: emptyDistinctOwnersMock }
}))
vi.mock('@/infrastructure/indexeddb/memory-note-embedding-repository', () => ({
  memoryNoteEmbeddingRepository: { listDistinctOwnerIds: emptyDistinctOwnersMock }
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: vi.fn(async () => ({ enabled: false })),
  setSyncPrefs: vi.fn(async (p: object) => p)
}))

import { exportLoginMigrationBackup } from '@/application/identity/login-migration'
import { importLocalMemoryBackup } from '@/application/capture/import-local-memory-service'
import { buildLocalMemoryBackupEnvelope } from '@/core/memory/build-local-memory-envelope'
import { parseLocalMemoryBackup } from '@/core/memory/parse-local-memory-export'
import { buildMemoryNoteId } from '@/core/dreaming/memory-notes-types'

const accountId = '22222222-2222-4222-8222-222222222222'
const localProfileId = '11111111-1111-4111-8111-111111111111'
const orphanId = '33333333-3333-4333-8333-333333333333'
const itemLocal = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const itemOrphan = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function makeItem(ownerId: string, id: string) {
  return {
    id,
    ownerId,
    sourceLocalProfileId: localProfileId,
    type: 'text_excerpt' as const,
    clues: {
      title: 'Doc',
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0,
      textExcerpt: 'hello world excerpt',
      sourceUrl: 'https://example.com/a',
      domain: 'example.com'
    },
    payload: {
      selectedText: 'hello world excerpt',
      sourceUrl: 'https://example.com/a',
      pageTitle: 'Doc',
      domain: 'example.com'
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    deletedAt: null
  }
}

function makeNote(ownerId: string, sourceMemoryItemId: string) {
  return {
    id: buildMemoryNoteId(ownerId, sourceMemoryItemId, 0),
    ownerId,
    sourceMemoryItemId,
    sourceType: 'text_excerpt' as const,
    text: 'People organize information so they can find it later.',
    sourceQuote: 'organize information',
    topicAnchor: [],
    dreamRunId: 'dream_1',
    version: 1,
    schemaVersion: 1,
    sourceUpdatedAt: '2026-01-02T00:00:00.000Z',
    createdAt: '2026-01-03T00:00:00.000Z',
    updatedAt: '2026-01-03T00:00:00.000Z'
  }
}

function makeMeta(ownerId: string, noteId: string, hits: number, prompt: number) {
  return {
    ownerId,
    schemaVersion: 1,
    builtAt: '2026-01-04T00:00:00.000Z',
    itemCount: 1,
    dirty: false,
    lastDreamRunId: 'dream_1',
    lastCursor: 'cursor-old',
    lastRunAt: '2026-01-04T00:00:00.000Z',
    noteHitCounts: { [noteId]: hits },
    compilePromptTokensTotal: prompt,
    compileCompletionTokensTotal: 1,
    compileTotalTokensTotal: prompt + 1,
    compileUsageCallCount: 1,
    emptyCompileSourceUpdatedAt: {}
  }
}

describe('login-migration Export 往返', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId,
      createdAt: '2026-08-01T00:00:00.000Z'
    })
    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    getCurrentOwnerIdMock.mockResolvedValue(accountId)
    listOwnerBucketSummariesMock.mockResolvedValue([])
    putManyMock.mockResolvedValue(undefined)
    getByIdMock.mockResolvedValue(null)
    putNoteRecordMock.mockImplementation(async (record: unknown) => record)
    putMetaMock.mockResolvedValue(undefined)
    bumpMemoryVaultRevisionMock.mockResolvedValue(1)
    listPreferencesByOwnerMock.mockResolvedValue([])
    listBookmarkNotesByOwnerMock.mockResolvedValue([])
    listPortraitFactsByOwnerMock.mockResolvedValue([])
    listPortraitTombstonesByOwnerMock.mockResolvedValue([])
    listPrefDistinctOwnerIdsMock.mockResolvedValue([])
    listBookmarkNoteDistinctOwnerIdsMock.mockResolvedValue([])
    listFactDistinctOwnerIdsMock.mockResolvedValue([])
    listMediaDistinctOwnerIdsMock.mockResolvedValue([])
    putPreferencesManyMock.mockResolvedValue(0)
    putPortraitTombstonesManyMock.mockResolvedValue(0)
    getPortraitTombstoneByIdMock.mockResolvedValue(null)
    putPortraitFactsManyMock.mockResolvedValue(0)
    getPreferenceByIdMock.mockResolvedValue(null)
    getPortraitFactByIdMock.mockResolvedValue(null)
  })

  it('单桶：信封可 parse，import 恢复条目/命题/meta', async () => {
    const item = makeItem(localProfileId, itemLocal)
    const note = makeNote(localProfileId, itemLocal)
    const meta = makeMeta(localProfileId, note.id, 3, 10)

    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) return [item]
      return []
    })
    countByOwnerMock.mockImplementation(async (ownerId: string) =>
      ownerId === localProfileId ? 1 : 0
    )
    listByOwnerUpdatedMock.mockImplementation(async (input: { ownerId: string }) =>
      input.ownerId === localProfileId ? [note] : []
    )
    getMetaMock.mockImplementation(async (ownerId: string) =>
      ownerId === localProfileId ? meta : null
    )

    listPreferencesByOwnerMock.mockResolvedValue([
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
        ownerId: localProfileId,
        kind: 'statement',
        text: 'Topics\n- rag',
        source: 'imported',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z'
      }
    ])
    listPortraitFactsByOwnerMock.mockResolvedValue([
      {
        id: `${localProfileId}\0contentTerm\0rag`,
        ownerId: localProfileId,
        slot: 'contentTerm',
        value: 'rag',
        credibility: 0.7,
        state: 'corroborated',
        sources: [
          {
            type: 'imported',
            ref: 'preference:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
            score: 0.7,
            observedAt: '2026-12-01T00:00:00.000Z'
          }
        ],
        inPortrait: true,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z'
      }
    ])

    const payload = await exportLoginMigrationBackup(accountId)
    expect(payload.preferences).toHaveLength(1)
    expect(payload.portraitFacts).toHaveLength(1)
    expect(payload.portraitTombstones).toEqual([])
    const envelope = buildLocalMemoryBackupEnvelope({
      ...payload,
      exportedAt: '2026-12-05T00:00:00.000Z'
    })
    expect(envelope.formatVersion).toBe(2)
    expect(envelope.ownerId).toBe(localProfileId)
    expect(envelope.sourceOwnerIds).toBeUndefined()
    expect(envelope.preferences).toHaveLength(1)
    expect(envelope.portraitFacts).toHaveLength(1)
    expect(envelope.portraitTombstones).toEqual([])

    const content = JSON.stringify(envelope)
    const parsed = parseLocalMemoryBackup(content)
    expect(parsed.formatVersion).toBe(2)
    expect(parsed.ownerId).toBe(localProfileId)
    expect(parsed.items).toHaveLength(1)
    expect(parsed.memoryNotes).toHaveLength(1)
    expect(parsed.memoryNotesMeta).toMatchObject({ ownerId: localProfileId })
    expect(parsed.preferences).toHaveLength(1)
    expect(parsed.portraitFacts).toHaveLength(1)

    // import 恢复 meta 时会再 countByOwner(当前 owner)
    countByOwnerMock.mockResolvedValue(1)

    const result = await importLocalMemoryBackup({ content })
    expect(result.restoredItems).toBe(1)
    expect(result.restoredNotes).toBe(1)
    expect(putManyMock).toHaveBeenCalled()
    expect(putNoteRecordMock).toHaveBeenCalled()
    expect(putMetaMock).toHaveBeenCalled()
    expect(putPreferencesManyMock).toHaveBeenCalled()
    expect(putPortraitFactsManyMock).toHaveBeenCalled()
    const restoredPrefs = putPreferencesManyMock.mock.calls[0]![0] as {
      ownerId: string
      text: string
    }[]
    expect(restoredPrefs[0]?.ownerId).toBe(accountId)
    expect(restoredPrefs[0]?.text).toContain('rag')
    const restoredFacts = putPortraitFactsManyMock.mock.calls[0]![0] as {
      ownerId: string
      value: string
    }[]
    expect(restoredFacts[0]?.ownerId).toBe(accountId)
    expect(restoredFacts[0]?.value).toBe('rag')
    const putMeta = putMetaMock.mock.calls[0]![0] as {
      ownerId: string
      noteHitCounts: Record<string, number>
      lastCursor: string
      compilePromptTokensTotal: number
    }
    expect(putMeta.ownerId).toBe(accountId)
    expect(putMeta.lastCursor).toBe('')
    expect(putMeta.compilePromptTokensTotal).toBe(10)
    // 跨 owner 重归属后命中键映射到当前 account
    expect(Object.values(putMeta.noteHitCounts)).toContain(3)
  })

  it('多桶：信封含 sourceOwnerIds，import 恢复合并后的条目/命题/meta', async () => {
    const itemA = makeItem(localProfileId, itemLocal)
    const itemB = makeItem(orphanId, itemOrphan)
    const noteA = makeNote(localProfileId, itemLocal)
    const noteB = makeNote(orphanId, itemOrphan)
    const metaA = makeMeta(localProfileId, noteA.id, 2, 10)
    const metaB = makeMeta(orphanId, noteB.id, 5, 20)

    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: orphanId, activeCount: 1, totalCount: 1 }
    ])
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) return [itemA]
      if (ownerId === orphanId) return [itemB]
      return []
    })
    countByOwnerMock.mockImplementation(async (ownerId: string) =>
      ownerId === localProfileId || ownerId === orphanId ? 1 : 0
    )
    listByOwnerUpdatedMock.mockImplementation(async (input: { ownerId: string }) => {
      if (input.ownerId === localProfileId) return [noteA]
      if (input.ownerId === orphanId) return [noteB]
      return []
    })
    getMetaMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) return metaA
      if (ownerId === orphanId) return metaB
      return null
    })
    listPrefDistinctOwnerIdsMock.mockResolvedValue([localProfileId, orphanId])
    listFactDistinctOwnerIdsMock.mockResolvedValue([localProfileId, orphanId])
    listPreferencesByOwnerMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) {
        return [
          {
            id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
            ownerId: localProfileId,
            kind: 'statement',
            text: 'local pref',
            source: 'manual',
            createdAt: '2026-12-01T00:00:00.000Z',
            updatedAt: '2026-12-01T00:00:00.000Z'
          }
        ]
      }
      if (ownerId === orphanId) {
        return [
          {
            id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
            ownerId: orphanId,
            kind: 'statement',
            text: 'orphan pref',
            source: 'imported',
            createdAt: '2026-12-01T00:00:00.000Z',
            updatedAt: '2026-12-01T00:00:00.000Z'
          }
        ]
      }
      return []
    })
    listPortraitFactsByOwnerMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) {
        return [
          {
            id: `${localProfileId}\0contentTerm\0local`,
            ownerId: localProfileId,
            slot: 'contentTerm',
            value: 'local',
            credibility: 0.7,
            state: 'corroborated',
            sources: [
              {
                type: 'manual',
                ref: 'preference:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
                score: 0.7,
                observedAt: '2026-12-01T00:00:00.000Z'
              }
            ],
            inPortrait: true,
            createdAt: '2026-12-01T00:00:00.000Z',
            updatedAt: '2026-12-01T00:00:00.000Z'
          }
        ]
      }
      if (ownerId === orphanId) {
        return [
          {
            id: `${orphanId}\0contentTerm\0orphan`,
            ownerId: orphanId,
            slot: 'contentTerm',
            value: 'orphan',
            credibility: 0.7,
            state: 'corroborated',
            sources: [
              {
                type: 'imported',
                ref: 'preference:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
                score: 0.7,
                observedAt: '2026-12-01T00:00:00.000Z'
              }
            ],
            inPortrait: true,
            createdAt: '2026-12-01T00:00:00.000Z',
            updatedAt: '2026-12-01T00:00:00.000Z'
          }
        ]
      }
      return []
    })

    const payload = await exportLoginMigrationBackup(accountId)
    expect(payload.sourceOwnerIds).toEqual([localProfileId, orphanId])
    expect(payload.preferences).toHaveLength(2)
    expect(payload.portraitFacts).toHaveLength(2)
    expect(payload.portraitTombstones).toEqual([])
    expect(payload.memoryNotesMeta).toMatchObject({
      ownerId: localProfileId,
      noteHitCounts: { [noteA.id]: 2, [noteB.id]: 5 },
      compilePromptTokensTotal: 30,
      lastCursor: ''
    })

    const envelope = buildLocalMemoryBackupEnvelope({
      ...payload,
      exportedAt: '2026-12-05T00:00:00.000Z'
    })
    expect(envelope.formatVersion).toBe(2)
    expect(envelope.ownerId).toBe(localProfileId)
    expect(envelope.sourceOwnerIds).toEqual([localProfileId, orphanId])
    expect(envelope.preferences).toHaveLength(2)
    expect(envelope.portraitFacts).toHaveLength(2)
    expect(envelope.portraitTombstones).toEqual([])

    const content = JSON.stringify(envelope)
    const parsed = parseLocalMemoryBackup(content)
    expect(parsed.formatVersion).toBe(2)
    expect(parsed.items).toHaveLength(2)
    expect(parsed.memoryNotes).toHaveLength(2)
    expect(parsed.preferences).toHaveLength(2)
    expect(parsed.portraitFacts).toHaveLength(2)
    expect(parsed.portraitTombstones).toEqual([])

    countByOwnerMock.mockResolvedValue(2)
    const result = await importLocalMemoryBackup({ content })
    expect(result.restoredItems).toBe(2)
    expect(result.restoredNotes).toBe(2)
    expect(putMetaMock).toHaveBeenCalled()
    expect(putPreferencesManyMock).toHaveBeenCalled()
    expect(putPortraitFactsManyMock).toHaveBeenCalled()
    const restoredPrefs = putPreferencesManyMock.mock.calls.at(-1)![0] as { text: string }[]
    expect(restoredPrefs.map(p => p.text).sort()).toEqual(['local pref', 'orphan pref'])
    const restoredFacts = putPortraitFactsManyMock.mock.calls.at(-1)![0] as { value: string }[]
    expect(restoredFacts.map(f => f.value).sort()).toEqual(['local', 'orphan'])
    const putMeta = putMetaMock.mock.calls[0]![0] as {
      compilePromptTokensTotal: number
      compileUsageCallCount: number
      emptyCompileSourceUpdatedAt?: Record<string, string>
      lastDreamRunId: string | null
    }
    expect(putMeta.compilePromptTokensTotal).toBe(30)
    expect(putMeta.compileUsageCallCount).toBe(2)
    expect(putMeta.lastDreamRunId).toBeNull()
  })
})
