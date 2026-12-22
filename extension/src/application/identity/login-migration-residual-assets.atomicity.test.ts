/**
 * P0-18：偏好额度错不得孤儿化资产；门闸须覆盖媒体/附注/笔记/embeddings。
 */
import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

const localProfileId = '11111111-1111-4111-8111-111111111111'
const accountId = '22222222-2222-4222-8222-222222222222'
const nowIso = '2026-12-23T04:00:00.000Z'
const EXCERPT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const SHA = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getOrCreateLocalProfile: vi.fn(async () => ({
    localProfileId,
    createdAt: '2026-01-01T00:00:00.000Z',
    schemaVersion: 1
  })),
  getAccountBinding: vi.fn(async () => ({
    accountId,
    boundAt: '2026-01-01T00:00:00.000Z'
  })),
  getCurrentOwnerId: vi.fn(async () => accountId)
}))

vi.mock('@/application/identity/orphan-owner-buckets', () => ({
  summarizeOrphanOwnerBuckets: vi.fn(async () => ({
    orphanBucketCount: 0,
    orphanActiveCount: 0,
    orphanTotalCount: 0,
    orphanOwnerIds: [] as string[]
  }))
}))

vi.mock('@/infrastructure/identity/residual-provenance-service', () => ({
  getResidualProvenanceMap: vi.fn(async () => ({})),
  clearAllResidualProvenance: vi.fn(async () => undefined),
  clearResidualProvenanceForOwners: vi.fn(async () => undefined),
  clearSignOutRemapMarker: vi.fn(async () => undefined),
  getSignOutRemapMarker: vi.fn(async () => null)
}))

vi.mock('@/infrastructure/storage/memory-vault-revision-storage', () => ({
  bumpMemoryVaultRevision: vi.fn(async () => undefined)
}))

vi.mock('@/application/capture/import-chrome-bookmarks-service', () => ({
  resetChromeBookmarkImportAfterLocalClear: vi.fn(async () => undefined)
}))

vi.mock('@/application/memory/ensure-bookmark-note-annotation-backfill', () => ({
  ensureBookmarkNoteAnnotationBackfill: vi.fn(async () => undefined)
}))

vi.mock('@/application/memory/note-timeline-service', () => ({
  ensureNoteEntriesBackfill: vi.fn(async () => undefined)
}))

vi.mock('@/application/memory/bookmark-sync-alignment-cache', () => ({
  invalidateBookmarkSyncAlignmentCache: vi.fn()
}))

import {
  importLoginMigration,
  summarizeLoginMigration
} from '@/application/identity/login-migration'
import { remapOwnerBucket } from '@/application/identity/owner-bucket-migration-service'
import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import { LOCAL_PROFILE_STORAGE_KEY } from '@/core/identity/local-profile'
import { USER_PREFERENCE_TEXT_MAX } from '@/core/preferences/user-preference'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import {
  buildMemoryMediaBlobId,
  buildMemoryMediaRefId,
  type MemoryMediaBlobRecord,
  type MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'
import { buildMemoryNoteId } from '@/core/dreaming/memory-notes-types'
import { memoryNotesRepository } from '@/infrastructure/indexeddb/memory-notes-repository'
import {
  UserPreferenceLimitError,
  userPreferencesRepository
} from '@/infrastructure/indexeddb/user-preferences-repository'

function createChromeStorageMock(initial: Record<string, unknown> = {}) {
  const store: Record<string, unknown> = { ...initial }
  return {
    storage: {
      local: {
        get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
          if (typeof keys === 'string') return { [keys]: store[keys] }
          if (Array.isArray(keys)) return Object.fromEntries(keys.map(k => [k, store[k]]))
          return { ...store, ...keys }
        }),
        set: vi.fn(async (items: Record<string, unknown>) => {
          Object.assign(store, items)
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) delete store[key]
        })
      }
    }
  }
}

function makeBlob(owner: string, sha256: string): MemoryMediaBlobRecord {
  const bytes = new ArrayBuffer(32)
  return {
    id: buildMemoryMediaBlobId(owner, sha256),
    ownerId: owner,
    sha256,
    mimeType: 'image/webp',
    byteSize: 32,
    width: 16,
    height: 16,
    originalByteSize: 42,
    originalMimeType: 'image/png',
    encodedKind: 'webp',
    isAnimated: false,
    hasAlpha: true,
    thumbByteSize: 0,
    thumbWidth: 0,
    thumbHeight: 0,
    thumbMimeType: null,
    createdAt: nowIso,
    lastAccessedAt: nowIso,
    bytes,
    thumbBytes: null
  }
}

