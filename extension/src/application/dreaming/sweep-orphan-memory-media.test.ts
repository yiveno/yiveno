/**
 * P0-1：媒体孤儿扫不得跨 owner 硬清桶；主桶仅在有活条目时扫软删 refs。
 */

import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { sweepOrphanMemoryMedia } from '@/application/dreaming/sweep-orphan-memory-media'
import {
  ACCOUNT_BINDING_STORAGE_KEY,
  LOCAL_PROFILE_STORAGE_KEY
} from '@/core/identity/local-profile'
import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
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

const NOW = '2026-12-20T12:00:00.000Z'
const primaryOwnerId = '11111111-1111-4111-8111-111111111111'
const orphanOwnerId = '22222222-2222-4222-8222-222222222222'
const ITEM_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const SHA_ORPHAN = 'c'.repeat(64)

type StorageMap = Record<string, unknown>

function createChromeStorageMock(initial: StorageMap = {}) {
  const store: StorageMap = { ...initial }
  return {
    storage: {
      local: {
        get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
          if (typeof keys === 'string') {
            return { [keys]: store[keys] }
          }
          if (Array.isArray(keys)) {
            return Object.fromEntries(keys.map(key => [key, store[key]]))
          }
          return { ...store, ...keys }
        }),
        set: vi.fn(async (items: StorageMap) => {
          Object.assign(store, items)
        }),
        remove: vi.fn(async (keys: string | string[]) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            delete store[key]
          }
        })
      }
    }
  }
}

function makeRef(input: {
  owner: string
  itemId: string
  refKey: string
  sha256: string | null
}): MemoryMediaRefRecord {
  return {
    id: buildMemoryMediaRefId(input.owner, input.itemId, input.refKey),
    ownerId: input.owner,
    memoryItemId: input.itemId,
    refKey: input.refKey,
    sourceKind: 'markdown_image',
    sourceUrl: `https://cdn.example/${input.refKey}.png`,
    sourceUrlHash: input.refKey,
    urlLooksSigned: false,
    alt: 'alt',
    status: input.sha256 ? 'ready' : 'pending',
    blobSha256: input.sha256,
    failureCode: null,
    firstFrameOnly: false,
    attemptCount: 0,
    lastAttemptAt: null,
    nextRetryAt: null,
    createdAt: NOW,
    updatedAt: NOW
  }
}

function makeBlob(ownerId: string, sha256: string, byteSize = 32): MemoryMediaBlobRecord {
  const bytes = new ArrayBuffer(byteSize)
  return {
    id: buildMemoryMediaBlobId(ownerId, sha256),
    ownerId,
    sha256,
    mimeType: 'image/webp',
    byteSize,
    width: 16,
    height: 16,
    originalByteSize: byteSize + 10,
    originalMimeType: 'image/png',
    encodedKind: 'webp',
    isAnimated: false,
    hasAlpha: true,
    thumbByteSize: 0,
    thumbWidth: 0,
    thumbHeight: 0,
    thumbMimeType: null,
    createdAt: NOW,
    lastAccessedAt: NOW,
    bytes,
    thumbBytes: null
  }
}

describe('sweepOrphanMemoryMedia · P0-1 data-loss hemostasis', () => {
  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [LOCAL_PROFILE_STORAGE_KEY]: {
          localProfileId: primaryOwnerId,
          createdAt: NOW,
          schemaVersion: 1
        },
        [ACCOUNT_BINDING_STORAGE_KEY]: {
          accountId: primaryOwnerId,
          boundAt: NOW
        }
      })
    )
    for (const database of await indexedDB.databases()) {
      if (database.name) {
        indexedDB.deleteDatabase(database.name)
      }
    }
    await initializeMemoryDatabase()
  })

  it('孤儿桶仅剩媒体、无 memory_items 时每日清扫不整桶硬清', async () => {
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(orphanOwnerId, SHA_ORPHAN, 11),
      refs: [makeRef({ owner: orphanOwnerId, itemId: ITEM_A, refKey: 'ghost', sha256: SHA_ORPHAN })]
    })

    const swept = await sweepOrphanMemoryMedia(primaryOwnerId)
    expect(swept.purgedOwnerBuckets).toBe(0)
    expect(await memoryMediaRepository.countByOwner(orphanOwnerId)).toEqual({
      refs: 1,
      blobs: 1,
      meta: 1
    })
  })

  it('主桶 refs 先落盘、尚无 memory_items 时不硬清', async () => {
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(primaryOwnerId, SHA_ORPHAN, 11),
      refs: [
        makeRef({ owner: primaryOwnerId, itemId: ITEM_A, refKey: 'ahead', sha256: SHA_ORPHAN })
      ]
    })

    const swept = await sweepOrphanMemoryMedia(primaryOwnerId)
    expect(swept.purgedOwnerBuckets).toBe(0)
    expect(swept.deletedRefs).toBe(0)
    expect(await memoryMediaRepository.listRefsByItem(primaryOwnerId, ITEM_A)).toHaveLength(1)
  })

  it('主桶有活条目时仍扫软删条目残留 refs', async () => {
    const live = createTextExcerptMemoryItem({
      ownerId: primaryOwnerId,
      sourceLocalProfileId: primaryOwnerId,
      payload: {
        selectedText: 'live excerpt body for media sweep',
        pageTitle: 'Live',
        sourceUrl: 'https://example.com/live'
      },
      captureEntry: 'popup',
      now: () => NOW
    })
    await memoryItemRepository.putMany([{ ...live, id: ITEM_A, deletedAt: null }])
    await memoryMediaRepository.putRefsMany([
      makeRef({ owner: primaryOwnerId, itemId: ITEM_A, refKey: 'orphan', sha256: null })
    ])
    const softDeletedId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    await memoryItemRepository.putMany([
      {
        ...live,
        id: softDeletedId,
        deletedAt: '2026-12-19T00:00:00.000Z',
        updatedAt: '2026-12-19T00:00:00.000Z'
      }
    ])
    await memoryMediaRepository.putRefsMany([
      makeRef({
        owner: primaryOwnerId,
        itemId: softDeletedId,
        refKey: 'soft',
        sha256: null
      })
    ])

    const swept = await sweepOrphanMemoryMedia(primaryOwnerId)
    expect(swept.deletedRefs).toBeGreaterThan(0)
    const softRefs = await memoryMediaRepository.listRefsByItem(primaryOwnerId, softDeletedId)
    expect(softRefs.every(r => r.deletedAt != null)).toBe(true)
  })
})
