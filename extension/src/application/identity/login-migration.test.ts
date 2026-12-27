import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  listOwnerBucketSummariesMock,
  listAllByOwnerIdMock,
  remapOwnerBucketMock,
  replaceOwnerItemsMock,
  purgeOwnerLocalDataMock,
  bumpMemoryVaultRevisionMock,
  getResidualProvenanceMapMock,
  clearResidualProvenanceForOwnersMock,
  clearAllResidualProvenanceMock,
  clearSignOutRemapMarkerMock,
  getSignOutRemapMarkerMock,
  resetChromeBookmarkImportAfterLocalClearMock,
  invalidateBookmarkSyncAlignmentCacheMock,
  countByOwnerMock,
  listByOwnerUpdatedMock,
  getMetaMock,
  listPreferencesByOwnerMock,
  listBookmarkNotesByOwnerMock,
  listPortraitFactsByOwnerMock,
  listPortraitTombstonesByOwnerMock,
  listPrefDistinctOwnerIdsMock,
  listBookmarkNoteDistinctOwnerIdsMock,
  listFactDistinctOwnerIdsMock,
  listMediaDistinctOwnerIdsMock,
  emptyDistinctOwnersMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  listOwnerBucketSummariesMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  remapOwnerBucketMock: vi.fn(),
  replaceOwnerItemsMock: vi.fn(),
  purgeOwnerLocalDataMock: vi.fn(),
  bumpMemoryVaultRevisionMock: vi.fn(),
  getResidualProvenanceMapMock: vi.fn(),
  clearResidualProvenanceForOwnersMock: vi.fn(),
  clearAllResidualProvenanceMock: vi.fn(),
  clearSignOutRemapMarkerMock: vi.fn(),
  getSignOutRemapMarkerMock: vi.fn(),
  resetChromeBookmarkImportAfterLocalClearMock: vi.fn(),
  invalidateBookmarkSyncAlignmentCacheMock: vi.fn(),
  countByOwnerMock: vi.fn(),
  listByOwnerUpdatedMock: vi.fn(),
  getMetaMock: vi.fn(),
  listPreferencesByOwnerMock: vi.fn(),
  listBookmarkNotesByOwnerMock: vi.fn(),
  listPortraitFactsByOwnerMock: vi.fn(),
  listPortraitTombstonesByOwnerMock: vi.fn(),
  listPrefDistinctOwnerIdsMock: vi.fn(),
  listBookmarkNoteDistinctOwnerIdsMock: vi.fn(),
  listFactDistinctOwnerIdsMock: vi.fn(),
  listMediaDistinctOwnerIdsMock: vi.fn(),
  emptyDistinctOwnersMock: vi.fn(async () => [])
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock,
  getOrCreateLocalProfile: getOrCreateLocalProfileMock
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    listOwnerBucketSummaries: listOwnerBucketSummariesMock,
    listAllByOwnerId: listAllByOwnerIdMock,
    replaceOwnerItems: replaceOwnerItemsMock,
    listDistinctExcerptDedupeMetaOwnerIds: emptyDistinctOwnersMock
  }
}))

vi.mock('@/application/identity/owner-bucket-migration-service', () => ({
  remapOwnerBucket: remapOwnerBucketMock
}))

vi.mock('@/infrastructure/identity/residual-provenance-service', () => ({
  getResidualProvenanceMap: getResidualProvenanceMapMock,
  clearResidualProvenanceForOwners: clearResidualProvenanceForOwnersMock,
  clearAllResidualProvenance: clearAllResidualProvenanceMock,
  clearSignOutRemapMarker: clearSignOutRemapMarkerMock,
  getSignOutRemapMarker: getSignOutRemapMarkerMock
}))

vi.mock('@/application/capture/import-chrome-bookmarks-service', () => ({
  resetChromeBookmarkImportAfterLocalClear: resetChromeBookmarkImportAfterLocalClearMock
}))

vi.mock('@/application/memory/bookmark-sync-alignment-cache', () => ({
  invalidateBookmarkSyncAlignmentCache: invalidateBookmarkSyncAlignmentCacheMock
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  patchSyncPrefs: vi.fn(async () => undefined),
  getSyncPrefs: vi.fn(async () => ({ chromeBookmarkSyncEnabled: false }))
}))

const ensureBookmarkNoteAnnotationBackfillMock = vi.hoisted(() =>
  vi.fn(async (_ownerIds: readonly string[]) => ({ written: 0, skipped: 0 }))
)

