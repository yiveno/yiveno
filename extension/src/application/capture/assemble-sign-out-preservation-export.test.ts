/**
 * 退出保全 zip：两桶 Backup + 书签 note + ready 图片；blob 读失败整单失败。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getAccountBindingMock,
  getOrCreateLocalProfileMock,
  listAllByOwnerIdMock,
  countByOwnerMock,
  listByOwnerUpdatedMock,
  getMetaMock,
  listPrefsMock,
  listBookmarkNotesMock,
  listFactsMock,
  listTombstonesMock,
  listRefsByItemMock,
  getBlobMock,
  ensureNoteEntriesBackfillMock,
  listNoteEntriesMock
} = vi.hoisted(() => ({
  getAccountBindingMock: vi.fn(),
  getOrCreateLocalProfileMock: vi.fn(),
  listAllByOwnerIdMock: vi.fn(),
  countByOwnerMock: vi.fn(),
  listByOwnerUpdatedMock: vi.fn(),
  getMetaMock: vi.fn(),
  listPrefsMock: vi.fn(),
  listBookmarkNotesMock: vi.fn(),
  listFactsMock: vi.fn(),
  listTombstonesMock: vi.fn(),
  listRefsByItemMock: vi.fn(),
  getBlobMock: vi.fn(),
  ensureNoteEntriesBackfillMock: vi.fn(async (_ownerIds: readonly string[]) => ({
    written: 0,
    skipped: 0
  })),
  listNoteEntriesMock: vi.fn(
    async (_ownerId: string, _opts?: { includeDeleted?: boolean }): Promise<unknown[]> => []
  )
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock,
  getOrCreateLocalProfile: getOrCreateLocalProfileMock
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    listAllByOwnerId: listAllByOwnerIdMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-repository', () => ({
  memoryNotesRepository: {
    countByOwner: countByOwnerMock,
    listByOwnerUpdated: listByOwnerUpdatedMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-meta-repository', () => ({
  memoryNotesMetaRepository: {
    getMeta: getMetaMock
  }
}))

vi.mock('@/infrastructure/indexeddb/user-preferences-repository', () => ({
  userPreferencesRepository: {
    listByOwner: listPrefsMock
  }
}))

vi.mock('@/infrastructure/indexeddb/bookmark-note-annotation-repository', () => ({
  bookmarkNoteAnnotationRepository: {
    listByOwner: listBookmarkNotesMock
  }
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

vi.mock('@/application/memory/note-timeline-service', () => ({
  ensureNoteEntriesBackfill: (
    ownerIds: readonly string[]
  ): Promise<{ written: number; skipped: number }> => ensureNoteEntriesBackfillMock(ownerIds)
}))

vi.mock('@/infrastructure/indexeddb/note-entry-repository', () => ({
  noteEntryRepository: {
    listByOwner: (ownerId: string, opts?: { includeDeleted?: boolean }): Promise<unknown[]> =>
      listNoteEntriesMock(ownerId, opts)
  }
}))

vi.mock('@/infrastructure/indexeddb/portrait-facts-repository', () => ({
  portraitFactsRepository: {
    listByOwner: listFactsMock
  }
}))

vi.mock('@/infrastructure/indexeddb/portrait-tombstones-repository', () => ({
  portraitTombstonesRepository: {
    listByOwner: listTombstonesMock
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-media-repository', () => ({
  memoryMediaRepository: {
    listRefsByItem: listRefsByItemMock,
    getBlob: getBlobMock
  }
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

import { readZipStore } from '@/core/common/zip-store'
import {
  assembleSignOutPreservationZip,
  ReadyMediaBlobReadError
} from '@/application/capture/assemble-sign-out-preservation-export'
import { buildMemoryNoteId } from '@/core/dreaming/memory-notes-types'

const accountId = '22222222-2222-4222-8222-222222222222'
const localProfileId = '11111111-1111-4111-8111-111111111111'
const sha = 'a'.repeat(64)

function excerpt(id: string, ownerId: string) {
  return {
    id,
    ownerId,
    sourceLocalProfileId: ownerId,
    type: 'text_excerpt' as const,
    payload: {
      selectedText: 'hello',
      sourceUrl: 'https://example.com/a',
      pageTitle: 't',
      domain: 'example.com'
    },
    clues: {
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    deletedAt: null
  }
}

function bookmarkWithNote(id: string, ownerId: string) {
  return {
    id,
    ownerId,
    sourceLocalProfileId: ownerId,
    type: 'bookmark' as const,
    payload: {
      title: 'b',
      url: 'https://example.com/b',
      domain: 'example.com',
      chromeBookmarkId: '1'
    },
    clues: {
      note: 'my note',
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    deletedAt: null
  }
}

describe('assembleSignOutPreservationZip', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getAccountBindingMock.mockResolvedValue({
      accountId,
      boundAt: '2026-01-01T00:00:00.000Z'
    })
    getOrCreateLocalProfileMock.mockResolvedValue({
      localProfileId,
      createdAt: '2026-01-01T00:00:00.000Z',
      schemaVersion: 1
    })
    countByOwnerMock.mockResolvedValue(0)
    listByOwnerUpdatedMock.mockResolvedValue([])
    getMetaMock.mockResolvedValue(null)
    listPrefsMock.mockResolvedValue([{ id: 'pref-1' }])
    listBookmarkNotesMock.mockResolvedValue([])
    listNoteEntriesMock.mockResolvedValue([])
    listFactsMock.mockResolvedValue([])
    listTombstonesMock.mockResolvedValue([])
  })

  it('zip 含账号桶、localProfile 桶、书签 note 与图片 blob', async () => {
    const accountExcerpt = excerpt('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', accountId)
    const localExcerpt = excerpt('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', localProfileId)
    const noteBookmark = bookmarkWithNote('cccccccc-cccc-4ccc-8ccc-cccccccccccc', accountId)

    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === accountId) return [accountExcerpt, noteBookmark]
      if (ownerId === localProfileId) return [localExcerpt]
      return []
    })

    // manifest.bookmarkNoteCount 按存活 bookmark_url 时间轴节点计（非 annotation 行）
    listNoteEntriesMock.mockImplementation(async (ownerId: string) => {
      if (ownerId !== accountId) return []
      return [
        {
          id: 'nlb_test_bookmark_note',
          ownerId: accountId,
          anchorKind: 'bookmark_url' as const,
          memoryItemId: null,
          urlKey: 'https://example.com/b',
          url: 'https://example.com/b',
          body: 'my note',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-02T00:00:00.000Z',
          deletedAt: null,
          origin: 'user_detail' as const
        }
      ]
    })

    listRefsByItemMock.mockImplementation(async (ownerId: string, itemId: string) => {
      if (itemId === accountExcerpt.id) {
        return [
          {
            id: `${ownerId}\0${itemId}\0k1`,
            ownerId,
            memoryItemId: itemId,
            refKey: 'k1',
            sourceKind: 'markdown_image',
            sourceUrl: 'https://cdn.example.com/a.png',
            sourceUrlHash: 'h',
            urlLooksSigned: false,
            alt: '',
            status: 'ready',
            blobSha256: sha,
            failureCode: null,
            firstFrameOnly: false,
            attemptCount: 1,
            lastAttemptAt: '2026-01-01T00:00:00.000Z',
            nextRetryAt: null,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z'
          }
        ]
      }
      return []
    })

    const bytes = new Uint8Array([1, 2, 3, 4])
    getBlobMock.mockResolvedValue({
      id: `${accountId}\0${sha}`,
      ownerId: accountId,
      sha256: sha,
      mimeType: 'image/png',
      byteSize: 4,
      width: 10,
      height: 10,
      originalByteSize: 4,
      originalMimeType: 'image/png',
      encodedKind: 'original',
      isAnimated: false,
      hasAlpha: false,
      thumbByteSize: 0,
      thumbWidth: 0,
      thumbHeight: 0,
      thumbMimeType: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      lastAccessedAt: '2026-01-01T00:00:00.000Z',
      bytes: bytes.buffer,
      thumbBytes: null
    })

    const result = await assembleSignOutPreservationZip()
    // 删回填行必红：须对导出两桶调 ensureBookmarkNoteAnnotationBackfill
    expect(ensureBookmarkNoteAnnotationBackfillMock).toHaveBeenCalledWith(
      expect.arrayContaining([localProfileId, accountId])
    )
    const backfillArgs = ensureBookmarkNoteAnnotationBackfillMock.mock.calls[0]
    expect(backfillArgs?.[0]).toHaveLength(2)
    const entries = readZipStore(result.zipBytes)
    const paths = entries.map(e => e.path)
    expect(paths).toContain('backup.json')
    expect(paths).toContain('manifest.json')
    expect(paths).toContain('media-index.json')
    expect(paths.some(p => p.startsWith('assets/'))).toBe(true)

    const backup = JSON.parse(
      new TextDecoder().decode(entries.find(e => e.path === 'backup.json')!.bytes)
    ) as { items: unknown[]; sourceOwnerIds?: string[] }
    expect(backup.items).toHaveLength(3)
    expect(new Set(backup.sourceOwnerIds)).toEqual(new Set([localProfileId, accountId]))

    const manifest = JSON.parse(
      new TextDecoder().decode(entries.find(e => e.path === 'manifest.json')!.bytes)
    ) as { bookmarkNoteCount: number; preferenceCount: number; assetCount: number }
    expect(manifest.bookmarkNoteCount).toBe(1)
    // 与 GET_SYNC_STATUS 存在计数 / readyImageCount 同口径（两桶亲写偏好 + ready blob）
    expect(manifest.preferenceCount).toBe(2)
    expect(manifest.assetCount).toBe(1)
  })

  it('ready ref sourceUrl 无 match key 时保全 zip 仍含图且 media-index 对齐', async () => {
    const accountExcerpt = excerpt('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', accountId)
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === accountId) return [accountExcerpt]
      return []
    })
    // 空白 sourceUrl：schema 仍过 min(1)，但 mediaUrlMatchKey 为空
    listRefsByItemMock.mockResolvedValue([
      {
        id: `${accountId}\0${accountExcerpt.id}\0k1`,
        ownerId: accountId,
        memoryItemId: accountExcerpt.id,
        refKey: 'k1',
        sourceKind: 'markdown_image',
        sourceUrl: '   ',
        sourceUrlHash: 'h',
        urlLooksSigned: false,
        alt: '',
        status: 'ready',
        blobSha256: sha,
        failureCode: null,
        firstFrameOnly: false,
        attemptCount: 1,
        lastAttemptAt: '2026-01-01T00:00:00.000Z',
        nextRetryAt: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z'
      }
    ])
    const bytes = new Uint8Array([9, 8, 7, 6])
    getBlobMock.mockResolvedValue({
      id: `${accountId}\0${sha}`,
      ownerId: accountId,
      sha256: sha,
      mimeType: 'image/png',
      byteSize: 4,
      width: 10,
      height: 10,
      originalByteSize: 4,
      originalMimeType: 'image/png',
      encodedKind: 'original',
      isAnimated: false,
      hasAlpha: false,
      thumbByteSize: 0,
      thumbWidth: 0,
      thumbHeight: 0,
      thumbMimeType: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      lastAccessedAt: '2026-01-01T00:00:00.000Z',
      bytes: bytes.buffer,
      thumbBytes: null
    })

    const result = await assembleSignOutPreservationZip()
    const entries = readZipStore(result.zipBytes)
    const assetEntry = entries.find(e => e.path.startsWith('assets/'))
    expect(assetEntry).toBeTruthy()
    expect(result.manifest.assetCount).toBe(1)

    const mediaIndex = JSON.parse(
      new TextDecoder().decode(entries.find(e => e.path === 'media-index.json')!.bytes)
    ) as Array<{ relativePath: string }>
    expect(mediaIndex).toHaveLength(1)
    expect(mediaIndex[0]?.relativePath).toBe(assetEntry!.path)
  })

  it('两桶 memoryNotesMeta 合并命中计数（F-03）', async () => {
    const accountExcerpt = excerpt('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', accountId)
    const localExcerpt = excerpt('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', localProfileId)
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === accountId) return [accountExcerpt]
      if (ownerId === localProfileId) return [localExcerpt]
      return []
    })
    listRefsByItemMock.mockResolvedValue([])

    const noteA = {
      id: buildMemoryNoteId(accountId, accountExcerpt.id, 0),
      ownerId: accountId,
      sourceMemoryItemId: accountExcerpt.id,
      kind: 'proposition' as const,
      text: 'a',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z'
    }
    const noteB = {
      id: buildMemoryNoteId(localProfileId, localExcerpt.id, 0),
      ownerId: localProfileId,
      sourceMemoryItemId: localExcerpt.id,
      kind: 'proposition' as const,
      text: 'b',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z'
    }
    countByOwnerMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === accountId || ownerId === localProfileId) return 1
      return 0
    })
    listByOwnerUpdatedMock.mockImplementation(async (input: { ownerId: string }) => {
      if (input.ownerId === accountId) return [noteA]
      if (input.ownerId === localProfileId) return [noteB]
      return []
    })
    getMetaMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === accountId) {
        return {
          ownerId: accountId,
          schemaVersion: 1,
          itemCount: 1,
          dirty: false,
          lastDreamRunId: null,
          lastCursor: 'a',
          lastRunAt: null,
          builtAt: null,
          noteHitCounts: { [noteA.id]: 3 },
          emptyCompileSourceUpdatedAt: {},
          compilePromptTokensTotal: 1,
          compileCompletionTokensTotal: 2,
          compileTotalTokensTotal: 3,
          compileUsageCallCount: 1
        }
      }
      if (ownerId === localProfileId) {
        return {
          ownerId: localProfileId,
          schemaVersion: 1,
          itemCount: 1,
          dirty: false,
          lastDreamRunId: null,
          lastCursor: 'b',
          lastRunAt: null,
          builtAt: null,
          noteHitCounts: { [noteB.id]: 5 },
          emptyCompileSourceUpdatedAt: {},
          compilePromptTokensTotal: 4,
          compileCompletionTokensTotal: 5,
          compileTotalTokensTotal: 9,
          compileUsageCallCount: 2
        }
      }
      return null
    })

    const result = await assembleSignOutPreservationZip()
    const entries = readZipStore(result.zipBytes)
    const backup = JSON.parse(
      new TextDecoder().decode(entries.find(e => e.path === 'backup.json')!.bytes)
    ) as {
      memoryNotes: unknown[]
      memoryNotesMeta: {
        ownerId: string
        noteHitCounts: Record<string, number>
        compileUsageCallCount: number
        lastCursor: string
        dirty: boolean
      } | null
    }
    expect(backup.memoryNotes).toHaveLength(2)
    // primaryOwnerId = sourceOwnerIds[0] = localProfile
    expect(backup.memoryNotesMeta?.ownerId).toBe(localProfileId)
    expect(backup.memoryNotesMeta?.noteHitCounts[noteA.id]).toBe(3)
    expect(backup.memoryNotesMeta?.noteHitCounts[noteB.id]).toBe(5)
    expect(backup.memoryNotesMeta?.compileUsageCallCount).toBe(3)
    expect(backup.memoryNotesMeta?.lastCursor).toBe('')
    expect(backup.memoryNotesMeta?.dirty).toBe(true)
  })

  it('ready blob 读取失败 → 导出失败', async () => {
    const accountExcerpt = excerpt('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', accountId)
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === accountId) return [accountExcerpt]
      return []
    })
    listRefsByItemMock.mockResolvedValue([
      {
        id: `${accountId}\0${accountExcerpt.id}\0k1`,
        ownerId: accountId,
        memoryItemId: accountExcerpt.id,
        refKey: 'k1',
        sourceKind: 'markdown_image',
        sourceUrl: 'https://cdn.example.com/a.png',
        sourceUrlHash: 'h',
        urlLooksSigned: false,
        alt: '',
        status: 'ready',
        blobSha256: sha,
        failureCode: null,
        firstFrameOnly: false,
        attemptCount: 1,
        lastAttemptAt: '2026-01-01T00:00:00.000Z',
        nextRetryAt: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z'
      }
    ])
    getBlobMock.mockResolvedValue(null)

    await expect(assembleSignOutPreservationZip()).rejects.toBeInstanceOf(ReadyMediaBlobReadError)
  })

  it('软删条目带 ready 图 → zip 成功且媒体面不含该图，backup 仍含墓碑', async () => {
    const softDeleted = {
      ...excerpt('dddddddd-dddd-4ddd-8ddd-dddddddddddd', accountId),
      deletedAt: '2026-02-01T00:00:00.000Z'
    }
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === accountId) return [softDeleted]
      return []
    })
    listRefsByItemMock.mockImplementation(async (ownerId: string, itemId: string) => {
      if (itemId === softDeleted.id) {
        return [
          {
            id: `${ownerId}\0${itemId}\0k1`,
            ownerId,
            memoryItemId: itemId,
            refKey: 'k1',
            sourceKind: 'markdown_image',
            sourceUrl: 'https://cdn.example.com/tomb.png',
            sourceUrlHash: 'h',
            urlLooksSigned: false,
            alt: '',
            status: 'ready',
            blobSha256: sha,
            failureCode: null,
            firstFrameOnly: false,
            attemptCount: 1,
            lastAttemptAt: '2026-01-01T00:00:00.000Z',
            nextRetryAt: null,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z'
          }
        ]
      }
      return []
    })
    getBlobMock.mockResolvedValue({
      id: `${accountId}\0${sha}`,
      ownerId: accountId,
      sha256: sha,
      mimeType: 'image/png',
      byteSize: 4,
      width: 10,
      height: 10,
      originalByteSize: 4,
      originalMimeType: 'image/png',
      encodedKind: 'original',
      isAnimated: false,
      hasAlpha: false,
      thumbByteSize: 0,
      thumbWidth: 0,
      thumbHeight: 0,
      thumbMimeType: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      lastAccessedAt: '2026-01-01T00:00:00.000Z',
      bytes: new Uint8Array([1, 2, 3, 4]).buffer,
      thumbBytes: null
    })

    const result = await assembleSignOutPreservationZip()
    expect(result.manifest.assetCount).toBe(0)
    expect(result.manifest.itemCount).toBe(1)
    expect(result.manifest.missingImageRefs).toEqual([])

    const entries = readZipStore(result.zipBytes)
    expect(entries.some(e => e.path.startsWith('assets/'))).toBe(false)

    const mediaIndex = JSON.parse(
      new TextDecoder().decode(entries.find(e => e.path === 'media-index.json')!.bytes)
    ) as Array<{ refs: Array<{ memoryItemId: string }> }>
    expect(mediaIndex).toHaveLength(0)

    const backup = JSON.parse(
      new TextDecoder().decode(entries.find(e => e.path === 'backup.json')!.bytes)
    ) as { items: Array<{ id: string; deletedAt: string | null }> }
    expect(backup.items).toHaveLength(1)
    expect(backup.items[0]?.id).toBe(softDeleted.id)
    expect(backup.items[0]?.deletedAt).toBe(softDeleted.deletedAt)

    // 媒体面未遍历墓碑 → 不应向 media repo 查该条
    expect(listRefsByItemMock).not.toHaveBeenCalled()
    expect(getBlobMock).not.toHaveBeenCalled()
  })

  it('软删条目 ready blob 缺失 → 导出不硬失败，missingImageRefs 不含该条', async () => {
    const softDeleted = {
      ...excerpt('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', accountId),
      deletedAt: '2026-02-02T00:00:00.000Z'
    }
    listAllByOwnerIdMock.mockImplementation(async (ownerId: string) => {
      if (ownerId === accountId) return [softDeleted]
      return []
    })
    listRefsByItemMock.mockResolvedValue([
      {
        id: `${accountId}\0${softDeleted.id}\0k1`,
        ownerId: accountId,
        memoryItemId: softDeleted.id,
        refKey: 'k1',
        sourceKind: 'markdown_image',
        sourceUrl: 'https://cdn.example.com/gone.png',
        sourceUrlHash: 'h',
        urlLooksSigned: false,
        alt: '',
        status: 'ready',
        blobSha256: sha,
        failureCode: null,
        firstFrameOnly: false,
        attemptCount: 1,
        lastAttemptAt: '2026-01-01T00:00:00.000Z',
        nextRetryAt: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z'
      }
    ])
    getBlobMock.mockResolvedValue(null)

    const result = await assembleSignOutPreservationZip()
    expect(result.manifest.assetCount).toBe(0)
    expect(result.manifest.missingImageRefs).toEqual([])
    expect(result.manifest.itemCount).toBe(1)

    const entries = readZipStore(result.zipBytes)
    const backup = JSON.parse(
      new TextDecoder().decode(entries.find(e => e.path === 'backup.json')!.bytes)
    ) as { items: Array<{ id: string; deletedAt: string | null }> }
    expect(backup.items[0]?.deletedAt).toBe(softDeleted.deletedAt)
  })
})
