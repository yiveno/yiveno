/**
 * 书签附注 annotation：回填 / 双写投影 / cap（ADR-033 批 C）。
 */

import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { MemoryItemService } from '@/application/memory/memory-item-service'
import {
  BOOKMARK_NOTE_CLIENT_MAX,
  BookmarkNoteLimitError,
  buildBookmarkNoteAnnotationId
} from '@/core/memory/bookmark-note-annotation'
import { normalizeBookmarkNoteUrlKey } from '@/core/memory/bookmark-note-url-key'
import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import {
  backfillBookmarkNoteAnnotationsFromBookmarks,
  bookmarkNoteAnnotationRepository
} from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'

const ownerId = '11111111-1111-4111-8111-111111111111'
const nowIso = '2026-12-16T01:00:00.000Z'
const olderIso = '2026-12-01T01:00:00.000Z'
const newerIso = '2026-12-16T02:00:00.000Z'

const localProfile: LocalProfile = {
  localProfileId: ownerId,
  createdAt: '2026-07-22T05:00:00.000Z',
  schemaVersion: 1
}

describe('bookmark-note-annotation-repository / 双写投影回填', () => {
  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
            if (typeof keys === 'string') {
              return keys === LOCAL_PROFILE_STORAGE_KEY
                ? { [keys]: localProfile }
                : { [keys]: undefined }
            }
            return {}
          }),
          set: vi.fn(async () => undefined),
          remove: vi.fn(async () => undefined)
        }
      }
    })
    for (const database of await indexedDB.databases()) {
      if (database.name) {
        indexedDB.deleteDatabase(database.name)
      }
    }
    await initializeMemoryDatabase()
  })

  it('回填：同 urlKey 冲突取较新；相等取较长；摘录不回填；幂等', async () => {
    const url = 'https://Example.com/path?q=1#frag'
    const { urlKey } = normalizeBookmarkNoteUrlKey(url)
    const a = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: { title: 'A', url },
      clues: { note: 'short' },
      captureEntry: 'popup',
      now: () => olderIso
    })
    const b = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: { title: 'B', url },
      clues: { note: 'longer-note-text' },
      captureEntry: 'popup',
      now: () => olderIso
    })
    const c = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: { title: 'C', url },
      clues: { note: 'newest' },
      captureEntry: 'popup',
      now: () => newerIso
    })
    const excerpt = createTextExcerptMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: {
        selectedText: 'excerpt body text enough',
        sourceUrl: url,
        pageTitle: 'e',
        domain: 'example.com'
      },
      clues: { note: 'excerpt-note-should-not-backfill' },
      captureEntry: 'manual',
      now: () => newerIso
    })
    await memoryItemRepository.putMany([a, b, c, excerpt])

    const listBookmarks = async (id: string) => {
      const items = await memoryItemRepository.listAllByOwnerId(id, { includeDeleted: true })
      return items.map(item => ({
        type: item.type,
        payload: item.type === 'bookmark' ? { url: item.payload.url } : {},
        ...(item.clues.note != null ? { clues: { note: item.clues.note } } : {}),
        updatedAt: item.updatedAt,
        ...(item.deletedAt != null ? { deletedAt: item.deletedAt } : {})
      }))
    }
    const first = await backfillBookmarkNoteAnnotationsFromBookmarks({
      ownerIds: [ownerId],
      listBookmarks
    })
    expect(first.written).toBe(1)
    const row = await bookmarkNoteAnnotationRepository.getByUrlKey(ownerId, urlKey)
    expect(row?.note).toBe('newest')

    const second = await backfillBookmarkNoteAnnotationsFromBookmarks({
      ownerIds: [ownerId],
      listBookmarks
    })
    expect(second.written).toBe(0)
    expect(second.skipped).toBeGreaterThan(0)
  })

  it('存量超 CLIENT_MAX 原样回填；新写超限拒绝不落盘', async () => {
    const url = 'https://example.com/long'
    const { urlKey } = normalizeBookmarkNoteUrlKey(url)
    const longNote = 'x'.repeat(BOOKMARK_NOTE_CLIENT_MAX + 10)
    const item = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: { title: 'Long', url },
      clues: { note: longNote },
      captureEntry: 'popup',
      now: () => nowIso
    })
    await memoryItemRepository.putMany([item])
    await backfillBookmarkNoteAnnotationsFromBookmarks({
      ownerIds: [ownerId],
      listBookmarks: async id => {
        const items = await memoryItemRepository.listAllByOwnerId(id, { includeDeleted: true })
        return items.map(row => ({
          type: row.type,
          payload: row.type === 'bookmark' ? { url: row.payload.url } : {},
          ...(row.clues.note != null ? { clues: { note: row.clues.note } } : {}),
          updatedAt: row.updatedAt
        }))
      }
    })
    const row = await bookmarkNoteAnnotationRepository.getByUrlKey(ownerId, urlKey)
    expect(row?.note?.length).toBe(BOOKMARK_NOTE_CLIENT_MAX + 10)

    const shortItem = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: { title: 'Short', url: 'https://example.com/short' },
      captureEntry: 'popup',
      now: () => nowIso
    })
    await memoryItemRepository.putMany([shortItem])
    const service = new MemoryItemService()
    await expect(
      service.updateNote(shortItem.id, 'y'.repeat(BOOKMARK_NOTE_CLIENT_MAX + 1))
    ).rejects.toBeInstanceOf(BookmarkNoteLimitError)
    const after = await bookmarkNoteAnnotationRepository.getByUrlKey(
      ownerId,
      normalizeBookmarkNoteUrlKey('https://example.com/short').urlKey
    )
    expect(after).toBeNull()
    const reread = await memoryItemRepository.getById(shortItem.id)
    expect(reread?.clues.note).toBeUndefined()
  })

  it('双写投影：同 URL 多书签共享；清附注写墓碑；删书签附注存活；摘录不建 annotation', async () => {
    const url = 'https://example.com/shared'
    const { urlKey } = normalizeBookmarkNoteUrlKey(url)
    const a = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: { title: 'A', url },
      captureEntry: 'popup',
      now: () => nowIso
    })
    const b = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: { title: 'B', url },
      captureEntry: 'popup',
      now: () => nowIso
    })
    const excerpt = createTextExcerptMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: {
        selectedText: 'excerpt selected text body',
        sourceUrl: url,
        pageTitle: 'e',
        domain: 'example.com'
      },
      captureEntry: 'manual',
      now: () => nowIso
    })
    await memoryItemRepository.putMany([a, b, excerpt])

    const service = new MemoryItemService()
    await service.updateNote(a.id, 'shared-note')
    const a2 = await memoryItemRepository.getById(a.id)
    const b2 = await memoryItemRepository.getById(b.id)
    expect(a2?.clues.note).toBe('shared-note')
    expect(b2?.clues.note).toBe('shared-note')
    expect(await bookmarkNoteAnnotationRepository.getByUrlKey(ownerId, urlKey)).toMatchObject({
      note: 'shared-note'
    })

    await service.updateNote(excerpt.id, 'excerpt-only')
    expect(await bookmarkNoteAnnotationRepository.getByUrlKey(ownerId, urlKey)).toMatchObject({
      note: 'shared-note'
    })
    expect((await memoryItemRepository.getById(excerpt.id))?.clues.note).toBe('excerpt-only')

    await service.updateNote(b.id, '')
    const tomb = await bookmarkNoteAnnotationRepository.getByUrlKey(ownerId, urlKey)
    expect(tomb?.deletedAt).toBeTruthy()
    expect((await memoryItemRepository.getById(a.id))?.clues.note).toBeFalsy()
    expect((await memoryItemRepository.getById(b.id))?.clues.note).toBeFalsy()

    await memoryItemRepository.softDelete(a.id)
    await memoryItemRepository.softDelete(b.id)
    const afterDelete = await bookmarkNoteAnnotationRepository.getByUrlKey(ownerId, urlKey)
    expect(afterDelete?.id).toBe(buildBookmarkNoteAnnotationId(ownerId, urlKey))
    expect(afterDelete?.deletedAt).toBeTruthy()
  })
})