function makeRef(owner: string, itemId: string): MemoryMediaRefRecord {
  return {
    id: buildMemoryMediaRefId(owner, itemId, 'img-1'),
    ownerId: owner,
    memoryItemId: itemId,
    refKey: 'img-1',
    sourceKind: 'markdown_image',
    sourceUrl: 'https://cdn.example/img-1.png',
    sourceUrlHash: 'img-1',
    urlLooksSigned: false,
    alt: 'alt',
    status: 'ready',
    blobSha256: SHA,
    failureCode: null,
    firstFrameOnly: false,
    attemptCount: 0,
    lastAttemptAt: null,
    nextRetryAt: null,
    createdAt: nowIso,
    updatedAt: nowIso
  }
}

describe('P0-18 login migration residual atomicity', () => {
  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [LOCAL_PROFILE_STORAGE_KEY]: {
          localProfileId,
          createdAt: '2026-01-01T00:00:00.000Z',
          schemaVersion: 1
        }
      })
    )
    for (const database of await indexedDB.databases()) {
      if (database.name) indexedDB.deleteDatabase(database.name)
    }
    await initializeMemoryDatabase()
  })

  it('偏好超限失败后门闸仍 pending；修限额后重试资产 100% 归位', async () => {
    const excerpt = createTextExcerptMemoryItem({
      ownerId: localProfileId,
      sourceLocalProfileId: localProfileId,
      payload: {
        selectedText: 'saved excerpt for p0-18 residual gate',
        pageTitle: 'P0-18',
        sourceUrl: 'https://example.com/p0-18'
      },
      captureEntry: 'popup',
      now: () => nowIso
    })
    await memoryItemRepository.putMany([{ ...excerpt, id: EXCERPT_ID }])
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(localProfileId, SHA),
      refs: [makeRef(localProfileId, EXCERPT_ID)]
    })
    const noteWritten = await memoryNotesRepository.putNoteRecord({
      id: buildMemoryNoteId(localProfileId, EXCERPT_ID, 0),
      ownerId: localProfileId,
      sourceMemoryItemId: EXCERPT_ID,
      sourceType: 'text_excerpt',
      text: 'note residual for p0-18 gate retry path',
      sourceQuote: 'saved excerpt',
      topicAnchor: [],
      dreamRunId: 'dream_p018',
      version: 1,
      schemaVersion: 1,
      sourceUpdatedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso
    })
    expect(noteWritten).not.toBeNull()

    const half = Math.floor(USER_PREFERENCE_TEXT_MAX / 2) + 10
    const localPrefId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    const accountPrefId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    await userPreferencesRepository.put({
      id: localPrefId,
      ownerId: localProfileId,
      kind: 'statement',
      text: 'L'.repeat(half),
      source: 'manual',
      createdAt: nowIso,
      updatedAt: nowIso
    })
    await userPreferencesRepository.put({
      id: accountPrefId,
      ownerId: accountId,
      kind: 'statement',
      text: 'R'.repeat(half),
      source: 'manual',
      createdAt: nowIso,
      updatedAt: nowIso
    })

    await expect(remapOwnerBucket(localProfileId, accountId)).rejects.toBeInstanceOf(
      UserPreferenceLimitError
    )

    const localItems = await memoryItemRepository.listAllByOwnerId(localProfileId, {
      includeDeleted: true
    })
    expect(localItems).toHaveLength(1)
    expect((await memoryMediaRepository.countByOwner(localProfileId)).refs).toBeGreaterThan(0)
    expect(await memoryNotesRepository.countByOwner(localProfileId)).toBe(1)

    const summary = await summarizeLoginMigration(accountId)
    expect(summary.pending).toBe(true)
    expect(summary.sourceOwnerIds).toContain(localProfileId)

    await userPreferencesRepository.clearByOwner(accountId)
    await userPreferencesRepository.put({
      id: accountPrefId,
      ownerId: accountId,
      kind: 'statement',
      text: 'short',
      source: 'manual',
      createdAt: nowIso,
      updatedAt: nowIso
    })

    const imported = await importLoginMigration(accountId)
    expect(imported.importedExcerpts).toBe(1)

    expect(
      await memoryItemRepository.listAllByOwnerId(localProfileId, { includeDeleted: true })
    ).toHaveLength(0)
    expect(
      (await memoryItemRepository.listAllByOwnerId(accountId, { includeDeleted: true })).length
    ).toBeGreaterThan(0)
    expect((await memoryMediaRepository.countByOwner(accountId)).refs).toBeGreaterThan(0)
    expect(await memoryNotesRepository.countByOwner(accountId)).toBe(1)
    expect((await memoryMediaRepository.countByOwner(localProfileId)).refs).toBe(0)
    expect(await memoryNotesRepository.countByOwner(localProfileId)).toBe(0)

    const after = await summarizeLoginMigration(accountId)
    expect(after.pending).toBe(false)
  })

  it('仅媒体残留（无摘录）仍 pending', async () => {
    const orphanItemId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(localProfileId, SHA),
      refs: [makeRef(localProfileId, orphanItemId)]
    })
    const summary = await summarizeLoginMigration(accountId)
    expect(summary.pending).toBe(true)
    expect(summary.sourceOwnerIds).toContain(localProfileId)
  })
})
