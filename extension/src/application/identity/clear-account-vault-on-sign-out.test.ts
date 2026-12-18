import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getOrCreateLocalProfileMock,
  listAllByOwnerIdMock,
  remapOwnerBucketMock,
  purgeOwnerLocalDataMock,
  listByOwnerPrefsMock,
  hardDeleteByIdMock,
  hardDeleteNoteTombstonesMock,
  hardDeleteNoteEntryTombstonesMock
} = vi.hoisted(() => ({
  getOrCreateLocalProfileMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  remapOwnerBucketMock: vi.fn(),
  purgeOwnerLocalDataMock: vi.fn(),
  listByOwnerPrefsMock: vi.fn(),
  hardDeleteByIdMock: vi.fn(),
  hardDeleteNoteTombstonesMock: vi.fn(),
  hardDeleteNoteEntryTombstonesMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getOrCreateLocalProfile: getOrCreateLocalProfileMock
}))

vi.mock('@/infrastructure/identity/residual-provenance-service', () => ({
  writeSignOutRemapMarker: vi.fn()
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    listAllByOwnerId: listAllByOwnerIdMock
  }
}))

vi.mock('@/application/identity/owner-bucket-migration-service', () => ({
  remapOwnerBucket: remapOwnerBucketMock
}))

vi.mock('@/application/identity/purge-owner-local-data', () => ({
  purgeOwnerLocalData: purgeOwnerLocalDataMock
}))

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    listByOwner: (...args: unknown[]) => listByOwnerPrefsMock(...args),
    hardDeleteById: (...args: unknown[]) => hardDeleteByIdMock(...args)
  }
}))

vi.mock('@/infrastructure/indexeddb/bookmark-note-annotation-repository', () => ({
  bookmarkNoteAnnotationRepository: {
    hardDeleteTombstonesByOwner: (...args: unknown[]) => hardDeleteNoteTombstonesMock(...args)
  }
}))

