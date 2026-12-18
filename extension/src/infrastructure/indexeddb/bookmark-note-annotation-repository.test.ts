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

  it('回填：同 urlKey 冲突取较新；摘录不回填；已有不覆盖；幂等', async () => {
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
    await memoryItemRepository.putMany([a, c, excerpt])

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

  it('P2-1：相等 updatedAt 两候选取较长（集成层）', async () => {
    const url = 'https://example.com/equal-ts'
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
    await memoryItemRepository.putMany([a, b])
    await backfillBookmarkNoteAnnotationsFromBookmarks({
      ownerIds: [ownerId],
      listBookmarks: async id => {
        const items = await memoryItemRepository.listAllByOwnerId(id, { includeDeleted: true })
        return items.map(item => ({
          type: item.type,
          payload: item.type === 'bookmark' ? { url: item.payload.url } : {},
          ...(item.clues.note != null ? { clues: { note: item.clues.note } } : {}),
          updatedAt: item.updatedAt
        }))
      }
    })
    const row = await bookmarkNoteAnnotationRepository.getByUrlKey(ownerId, urlKey)
    expect(row?.note).toBe('longer-note-text')
  })

  it('P0-2：已有 annotation/墓碑不因书签较新 updatedAt 覆盖；软删书签不回填', async () => {
    const url = 'https://example.com/no-overwrite'
    const { urlKey } = normalizeBookmarkNoteUrlKey(url)
    await bookmarkNoteAnnotationRepository.upsertAliveNote({
      ownerId,
      url,
      note: 'kept-annotation',
      updatedAt: olderIso,
      enforceClientMax: false
    })
    const item = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: { title: 'T', url },
      clues: { note: 'bookmark-old-note' },
      captureEntry: 'popup',
      now: () => newerIso
    })
    await memoryItemRepository.putMany([item])
    const listBookmarks = async (id: string) => {
      const items = await memoryItemRepository.listAllByOwnerId(id, { includeDeleted: true })
      return items.map(row => ({
        type: row.type,
        payload: row.type === 'bookmark' ? { url: row.payload.url } : {},
        ...(row.clues.note != null ? { clues: { note: row.clues.note } } : {}),
        updatedAt: row.updatedAt,
        ...(row.deletedAt != null ? { deletedAt: row.deletedAt } : {})
      }))
    }
    const r1 = await backfillBookmarkNoteAnnotationsFromBookmarks({
      ownerIds: [ownerId],
      listBookmarks
    })
    expect(r1.written).toBe(0)
    expect((await bookmarkNoteAnnotationRepository.getByUrlKey(ownerId, urlKey))?.note).toBe(
      'kept-annotation'
    )

    await bookmarkNoteAnnotationRepository.writeTombstone({
      ownerId,
      url,
      updatedAt: olderIso
    })
    const r2 = await backfillBookmarkNoteAnnotationsFromBookmarks({
      ownerIds: [ownerId],
      listBookmarks
    })
    expect(r2.written).toBe(0)
    expect(
      (await bookmarkNoteAnnotationRepository.getByUrlKey(ownerId, urlKey))?.deletedAt
    ).toBeTruthy()

    // 软删书签：existing==null 也不回填
    await bookmarkNoteAnnotationRepository.hardDeleteById(
      buildBookmarkNoteAnnotationId(ownerId, urlKey)
    )
    await memoryItemRepository.softDelete(item.id)
    const soft = await memoryItemRepository.getById(item.id, ownerId, { includeDeleted: true })
    expect(soft?.deletedAt).toBeTruthy()
    const r3 = await backfillBookmarkNoteAnnotationsFromBookmarks({
      ownerIds: [ownerId],
      listBookmarks
    })
    expect(r3.written).toBe(0)
    expect(await bookmarkNoteAnnotationRepository.getByUrlKey(ownerId, urlKey)).toBeNull()

    // existing==null 且存活书签 → 仍回填
    const live = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: { title: 'Live', url: 'https://example.com/live-backfill' },
      clues: { note: 'fresh-stock' },
      captureEntry: 'popup',
      now: () => nowIso
    })
    await memoryItemRepository.putMany([live])
    const r4 = await backfillBookmarkNoteAnnotationsFromBookmarks({
      ownerIds: [ownerId],
      listBookmarks
    })
    expect(r4.written).toBe(1)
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

  it('双写投影：同 URL 多书签共享；清附注写墓碑；摘录不建 annotation', async () => {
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

    // 空串 UPDATE_MEMORY_NOTE 已退役；清附注走节点删除 → 投影墓碑
    const entries = await service.listNoteEntries(b.id)
    expect(entries?.length).toBeGreaterThan(0)
    const latest = entries![0]!
    await service.deleteNoteEntryForItem({ memoryItemId: b.id, noteEntryId: latest.id })
    const tomb = await bookmarkNoteAnnotationRepository.getByUrlKey(ownerId, urlKey)
    expect(tomb?.deletedAt).toBeTruthy()
    expect((await memoryItemRepository.getById(a.id))?.clues.note).toBeFalsy()
    expect((await memoryItemRepository.getById(b.id))?.clues.note).toBeFalsy()
  })

  it('回填新行带 backfillPendingPush；existing 不覆盖不补标记；编辑/墓碑无标记', async () => {
    const url = 'https://example.com/pending-flag'
    const { urlKey } = normalizeBookmarkNoteUrlKey(url)
    const item = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: { title: 'P', url },
      clues: { note: 'from-bookmark' },
      captureEntry: 'popup',
      now: () => olderIso
    })
    await memoryItemRepository.putMany([item])
    const listBookmarks = async (id: string) => {
      const items = await memoryItemRepository.listAllByOwnerId(id, { includeDeleted: true })
      return items.map(row => ({
        type: row.type,
        payload: row.type === 'bookmark' ? { url: row.payload.url } : {},
        ...(row.clues.note != null ? { clues: { note: row.clues.note } } : {}),
        updatedAt: row.updatedAt,
        ...(row.deletedAt != null ? { deletedAt: row.deletedAt } : {})
      }))
    }
    const first = await backfillBookmarkNoteAnnotationsFromBookmarks({
      ownerIds: [ownerId],
      listBookmarks
    })
    expect(first.written).toBe(1)
    const afterBackfill = await bookmarkNoteAnnotationRepository.getByUrlKey(ownerId, urlKey)
    expect(afterBackfill?.backfillPendingPush).toBe(true)
    expect(await bookmarkNoteAnnotationRepository.hasBackfillPendingPush(ownerId)).toBe(true)

    const second = await backfillBookmarkNoteAnnotationsFromBookmarks({
      ownerIds: [ownerId],
      listBookmarks
    })
    expect(second.written).toBe(0)
    expect(
      (await bookmarkNoteAnnotationRepository.getByUrlKey(ownerId, urlKey))?.backfillPendingPush
    ).toBe(true)

    const edited = await bookmarkNoteAnnotationRepository.upsertAliveNote({
      ownerId,
      url,
      note: 'edited-note',
      updatedAt: newerIso
    })
    expect(edited.backfillPendingPush).toBeUndefined()
    expect(Object.prototype.hasOwnProperty.call(edited, 'backfillPendingPush')).toBe(false)

    const tomb = await bookmarkNoteAnnotationRepository.writeTombstone({
      ownerId,
      url,
      updatedAt: nowIso
    })
    expect(tomb.backfillPendingPush).toBeUndefined()
    expect(Object.prototype.hasOwnProperty.call(tomb, 'backfillPendingPush')).toBe(false)
  })

  it('remapOwnerId 后 backfillPendingPush 随行迁移', async () => {
    const toOwnerId = '22222222-2222-4222-8222-222222222222'
    const url = 'https://example.com/remap-flag'
    const { urlKey } = normalizeBookmarkNoteUrlKey(url)
    await bookmarkNoteAnnotationRepository.upsertAliveNote({
      ownerId,
      url,
      note: 'migrate-me',
      updatedAt: olderIso,
      enforceClientMax: false,
      backfillPendingPush: true
    })
    const remapped = await bookmarkNoteAnnotationRepository.remapOwnerId(ownerId, toOwnerId)
    expect(remapped).toBe(1)
    expect(await bookmarkNoteAnnotationRepository.getByUrlKey(ownerId, urlKey)).toBeNull()
    const migrated = await bookmarkNoteAnnotationRepository.getByUrlKey(toOwnerId, urlKey)
    expect(migrated?.backfillPendingPush).toBe(true)
    expect(migrated?.note).toBe('migrate-me')
  })

  it('P2-1：存活附注删书签后仍存活、不产墓碑', async () => {
    const url = 'https://example.com/survive-delete'
    const { urlKey } = normalizeBookmarkNoteUrlKey(url)
    const a = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: { title: 'A', url },
      captureEntry: 'popup',
      now: () => nowIso
    })
    await memoryItemRepository.putMany([a])
    const service = new MemoryItemService()
    await service.updateNote(a.id, 'alive-note')
    await memoryItemRepository.softDelete(a.id)
    const after = await bookmarkNoteAnnotationRepository.getByUrlKey(ownerId, urlKey)
    expect(after?.note).toBe('alive-note')
    expect(after?.deletedAt).toBeUndefined()
    expect(after?.id).toBe(buildBookmarkNoteAnnotationId(ownerId, urlKey))
  })
})
