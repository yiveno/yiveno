import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getOrCreateLocalProfileMock,
  getAccountBindingMock,
  listOwnerBucketSummariesMock,
  listPrefOwnersMock,
  listBookmarkNoteOwnersMock,
  listFactOwnersMock,
  listMediaOwnersMock,
  listNoteOwnersMock,
  listNoteMetaOwnersMock,
  listTombstoneOwnersMock,
  listBehaviorOwnersMock,
  listKeywordOwnersMock,
  listPagePreviewOwnersMock,
  listRegionPreviewOwnersMock,
  listLinkStatusOwnersMock,
  listDreamingOwnersMock,
  listNoteEmbeddingOwnersMock,
  listDedupeMetaOwnersMock,
  listKeywordPostingOwnersMock,
  listSuppressionOwnersMock,
  listNoteEntryOwnersMock
} = vi.hoisted(() => ({
  getOrCreateLocalProfileMock: vi.fn(),
  getAccountBindingMock: vi.fn(),
  listOwnerBucketSummariesMock: vi.fn(),
  listPrefOwnersMock: vi.fn(),
  listBookmarkNoteOwnersMock: vi.fn(),
  listFactOwnersMock: vi.fn(),
  listMediaOwnersMock: vi.fn(),
  listNoteOwnersMock: vi.fn(),
  listNoteMetaOwnersMock: vi.fn(),
  listTombstoneOwnersMock: vi.fn(),
  listBehaviorOwnersMock: vi.fn(),
  listKeywordOwnersMock: vi.fn(),
  listKeywordPostingOwnersMock: vi.fn(),
  listPagePreviewOwnersMock: vi.fn(),
  listRegionPreviewOwnersMock: vi.fn(),
  listLinkStatusOwnersMock: vi.fn(),
  listDreamingOwnersMock: vi.fn(),
  listNoteEmbeddingOwnersMock: vi.fn(),
  listDedupeMetaOwnersMock: vi.fn(),
  listSuppressionOwnersMock: vi.fn(),
  listNoteEntryOwnersMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getOrCreateLocalProfile: getOrCreateLocalProfileMock,
  getAccountBinding: getAccountBindingMock
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    listOwnerBucketSummaries: listOwnerBucketSummariesMock,
    listDistinctExcerptDedupeMetaOwnerIds: listDedupeMetaOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    listDistinctOwnerIds: listPrefOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/bookmark-note-annotation-repository', () => ({
  bookmarkNoteAnnotationRepository: {
    listDistinctOwnerIds: listBookmarkNoteOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/note-entry-repository', () => ({
  noteEntryRepository: {
    listDistinctOwnerIds: listNoteEntryOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/portrait-facts-repository', () => ({
  portraitFactsRepository: {
    listDistinctOwnerIds: listFactOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-media-repository', () => ({
  memoryMediaRepository: {
    listDistinctOwnerIds: listMediaOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-repository', () => ({
  memoryNotesRepository: {
    listDistinctOwnerIds: listNoteOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-meta-repository', () => ({
  memoryNotesMetaRepository: {
    listDistinctOwnerIds: listNoteMetaOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/portrait-tombstones-repository', () => ({
  portraitTombstonesRepository: {
    listDistinctOwnerIds: listTombstoneOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/behavior-stats-repository', () => ({
  behaviorStatsRepository: {
    listDistinctOwnerIds: listBehaviorOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/keyword-index-repository', () => ({
  keywordIndexRepository: {
    listDistinctOwnerIds: listKeywordOwnersMock,
    listDistinctOwnerIdsFromPostings: listKeywordPostingOwnersMock
  }
}))

vi.mock('@/infrastructure/storage/portrait-suppression-storage', () => ({
  listPortraitSuppressionOwnerIds: listSuppressionOwnersMock
}))

vi.mock('@/infrastructure/indexeddb/page-preview-repository', () => ({
  pagePreviewRepository: {
    listDistinctOwnerIds: listPagePreviewOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/region-preview-repository', () => ({
  regionPreviewRepository: {
    listDistinctOwnerIds: listRegionPreviewOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-link-status-repository', () => ({
  memoryLinkStatusRepository: {
    listDistinctOwnerIds: listLinkStatusOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/dreaming-duplicate-group-repository', () => ({
  dreamingDuplicateGroupRepository: {
    listDistinctOwnerIds: listDreamingOwnersMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-note-embedding-repository', () => ({
  memoryNoteEmbeddingRepository: {
    listDistinctOwnerIds: listNoteEmbeddingOwnersMock
  }
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

import { summarizeOrphanOwnerBuckets } from '@/application/identity/orphan-owner-buckets'

const localProfileId = '11111111-1111-4111-8111-111111111111'
const accountId = '22222222-2222-4222-8222-222222222222'
const orphanId = '33333333-3333-4333-8333-333333333333'
const mediaOnlyOrphanId = '44444444-4444-4444-8444-444444444444'
const notesOnlyOrphanId = '55555555-5555-4555-8555-555555555555'
const behaviorOnlyOrphanId = '66666666-6666-4666-8666-666666666666'

function stubEmptyDistinctOwners() {
  listPrefOwnersMock.mockResolvedValue([])
  listBookmarkNoteOwnersMock.mockResolvedValue([])
  listFactOwnersMock.mockResolvedValue([])
  listMediaOwnersMock.mockResolvedValue([])
  listNoteOwnersMock.mockResolvedValue([])
  listNoteMetaOwnersMock.mockResolvedValue([])
  listTombstoneOwnersMock.mockResolvedValue([])
  listBehaviorOwnersMock.mockResolvedValue([])
  listKeywordOwnersMock.mockResolvedValue([])
  listKeywordPostingOwnersMock.mockResolvedValue([])
  listPagePreviewOwnersMock.mockResolvedValue([])
  listRegionPreviewOwnersMock.mockResolvedValue([])
  listLinkStatusOwnersMock.mockResolvedValue([])
  listDreamingOwnersMock.mockResolvedValue([])
  listNoteEmbeddingOwnersMock.mockResolvedValue([])
  listDedupeMetaOwnersMock.mockResolvedValue([])
  listSuppressionOwnersMock.mockResolvedValue([])
  listNoteEntryOwnersMock.mockResolvedValue([])
}

describe('orphan-owner-buckets', () => {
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
    stubEmptyDistinctOwners()
  })

  it('盘点时排除当前账号与 localProfile', async () => {
    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: localProfileId, activeCount: 1, totalCount: 1 },
      { ownerId: accountId, activeCount: 2, totalCount: 2 },
      { ownerId: orphanId, activeCount: 4, totalCount: 5 }
    ])

    const summary = await summarizeOrphanOwnerBuckets()
    expect(summary).toEqual({
      orphanBucketCount: 1,
      orphanActiveCount: 4,
      orphanTotalCount: 5,
      orphanOwnerIds: [orphanId]
    })
  })

  it('未登录时仅保留 localProfile，历史账号计为孤儿', async () => {
    getAccountBindingMock.mockResolvedValue(null)
    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: localProfileId, activeCount: 0, totalCount: 0 },
      { ownerId: accountId, activeCount: 3, totalCount: 3 }
    ])

    const summary = await summarizeOrphanOwnerBuckets()
    expect(summary.orphanBucketCount).toBe(1)
    expect(summary.orphanOwnerIds).toEqual([accountId])
    expect(summary.orphanActiveCount).toBe(3)
  })

  it('仅有非 memory_items 残留（媒体）的 owner 仍被盘为孤儿', async () => {
    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: localProfileId, activeCount: 0, totalCount: 0 },
      { ownerId: accountId, activeCount: 1, totalCount: 1 }
    ])
    listMediaOwnersMock.mockResolvedValue([mediaOnlyOrphanId])

    const summary = await summarizeOrphanOwnerBuckets()
    expect(summary.orphanOwnerIds).toContain(mediaOnlyOrphanId)
    expect(summary.orphanBucketCount).toBe(1)
    expect(summary.orphanActiveCount).toBe(0)
    expect(summary.orphanTotalCount).toBe(0)
  })

  it('仅有 notes 残留的 owner 仍进 orphanOwnerIds', async () => {
    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: localProfileId, activeCount: 0, totalCount: 0 },
      { ownerId: accountId, activeCount: 0, totalCount: 0 }
    ])
    listNoteOwnersMock.mockResolvedValue([notesOnlyOrphanId])

    const summary = await summarizeOrphanOwnerBuckets()
    expect(summary.orphanOwnerIds).toContain(notesOnlyOrphanId)
    expect(summary.orphanBucketCount).toBe(1)
    expect(summary.orphanActiveCount).toBe(0)
  })

  it('仅有 behaviorStats 残留的 owner 仍进 orphanOwnerIds', async () => {
    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: localProfileId, activeCount: 0, totalCount: 0 },
      { ownerId: accountId, activeCount: 0, totalCount: 0 }
    ])
    listBehaviorOwnersMock.mockResolvedValue([behaviorOnlyOrphanId])

    const summary = await summarizeOrphanOwnerBuckets()
    expect(summary.orphanOwnerIds).toContain(behaviorOnlyOrphanId)
    expect(summary.orphanBucketCount).toBe(1)
  })

  it('仅有 portraitInferenceSuppressions 残留的 owner 仍进 orphanOwnerIds', async () => {
    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: localProfileId, activeCount: 0, totalCount: 0 },
      { ownerId: accountId, activeCount: 0, totalCount: 0 }
    ])
    const suppressionOnly = '77777777-7777-4777-8777-777777777777'
    listSuppressionOwnersMock.mockResolvedValue([suppressionOnly])

    const summary = await summarizeOrphanOwnerBuckets()
    expect(summary.orphanOwnerIds).toContain(suppressionOnly)
    expect(summary.orphanBucketCount).toBe(1)
  })

  it('仅有 keyword_postings 残留的 owner 仍进 orphanOwnerIds', async () => {
    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: localProfileId, activeCount: 0, totalCount: 0 },
      { ownerId: accountId, activeCount: 0, totalCount: 0 }
    ])
    const postingOnly = '88888888-8888-4888-8888-888888888888'
    listKeywordPostingOwnersMock.mockResolvedValue([postingOnly])

    const summary = await summarizeOrphanOwnerBuckets()
    expect(summary.orphanOwnerIds).toContain(postingOnly)
    expect(summary.orphanBucketCount).toBe(1)
  })

  it('memory_items 损坏行上报的 owner 仍进 orphanOwnerIds', async () => {
    const corruptOnly = '99999999-9999-4999-8999-999999999999'
    listOwnerBucketSummariesMock.mockResolvedValue([
      { ownerId: localProfileId, activeCount: 0, totalCount: 0 },
      { ownerId: accountId, activeCount: 0, totalCount: 0 },
      { ownerId: corruptOnly, activeCount: 0, totalCount: 1 }
    ])

    const summary = await summarizeOrphanOwnerBuckets()
    expect(summary.orphanOwnerIds).toContain(corruptOnly)
    expect(summary.orphanBucketCount).toBe(1)
    expect(summary.orphanTotalCount).toBe(1)
  })
})