vi.mock('@/infrastructure/indexeddb/note-entry-repository', () => ({
  noteEntryRepository: {
    hardDeleteTombstonesByOwner: (...args: unknown[]) => hardDeleteNoteEntryTombstonesMock(...args)
  }
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

import {
  clearAccountVaultOnSignOut,
  remapAccountVaultToLocalProfile
} from '@/application/identity/clear-account-vault-on-sign-out'

const accountId = '22222222-2222-4222-8222-222222222222'
const localProfileId = '11111111-1111-4111-8111-111111111111'

describe('remapAccountVaultToLocalProfile / clearAccountVaultOnSignOut', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId,
      createdAt: '2026-08-01T00:00:00.000Z'
    })
    listByOwnerPrefsMock.mockResolvedValue([])
    hardDeleteByIdMock.mockResolvedValue(undefined)
    hardDeleteNoteTombstonesMock.mockResolvedValue(0)
    hardDeleteNoteEntryTombstonesMock.mockResolvedValue(0)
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
  })

  it('same_id 跳过', async () => {
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId: accountId,
      createdAt: '2026-08-01T00:00:00.000Z'
    })
    await expect(remapAccountVaultToLocalProfile(accountId)).resolves.toEqual({
      clearedCount: 0,
      remappedBookmarks: 0,
      remappedExcerpts: 0
    })
    expect(remapOwnerBucketMock).not.toHaveBeenCalled()
  })

  it('默认全量回迁：摘录与书签均 remap，不删', async () => {
    listAllByOwnerIdMock.mockResolvedValue([
      { id: 'b1', type: 'bookmark' },
      { id: 'b2', type: 'bookmark' },
      { id: 'e1', type: 'text_excerpt' },
      { id: 'e2', type: 'text_excerpt' }
    ])
    remapOwnerBucketMock.mockResolvedValue({
      remappedItems: 4,
      remappedRegionPreviews: 1,
      remappedPortraitFacts: 1,
      remappedPagePreviews: 1,
      remappedBehaviorStats: 1,
      remappedMemoryNotes: 0,
      remappedMemoryNotesMeta: 0,
      remappedMemoryNoteEmbeddings: 0,
      clearedDreamingDuplicateGroups: 0,
      clearedMemoryLinkStatus: 0,
      remappedMediaRefs: 0,
      remappedMediaBlobs: 0
    })

    await expect(clearAccountVaultOnSignOut(accountId)).resolves.toEqual({
      clearedCount: 0,
      remappedBookmarks: 2,
      remappedExcerpts: 2
    })
    expect(remapOwnerBucketMock).toHaveBeenCalledWith(accountId, localProfileId)
    expect(purgeOwnerLocalDataMock).not.toHaveBeenCalled()
  })

  it('deleteLocalExcerpts: true 走旧口径 A（书签回迁 + 删摘录）', async () => {
    remapOwnerBucketMock.mockResolvedValue({
      remappedItems: 4,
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
    listAllByOwnerIdMock.mockResolvedValue([
      { id: 'e1', type: 'text_excerpt' },
      { id: 'e2', type: 'text_excerpt' }
    ])
    purgeOwnerLocalDataMock.mockResolvedValue({ clearedItemCount: 2 })

    await expect(
      remapAccountVaultToLocalProfile(accountId, { deleteLocalExcerpts: true })
    ).resolves.toEqual({
      clearedCount: 2,
      remappedBookmarks: 4,
      remappedExcerpts: 0
    })
    expect(remapOwnerBucketMock).toHaveBeenCalledWith(accountId, localProfileId, {
      memoryItemType: 'bookmark'
    })
    expect(purgeOwnerLocalDataMock).toHaveBeenCalledWith(accountId, {
      clearGlobalPrivacyCaches: false
    })
  })

  it('deleteLocalExcerpts: true 无 memory_items 仍 purge（清偏好/墓碑）', async () => {
    remapOwnerBucketMock.mockResolvedValue({
      remappedItems: 1,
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
    listAllByOwnerIdMock.mockResolvedValue([])
    purgeOwnerLocalDataMock.mockResolvedValue({ clearedItemCount: 0 })
    await expect(
      clearAccountVaultOnSignOut(accountId, { deleteLocalExcerpts: true })
    ).resolves.toEqual({
      clearedCount: 0,
      remappedBookmarks: 1,
      remappedExcerpts: 0
    })
    expect(purgeOwnerLocalDataMock).toHaveBeenCalledWith(accountId, {
      clearGlobalPrivacyCaches: false
    })
  })

  it('默认回迁前硬清偏好与附注墓碑、只迁存活', async () => {
    const tombId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    listByOwnerPrefsMock.mockResolvedValue([
      {
        id: tombId,
        ownerId: accountId,
        kind: 'statement',
        text: '',
        source: 'manual',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
        deletedAt: '2026-01-02T00:00:00.000Z'
      },
      {
        id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        ownerId: accountId,
        kind: 'statement',
        text: 'alive',
        source: 'manual',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-03T00:00:00.000Z'
      }
    ])
    listAllByOwnerIdMock.mockResolvedValue([])
    await remapAccountVaultToLocalProfile(accountId)
    expect(hardDeleteByIdMock).toHaveBeenCalledWith(tombId)
    expect(hardDeleteNoteTombstonesMock).toHaveBeenCalledWith(accountId)
    expect(remapOwnerBucketMock).toHaveBeenCalledWith(accountId, localProfileId)
  })

  it('默认空桶仍调用全量 remapOwnerBucket（资产表可能非空）', async () => {
    listAllByOwnerIdMock.mockResolvedValue([])
    await expect(remapAccountVaultToLocalProfile(accountId)).resolves.toEqual({
      clearedCount: 0,
      remappedBookmarks: 0,
      remappedExcerpts: 0
    })
    expect(remapOwnerBucketMock).toHaveBeenCalledWith(accountId, localProfileId)
  })
})
