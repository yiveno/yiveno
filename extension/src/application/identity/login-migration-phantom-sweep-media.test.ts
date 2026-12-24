/**
 * P0：sweepPhantomResidualTriggers 遇孤儿仅剩媒体时不得硬清；门闸须 pending。
 * 经 summarizeLoginMigrationForCurrentBinding 主入口 + 真实 fake-indexeddb。
 */
import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

const localProfileId = '11111111-1111-4111-8111-111111111111'
const accountId = '22222222-2222-4222-8222-222222222222'
const orphanId = '33333333-3333-4333-8333-333333333333'
const nowIso = '2026-12-25T00:00:00.000Z'
const ORPHAN_ITEM_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const SHA = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'

const clearResidualProvenanceForOwnersMock = vi.hoisted(() => vi.fn(async () => undefined))
const getResidualProvenanceMapMock = vi.hoisted(() =>
  vi.fn(async () => ({
    [orphanId]: { origin: 'account' as const, since: '2026-08-01T00:00:00.000Z' }
  }))
)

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
    orphanBucketCount: 1,
    orphanActiveCount: 0,
    orphanTotalCount: 0,
    orphanOwnerIds: [orphanId]
  }))
}))

vi.mock('@/infrastructure/identity/residual-provenance-service', () => ({
  getResidualProvenanceMap: getResidualProvenanceMapMock,
  clearAllResidualProvenance: vi.fn(async () => undefined),
  clearResidualProvenanceForOwners: clearResidualProvenanceForOwnersMock,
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
  ensureBookmarkNoteAnnotationBackfill: vi.fn(async () => ({ written: 0, skipped: 0 }))
}))

vi.mock('@/application/memory/note-timeline-service', () => ({
  ensureNoteEntriesBackfill: vi.fn(async () => ({ written: 0, skipped: 0 }))
}))

vi.mock('@/application/memory/bookmark-sync-alignment-cache', () => ({
  invalidateBookmarkSyncAlignmentCache: vi.fn()
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  patchSyncPrefs: vi.fn(async () => undefined),
  getSyncPrefs: vi.fn(async () => ({ chromeBookmarkSyncEnabled: false }))
}))

import {
  resetPhantomResidualSweepForTests,
  summarizeLoginMigrationForCurrentBinding
} from '@/application/identity/login-migration'
import { LOCAL_PROFILE_STORAGE_KEY } from '@/core/identity/local-profile'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import {
  buildMemoryMediaBlobId,
  buildMemoryMediaRefId,
  type MemoryMediaBlobRecord,
  type MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'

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

describe('P0 sweepPhantomResidualTriggers · 孤儿仅媒体', () => {
  beforeEach(async () => {
    resetPhantomResidualSweepForTests()
    resetMemoryDatabaseInitializationForTests()
    clearResidualProvenanceForOwnersMock.mockClear()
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

  it('孤儿桶仅剩媒体：盘点不硬清、provenance 保留、门闸 pending', async () => {
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(orphanId, SHA),
      refs: [makeRef(orphanId, ORPHAN_ITEM_ID)]
    })
    expect((await memoryMediaRepository.countByOwner(orphanId)).refs).toBeGreaterThan(0)

    const summary = await summarizeLoginMigrationForCurrentBinding()

    expect(summary.pending).toBe(true)
    expect(summary.sourceOwnerIds).toContain(orphanId)
    expect((await memoryMediaRepository.countByOwner(orphanId)).refs).toBeGreaterThan(0)
    expect(clearResidualProvenanceForOwnersMock).not.toHaveBeenCalled()
  })
})