vi.mock('@/application/memory/ensure-bookmark-note-annotation-backfill', () => ({
  ensureBookmarkNoteAnnotationBackfill: (
    ownerIds: readonly string[]
  ): Promise<{ written: number; skipped: number }> =>
    ensureBookmarkNoteAnnotationBackfillMock(ownerIds)
}))

const ensureNoteEntriesBackfillMock = vi.hoisted(() =>
  vi.fn(async (_ownerIds: readonly string[]) => ({ written: 0, skipped: 0 }))
)

vi.mock('@/application/memory/note-timeline-service', () => ({
  ensureNoteEntriesBackfill: (
    ownerIds: readonly string[]
  ): Promise<{ written: number; skipped: number }> => ensureNoteEntriesBackfillMock(ownerIds)
}))

vi.mock('@/infrastructure/indexeddb/note-entry-repository', () => ({
  noteEntryRepository: {
    listByOwner: vi.fn(async () => []),
    listDistinctOwnerIds: emptyDistinctOwnersMock
  }
}))

vi.mock('@/application/identity/purge-owner-local-data', () => ({
  purgeOwnerLocalData: purgeOwnerLocalDataMock
}))

vi.mock('@/infrastructure/storage/memory-vault-revision-storage', () => ({
  bumpMemoryVaultRevision: bumpMemoryVaultRevisionMock
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-repository', () => ({
  memoryNotesRepository: {
    countByOwner: countByOwnerMock,
    listByOwnerUpdated: listByOwnerUpdatedMock,
    listDistinctOwnerIds: emptyDistinctOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-meta-repository', () => ({
  memoryNotesMetaRepository: {
    getMeta: getMetaMock,
    listDistinctOwnerIds: emptyDistinctOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    listByOwner: listPreferencesByOwnerMock,
    countByOwner: async (ownerId: string) => {
      const rows = await listPreferencesByOwnerMock(ownerId)
      return Array.isArray(rows) ? rows.length : 0
    },
    listDistinctOwnerIds: listPrefDistinctOwnerIdsMock
  }
}))

vi.mock('@/infrastructure/indexeddb/bookmark-note-annotation-repository', () => ({
  bookmarkNoteAnnotationRepository: {
    listByOwner: listBookmarkNotesByOwnerMock,
    listDistinctOwnerIds: listBookmarkNoteDistinctOwnerIdsMock
  }
}))

vi.mock('@/infrastructure/indexeddb/portrait-facts-repository', () => ({
  portraitFactsRepository: {
    listByOwner: listPortraitFactsByOwnerMock,
    listDistinctOwnerIds: listFactDistinctOwnerIdsMock
  }
}))

vi.mock('@/infrastructure/indexeddb/portrait-tombstones-repository', () => ({
  portraitTombstonesRepository: {
    listByOwner: listPortraitTombstonesByOwnerMock,
    listDistinctOwnerIds: emptyDistinctOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-media-repository', () => ({
  memoryMediaRepository: {
    listDistinctOwnerIds: listMediaDistinctOwnerIdsMock,
    countByOwner: vi.fn(async () => ({ refs: 0, blobs: 0, meta: 0 }))
  }
}))

vi.mock('@/infrastructure/indexeddb/behavior-stats-repository', () => ({
  behaviorStatsRepository: {
    listDistinctOwnerIds: emptyDistinctOwnersMock,
    listByOwner: vi.fn(async () => [])
  }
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
  regionPreviewRepository: {
    listDistinctOwnerIds: emptyDistinctOwnersMock,
    countByOwner: vi.fn(async () => 0)
  }
}))
vi.mock('@/infrastructure/indexeddb/memory-link-status-repository', () => ({
  memoryLinkStatusRepository: { listDistinctOwnerIds: emptyDistinctOwnersMock }
}))
vi.mock('@/infrastructure/indexeddb/dreaming-duplicate-group-repository', () => ({
  dreamingDuplicateGroupRepository: { listDistinctOwnerIds: emptyDistinctOwnersMock }
}))
vi.mock('@/infrastructure/indexeddb/memory-note-embedding-repository', () => ({
  memoryNoteEmbeddingRepository: {
    listDistinctOwnerIds: emptyDistinctOwnersMock,
    listByOwner: vi.fn(async () => [])
  }
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

import {
  deleteLoginMigrationExcerpts,
  exportLoginMigrationBackup,
  importLoginMigration,
  mergeLoginMigrationNotesMeta,
  summarizeLoginMigration,
  summarizeLoginMigrationForCurrentBinding
} from '@/application/identity/login-migration'
import type { MemoryNotesMeta } from '@/core/dreaming/memory-notes-types'

const accountId = '22222222-2222-4222-8222-222222222222'
const localProfileId = '11111111-1111-4111-8111-111111111111'
const orphanId = '33333333-3333-4333-8333-333333333333'
const otherAccountId = '44444444-4444-4444-8444-444444444444'

describe('login-migration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    listPreferencesByOwnerMock.mockResolvedValue([])
    listBookmarkNotesByOwnerMock.mockResolvedValue([])
    listPortraitFactsByOwnerMock.mockResolvedValue([])
    listPortraitTombstonesByOwnerMock.mockResolvedValue([])
    listPrefDistinctOwnerIdsMock.mockResolvedValue([])
    listBookmarkNoteDistinctOwnerIdsMock.mockResolvedValue([])
    listFactDistinctOwnerIdsMock.mockResolvedValue([])
    listMediaDistinctOwnerIdsMock.mockResolvedValue([])
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId,
      createdAt: '2026-08-01T00:00:00.000Z'
    })
    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-08-01T00:00:00.000Z'
    })
    listOwnerBucketSummariesMock.mockResolvedValue([])
    getResidualProvenanceMapMock.mockResolvedValue({})
    getSignOutRemapMarkerMock.mockResolvedValue(null)
    clearResidualProvenanceForOwnersMock.mockResolvedValue(undefined)
    clearAllResidualProvenanceMock.mockResolvedValue(undefined)
    clearSignOutRemapMarkerMock.mockResolvedValue(undefined)
    remapOwnerBucketMock.mockResolvedValue({
      remappedItems: 0,
      remappedRegionPreviews: 0,
      remappedPortraitFacts: 0,
      remappedPagePreviews: 0,
      remappedBehaviorStats: 0,
      remappedMemoryNotes: 0,
      remappedMemoryNotesMeta: 0,
      remappedMemoryNoteEmbeddings: 0,
      clearedDreamingDuplicateGroups: 0,
      clearedMemoryLinkStatus: 0,
      remappedMediaRefs: 0,
      remappedMediaBlobs: 0
    })
    bumpMemoryVaultRevisionMock.mockResolvedValue(undefined)
    replaceOwnerItemsMock.mockResolvedValue(0)
    purgeOwnerLocalDataMock.mockImplementation(async (ownerId: string) => {
      const before = await listAllByOwnerIdMock(ownerId, { includeDeleted: true })
      return { clearedItemCount: Array.isArray(before) ? before.length : 0 }
    })
    countByOwnerMock.mockResolvedValue(0)
    listByOwnerUpdatedMock.mockResolvedValue([])
    getMetaMock.mockResolvedValue(null)
  })

  it('仅书签不 pending', async () => {
    listAllByOwnerIdMock.mockResolvedValue([
      { id: 'b1', type: 'bookmark', ownerId: localProfileId }
    ])
    await expect(summarizeLoginMigration(accountId)).resolves.toMatchObject({
      pending: false,
      excerptCount: 0,
      bookmarkCount: 0,
      sourceOwnerIds: []
    })
  })

  it('仅有 preferences/portraitFacts、无摘录书签 → 不 pending（零计数同口径）', async () => {
    listAllByOwnerIdMock.mockResolvedValue([])
    listOwnerBucketSummariesMock.mockResolvedValue([])
    listPrefDistinctOwnerIdsMock.mockResolvedValue([orphanId])
    listFactDistinctOwnerIdsMock.mockResolvedValue([orphanId])
    listPreferencesByOwnerMock.mockImplementation(async (ownerId: string) =>
      ownerId === orphanId
        ? [
            {
              id: 'pref-orphan',
              ownerId: orphanId,
              kind: 'statement',
              text: 'care about rag',
              source: 'manual',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z'
            }
          ]
        : []
    )
    listPortraitFactsByOwnerMock.mockImplementation(async (ownerId: string) =>
      ownerId === orphanId
        ? [
            {
              id: `${orphanId}\0contentTerm\0rag`,
              ownerId: orphanId,
              slot: 'contentTerm',
              value: 'rag',
              credibility: 0.7,
              state: 'corroborated',
              sources: [
                {
                  type: 'manual',
                  ref: 'preference:pref-orphan',
                  score: 0.7,
                  observedAt: '2026-08-01T00:00:00.000Z'
                }
              ],
              inPortrait: true,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z'
            }
          ]
        : []
    )
    getResidualProvenanceMapMock.mockResolvedValue({
      [orphanId]: { origin: 'anonymous', since: '2026-08-01T00:00:00.000Z' }
    })
    await expect(summarizeLoginMigration(accountId)).resolves.toMatchObject({
      pending: false,
      excerptCount: 0,
      bookmarkCount: 0,
      sourceOwnerIds: []
    })
    // 仅偏好桶不再进 Export 源（弹窗不触发）；亲写数据保留、不 purge
    const payload = await exportLoginMigrationBackup(accountId)
    expect(payload.sourceOwnerIds).toEqual([])
    expect(purgeOwnerLocalDataMock).not.toHaveBeenCalled()
  })

  it('零计数 + 残留 provenance / 空孤儿壳：不弹窗且清无依托触发态', async () => {
    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: orphanId, activeCount: 0, totalCount: 0 }
    ])
    listAllByOwnerIdMock.mockResolvedValue([])
    listMediaDistinctOwnerIdsMock.mockResolvedValue([orphanId])
    getResidualProvenanceMapMock.mockResolvedValue({
      [orphanId]: { origin: 'account', since: '2026-08-01T00:00:00.000Z' }
    })

    await expect(summarizeLoginMigrationForCurrentBinding()).resolves.toMatchObject({
      pending: false,
      excerptCount: 0,
      bookmarkCount: 0,
      sourceOwnerIds: []
    })
    expect(purgeOwnerLocalDataMock).toHaveBeenCalledWith(orphanId, {
      clearGlobalPrivacyCaches: false
    })
    expect(clearResidualProvenanceForOwnersMock).toHaveBeenCalledWith([orphanId])
  })

  it('localProfile 摘录 pending', async () => {
    listAllByOwnerIdMock.mockResolvedValue([
      { id: 'e1', type: 'text_excerpt', ownerId: localProfileId },
      { id: 'b1', type: 'bookmark', ownerId: localProfileId }
    ])
    await expect(summarizeLoginMigration(accountId)).resolves.toMatchObject({
      pending: true,
      excerptCount: 1,
      bookmarkCount: 1,
      sourceOwnerIds: [localProfileId],
      recommendedAction: 'import'
    })
  })

  it('孤儿桶 pending', async () => {
    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: orphanId, activeCount: 2, totalCount: 2 }
    ])
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) {
        return []
      }
      return [
        { id: 'e1', type: 'text_excerpt', ownerId },
        { id: 'b1', type: 'bookmark', ownerId }
      ]
    })
    getResidualProvenanceMapMock.mockResolvedValue({
      [orphanId]: { origin: 'anonymous', since: '2026-08-01T00:00:00.000Z' }
    })
    await expect(summarizeLoginMigration(accountId)).resolves.toMatchObject({
      pending: true,
      excerptCount: 1,
      bookmarkCount: 1,
      sourceOwnerIds: [orphanId],
      recommendedAction: 'import'
    })
  })

  it('recommendedAction：account origin → export', async () => {
    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: orphanId, activeCount: 1, totalCount: 1 }
    ])
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) return []
      return [{ id: 'e1', type: 'text_excerpt', ownerId }]
    })
    getResidualProvenanceMapMock.mockResolvedValue({
      [orphanId]: { origin: 'account', since: '2026-08-01T00:00:00.000Z' }
    })
    await expect(summarizeLoginMigration(accountId)).resolves.toMatchObject({
      recommendedAction: 'export'
    })
  })

  it('recommendedAction：无 provenance → export', async () => {
    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: orphanId, activeCount: 1, totalCount: 1 }
    ])
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) return []
      return [{ id: 'e1', type: 'text_excerpt', ownerId }]
    })
    getResidualProvenanceMapMock.mockResolvedValue({})
    await expect(summarizeLoginMigration(accountId)).resolves.toMatchObject({
      recommendedAction: 'export'
    })
  })

  it('recommendedAction：local+anonymous → import', async () => {
    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: orphanId, activeCount: 1, totalCount: 1 }
    ])
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) {
        return [{ id: 'e0', type: 'text_excerpt', ownerId }]
      }
      return [{ id: 'e1', type: 'text_excerpt', ownerId }]
    })
    getResidualProvenanceMapMock.mockResolvedValue({
      [orphanId]: { origin: 'anonymous', since: '2026-08-01T00:00:00.000Z' }
    })
    await expect(summarizeLoginMigration(accountId)).resolves.toMatchObject({
      recommendedAction: 'import',
      sourceOwnerIds: [localProfileId, orphanId]
    })
  })

  it('P0-18：仅附注残留（无摘录/书签）→ pending 可重试', async () => {
    listAllByOwnerIdMock.mockResolvedValue([])
    countByOwnerMock.mockResolvedValue(0)
    listPortraitFactsByOwnerMock.mockResolvedValue([])
    listBookmarkNotesByOwnerMock.mockResolvedValue([
      {
        id: 'ann-1',
        ownerId: localProfileId,
        urlKey: 'https://example.com/a',
        note: 'residual',
        updatedAt: '2026-01-01T00:00:00.000Z'
      }
    ])
    listBookmarkNoteDistinctOwnerIdsMock.mockResolvedValue([localProfileId])
    await expect(summarizeLoginMigration(accountId)).resolves.toMatchObject({
      sourceOwnerIds: [localProfileId],
      pending: true,
      excerptCount: 0,
      bookmarkCount: 0
    })
  })

  it('孤儿仅书签 → pending 且 bookmarkCount 计入', async () => {
    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: orphanId, activeCount: 1, totalCount: 1 }
    ])
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) return []
      return [{ id: 'b1', type: 'bookmark', ownerId }]
    })
    getResidualProvenanceMapMock.mockResolvedValue({
      [orphanId]: { origin: 'anonymous', since: '2026-08-01T00:00:00.000Z' }
    })
    await expect(summarizeLoginMigration(accountId)).resolves.toMatchObject({
      pending: true,
      excerptCount: 0,
      bookmarkCount: 1,
      sourceOwnerIds: [orphanId],
      recommendedAction: 'import'
    })
  })

  it('Import 多源 remapOwnerBucket 全部类型并 bump 库修订', async () => {
    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: orphanId, activeCount: 1, totalCount: 1 }
    ])
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) {
        return [
          { id: 'e0', type: 'text_excerpt', ownerId },
          { id: 'b0', type: 'bookmark', ownerId }
        ]
      }
      return [
        { id: 'e1', type: 'text_excerpt', ownerId },
        { id: 'b1', type: 'bookmark', ownerId }
      ]
    })
    remapOwnerBucketMock.mockResolvedValue({
      remappedItems: 2,
      remappedRegionPreviews: 0,
      remappedPortraitFacts: 0,
      remappedPagePreviews: 0,
      remappedBehaviorStats: 0,
      remappedMemoryNotes: 0,
      remappedMemoryNotesMeta: 0,
      remappedMemoryNoteEmbeddings: 0,
      clearedDreamingDuplicateGroups: 0,
      clearedMemoryLinkStatus: 0,
      remappedMediaRefs: 0,
      remappedMediaBlobs: 0
    })

    await expect(importLoginMigration(accountId)).resolves.toEqual({
      importedExcerpts: 2,
      remappedLocalBookmarks: 2
    })
    expect(remapOwnerBucketMock).toHaveBeenCalledWith(localProfileId, accountId)
    expect(remapOwnerBucketMock).toHaveBeenCalledWith(orphanId, accountId)
    expect(bumpMemoryVaultRevisionMock).toHaveBeenCalledOnce()
    expect(clearAllResidualProvenanceMock).toHaveBeenCalledOnce()
    expect(clearSignOutRemapMarkerMock).toHaveBeenCalledOnce()
  })

  it('Export 全源含软删 + L3 同构字段', async () => {
    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: orphanId, activeCount: 1, totalCount: 2 }
    ])
    listAllByOwnerIdMock.mockImplementation(
      async (ownerId: string, opts?: { includeDeleted?: boolean }) => {
        if (ownerId === localProfileId) {
          if (opts?.includeDeleted === false) {
            return [{ id: 'e0', type: 'text_excerpt', ownerId }]
          }
          return [
            { id: 'e0', type: 'text_excerpt', ownerId },
            { id: 'e0d', type: 'text_excerpt', ownerId, deletedAt: 'x' }
          ]
        }
        if (opts?.includeDeleted === false) {
          return [{ id: 'e1', type: 'text_excerpt', ownerId }]
        }
        return [
          { id: 'e1', type: 'text_excerpt', ownerId },
          { id: 'e1d', type: 'text_excerpt', ownerId, deletedAt: 'y' }
        ]
      }
    )
    countByOwnerMock.mockImplementation(async (ownerId: string) =>
      ownerId === localProfileId ? 1 : 1
    )
    listByOwnerUpdatedMock.mockImplementation(async (input: { ownerId: string }) => [
      { id: `note-${input.ownerId}`, ownerId: input.ownerId, text: 'p' }
    ])
    getMetaMock.mockImplementation(async (ownerId: string) =>
      ownerId === localProfileId
        ? {
            ownerId: localProfileId,
            schemaVersion: 1,
            builtAt: '2026-01-01T00:00:00.000Z',
            itemCount: 1,
            dirty: false,
            lastDreamRunId: 'dream_a',
            lastCursor: 'cursor-a',
            lastRunAt: '2026-01-02T00:00:00.000Z',
            noteHitCounts: { 'note-local': 2 },
            compilePromptTokensTotal: 10,
            compileCompletionTokensTotal: 1,
            compileTotalTokensTotal: 11,
            compileUsageCallCount: 1,
            emptyCompileSourceUpdatedAt: {}
          }
        : {
            ownerId: orphanId,
            schemaVersion: 1,
            builtAt: '2026-01-03T00:00:00.000Z',
            itemCount: 1,
            dirty: true,
            lastDreamRunId: 'dream_b',
            lastCursor: 'cursor-b',
            lastRunAt: '2026-01-04T00:00:00.000Z',
            noteHitCounts: { 'note-orphan': 3 },
            compilePromptTokensTotal: 20,
            compileCompletionTokensTotal: 2,
            compileTotalTokensTotal: 22,
            compileUsageCallCount: 2,
            emptyCompileSourceUpdatedAt: {}
          }
    )

    listPreferencesByOwnerMock.mockImplementation(async (ownerId: string) =>
      ownerId === localProfileId
        ? [
            {
              id: 'pref-1',
              ownerId: localProfileId,
              text: 'care about rag',
              source: 'manual',
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z'
            }
          ]
        : []
    )
    listPortraitFactsByOwnerMock.mockImplementation(async (ownerId: string) =>
      ownerId === orphanId
        ? [
            {
              id: `${orphanId}\0contentTerm\0rag`,
              ownerId: orphanId,
              slot: 'contentTerm',
              value: 'rag',
              credibility: 0.7,
              state: 'corroborated',
              sources: [
                {
                  type: 'imported',
                  ref: 'preference:x',
                  score: 0.7,
                  observedAt: '2026-01-01T00:00:00.000Z'
                }
              ],
              inPortrait: true,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z'
            }
          ]
        : []
    )

    const payload = await exportLoginMigrationBackup(accountId)
    expect(payload.ownerId).toBe(localProfileId)
    expect(payload.sourceOwnerIds).toEqual([localProfileId, orphanId])
    expect(payload.items.map(item => item.id).sort()).toEqual(['e0', 'e0d', 'e1', 'e1d'])
    expect(payload.memoryNotes).toHaveLength(2)
    expect(payload.preferences).toHaveLength(1)
    expect(payload.preferences[0]?.text).toBe('care about rag')
    expect(payload.portraitFacts).toHaveLength(1)
    expect(payload.portraitFacts[0]?.value).toBe('rag')
    expect(payload.memoryNotesMeta).toMatchObject({
      ownerId: localProfileId,
      noteHitCounts: { 'note-local': 2, 'note-orphan': 3 },
      compilePromptTokensTotal: 30,
      compileCompletionTokensTotal: 3,
      compileTotalTokensTotal: 33,
      compileUsageCallCount: 3,
      emptyCompileSourceUpdatedAt: {},
      lastCursor: '',
      lastDreamRunId: null,
      lastRunAt: null,
      dirty: true
    })
    // 导出非终态：不得提前清 provenance / remap marker
    expect(clearResidualProvenanceForOwnersMock).not.toHaveBeenCalled()
    expect(clearAllResidualProvenanceMock).not.toHaveBeenCalled()
    expect(clearSignOutRemapMarkerMock).not.toHaveBeenCalled()
  })

  it('Export 单源 meta 原样（仅对齐主源 ownerId）', async () => {
    listOwnerBucketSummariesMock.mockResolvedValue([])
    listAllByOwnerIdMock.mockResolvedValue([
      { id: 'e0', type: 'text_excerpt', ownerId: localProfileId }
    ])
    countByOwnerMock.mockResolvedValue(1)
    listByOwnerUpdatedMock.mockResolvedValue([
      { id: 'note-1', ownerId: localProfileId, text: 'alone' }
    ])
    const meta: MemoryNotesMeta = {
      ownerId: localProfileId,
      schemaVersion: 1,
      builtAt: '2026-01-01T00:00:00.000Z',
      itemCount: 1,
      dirty: false,
      lastDreamRunId: 'dream_1',
      lastCursor: 'cursor-1',
      lastRunAt: '2026-01-02T00:00:00.000Z',
      noteHitCounts: { 'note-1': 4 },
      compilePromptTokensTotal: 5,
      compileCompletionTokensTotal: 1,
      compileTotalTokensTotal: 6,
      compileUsageCallCount: 1,
      emptyCompileSourceUpdatedAt: {}
    }
    getMetaMock.mockResolvedValue(meta)

    const payload = await exportLoginMigrationBackup(accountId)
    expect(payload.ownerId).toBe(localProfileId)
    expect(payload.sourceOwnerIds).toEqual([localProfileId])
    expect(payload.memoryNotesMeta).toEqual(meta)
  })

  it('mergeLoginMigrationNotesMeta 多源叠加命中与编译累计并重置游标', () => {
    const merged = mergeLoginMigrationNotesMeta({
      primaryOwnerId: localProfileId,
      noteCount: 2,
      metas: [
        {
          ownerId: localProfileId,
          schemaVersion: 1,
          builtAt: '2026-01-01T00:00:00.000Z',
          itemCount: 1,
          dirty: false,
          lastDreamRunId: 'a',
          lastCursor: 'c1',
          lastRunAt: '2026-01-02T00:00:00.000Z',
          noteHitCounts: { n1: 1 },
          compilePromptTokensTotal: 3,
          compileCompletionTokensTotal: 1,
          compileTotalTokensTotal: 4,
          compileUsageCallCount: 1,
          emptyCompileSourceUpdatedAt: {}
        },
        {
          ownerId: orphanId,
          schemaVersion: 1,
          builtAt: '2026-01-03T00:00:00.000Z',
          itemCount: 1,
          dirty: true,
          lastDreamRunId: 'b',
          lastCursor: 'c2',
          lastRunAt: '2026-01-04T00:00:00.000Z',
          noteHitCounts: { n2: 2 },
          compilePromptTokensTotal: 7,
          compileCompletionTokensTotal: 2,
          compileTotalTokensTotal: 9,
          compileUsageCallCount: 2,
          emptyCompileSourceUpdatedAt: {}
        }
      ]
    })
    expect(merged).toMatchObject({
      ownerId: localProfileId,
      itemCount: 2,
      noteHitCounts: { n1: 1, n2: 2 },
      compilePromptTokensTotal: 10,
      compileCompletionTokensTotal: 3,
      compileTotalTokensTotal: 13,
      compileUsageCallCount: 3,
      emptyCompileSourceUpdatedAt: {},
      lastCursor: '',
      lastDreamRunId: null,
      lastRunAt: null,
      dirty: true
    })
  })

  it('匿名 provenance 孤儿桶导出后推荐仍为 import', async () => {
    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: orphanId, activeCount: 1, totalCount: 1 }
    ])
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) return []
      return [{ id: 'e1', type: 'text_excerpt', ownerId }]
    })
    getResidualProvenanceMapMock.mockResolvedValue({
      [orphanId]: { origin: 'anonymous', since: '2026-08-01T00:00:00.000Z' }
    })

    await exportLoginMigrationBackup(accountId)
    expect(clearResidualProvenanceForOwnersMock).not.toHaveBeenCalled()
    expect(clearAllResidualProvenanceMock).not.toHaveBeenCalled()
    expect(clearSignOutRemapMarkerMock).not.toHaveBeenCalled()

    await expect(summarizeLoginMigration(accountId)).resolves.toMatchObject({
      pending: true,
      sourceOwnerIds: [orphanId],
      recommendedAction: 'import'
    })
  })

  it('Delete 清桶且书签副作用触发', async () => {
    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: orphanId, activeCount: 1, totalCount: 1 }
    ])
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) {
        return [{ id: 'e0', type: 'text_excerpt', ownerId }]
      }
      return [{ id: 'b1', type: 'bookmark', ownerId }]
    })

    await expect(deleteLoginMigrationExcerpts(accountId)).resolves.toEqual({ deletedCount: 2 })
    expect(purgeOwnerLocalDataMock).toHaveBeenCalledWith(localProfileId, {
      clearGlobalPrivacyCaches: false
    })
    expect(purgeOwnerLocalDataMock).toHaveBeenCalledWith(orphanId, {
      clearGlobalPrivacyCaches: false
    })
    expect(clearAllResidualProvenanceMock).toHaveBeenCalledOnce()
    expect(clearSignOutRemapMarkerMock).toHaveBeenCalledOnce()
    expect(invalidateBookmarkSyncAlignmentCacheMock).toHaveBeenCalledOnce()
    expect(resetChromeBookmarkImportAfterLocalClearMock).toHaveBeenCalledOnce()
  })

  it('Delete 后重新盘点不触发（处置终态清触发态）', async () => {
    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: orphanId, activeCount: 1, totalCount: 1 }
    ])
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === localProfileId) return []
      return [{ id: 'e1', type: 'text_excerpt', ownerId }]
    })
    getResidualProvenanceMapMock.mockResolvedValue({
      [orphanId]: { origin: 'account', since: '2026-08-01T00:00:00.000Z' }
    })

    await deleteLoginMigrationExcerpts(accountId)
    expect(clearAllResidualProvenanceMock).toHaveBeenCalledOnce()
    expect(clearSignOutRemapMarkerMock).toHaveBeenCalledOnce()

    // 处置后库空 + 触发态已清
    listOwnerBucketSummariesMock.mockResolvedValue([])
    listAllByOwnerIdMock.mockResolvedValue([])
    listMediaDistinctOwnerIdsMock.mockResolvedValue([])
    getResidualProvenanceMapMock.mockResolvedValue({})
    getSignOutRemapMarkerMock.mockResolvedValue(null)

    await expect(summarizeLoginMigrationForCurrentBinding()).resolves.toMatchObject({
      pending: false,
      excerptCount: 0,
      bookmarkCount: 0,
      sourceOwnerIds: []
    })
  })

  it('marker 同账号自动恢复', async () => {
    getSignOutRemapMarkerMock.mockResolvedValue({
      accountId,
      remappedAt: '2026-09-01T00:00:00.000Z'
    })
    listOwnerBucketSummariesMock.mockResolvedValue([])
    listAllByOwnerIdMock.mockResolvedValue([
      {
        id: 'e1',
        type: 'text_excerpt',
        ownerId: localProfileId,
        createdAt: '2026-08-01T00:00:00.000Z'
      }
    ])

    await expect(summarizeLoginMigrationForCurrentBinding()).resolves.toMatchObject({
      pending: false
    })
    expect(remapOwnerBucketMock).toHaveBeenCalledWith(localProfileId, accountId)
    expect(clearSignOutRemapMarkerMock).toHaveBeenCalledOnce()
  })

  it('marker 后有新摘录不自动恢复', async () => {
    getSignOutRemapMarkerMock.mockResolvedValue({
      accountId,
      remappedAt: '2026-09-01T00:00:00.000Z'
    })
    listOwnerBucketSummariesMock.mockResolvedValue([])
    listAllByOwnerIdMock.mockResolvedValue([
      {
        id: 'e1',
        type: 'text_excerpt',
        ownerId: localProfileId,
        createdAt: '2026-10-01T00:00:00.000Z'
      }
    ])

    await expect(summarizeLoginMigrationForCurrentBinding()).resolves.toMatchObject({
      pending: true,
      sourceOwnerIds: [localProfileId]
    })
    expect(remapOwnerBucketMock).not.toHaveBeenCalled()
  })

  it('异账号不自动恢复', async () => {
    getSignOutRemapMarkerMock.mockResolvedValue({
      accountId: otherAccountId,
      remappedAt: '2026-09-01T00:00:00.000Z'
    })
    listOwnerBucketSummariesMock.mockResolvedValue([])
    listAllByOwnerIdMock.mockResolvedValue([
      {
        id: 'e1',
        type: 'text_excerpt',
        ownerId: localProfileId,
        createdAt: '2026-08-01T00:00:00.000Z'
      }
    ])

    await expect(summarizeLoginMigrationForCurrentBinding()).resolves.toMatchObject({
      pending: true
    })
    expect(remapOwnerBucketMock).not.toHaveBeenCalled()
  })
})
