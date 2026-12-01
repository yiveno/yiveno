import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  listOwnerBucketSummariesMock,
  listAllByOwnerIdMock,
  remapOwnerIdMock,
  replaceOwnerItemsMock,
  getResidualProvenanceMapMock,
  clearResidualProvenanceForOwnersMock,
  clearSignOutRemapMarkerMock,
  getSignOutRemapMarkerMock,
  resetChromeBookmarkImportAfterLocalClearMock,
  invalidateBookmarkSyncAlignmentCacheMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  listOwnerBucketSummariesMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  remapOwnerIdMock: vi.fn(),
  replaceOwnerItemsMock: vi.fn(),
  getResidualProvenanceMapMock: vi.fn(),
  clearResidualProvenanceForOwnersMock: vi.fn(),
  clearSignOutRemapMarkerMock: vi.fn(),
  getSignOutRemapMarkerMock: vi.fn(),
  resetChromeBookmarkImportAfterLocalClearMock: vi.fn(),
  invalidateBookmarkSyncAlignmentCacheMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock,
  getOrCreateLocalProfile: getOrCreateLocalProfileMock
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    listOwnerBucketSummaries: listOwnerBucketSummariesMock,
    listAllByOwnerId: listAllByOwnerIdMock,
    remapOwnerId: remapOwnerIdMock,
    replaceOwnerItems: replaceOwnerItemsMock
  }
}))

vi.mock('@/infrastructure/identity/residual-provenance-service', () => ({
  getResidualProvenanceMap: getResidualProvenanceMapMock,
  clearResidualProvenanceForOwners: clearResidualProvenanceForOwnersMock,
  clearSignOutRemapMarker: clearSignOutRemapMarkerMock,
  getSignOutRemapMarker: getSignOutRemapMarkerMock
}))

vi.mock('@/application/capture/import-chrome-bookmarks-service', () => ({
  resetChromeBookmarkImportAfterLocalClear: resetChromeBookmarkImportAfterLocalClearMock
}))

vi.mock('@/application/memory/bookmark-sync-alignment-cache', () => ({
  invalidateBookmarkSyncAlignmentCache: invalidateBookmarkSyncAlignmentCacheMock
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

import {
  deleteLoginMigrationExcerpts,
  exportLoginMigrationExcerpts,
  importLoginMigration,
  summarizeLoginMigration,
  summarizeLoginMigrationForCurrentBinding
} from '@/application/identity/login-migration'

const accountId = '22222222-2222-4222-8222-222222222222'
const localProfileId = '11111111-1111-4111-8111-111111111111'
const orphanId = '33333333-3333-4333-8333-333333333333'
const otherAccountId = '44444444-4444-4444-8444-444444444444'

describe('login-migration', () => {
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
    listOwnerBucketSummariesMock.mockResolvedValue([])
    getResidualProvenanceMapMock.mockResolvedValue({})
    getSignOutRemapMarkerMock.mockResolvedValue(null)
    clearResidualProvenanceForOwnersMock.mockResolvedValue(undefined)
    clearSignOutRemapMarkerMock.mockResolvedValue(undefined)
    remapOwnerIdMock.mockResolvedValue(0)
    replaceOwnerItemsMock.mockResolvedValue(0)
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

  it('Import 多源 remapOwnerId 全部类型', async () => {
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
    remapOwnerIdMock.mockResolvedValue(2)

    await expect(importLoginMigration(accountId)).resolves.toEqual({
      importedExcerpts: 2,
      remappedLocalBookmarks: 2
    })
    expect(remapOwnerIdMock).toHaveBeenCalledWith(localProfileId, accountId)
    expect(remapOwnerIdMock).toHaveBeenCalledWith(orphanId, accountId)
    expect(clearResidualProvenanceForOwnersMock).toHaveBeenCalledWith([localProfileId, orphanId])
    expect(clearSignOutRemapMarkerMock).toHaveBeenCalledOnce()
  })

  it('Export 全源含软删', async () => {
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

    const items = await exportLoginMigrationExcerpts(accountId)
    expect(items.map(item => item.id).sort()).toEqual(['e0', 'e0d', 'e1', 'e1d'])
    // 导出非终态：不得提前清 provenance / remap marker
    expect(clearResidualProvenanceForOwnersMock).not.toHaveBeenCalled()
    expect(clearSignOutRemapMarkerMock).not.toHaveBeenCalled()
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

    await exportLoginMigrationExcerpts(accountId)
    expect(clearResidualProvenanceForOwnersMock).not.toHaveBeenCalled()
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
    expect(replaceOwnerItemsMock).toHaveBeenCalledWith(localProfileId, [])
    expect(replaceOwnerItemsMock).toHaveBeenCalledWith(orphanId, [])
    expect(invalidateBookmarkSyncAlignmentCacheMock).toHaveBeenCalledOnce()
    expect(resetChromeBookmarkImportAfterLocalClearMock).toHaveBeenCalledOnce()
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
    expect(remapOwnerIdMock).toHaveBeenCalledWith(localProfileId, accountId)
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
    expect(remapOwnerIdMock).not.toHaveBeenCalled()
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
    expect(remapOwnerIdMock).not.toHaveBeenCalled()
  })
})
