/**
 * 摘录媒体三表：v14→v15 迁移、共享 blob 引用释放、remap/purge、meta 自愈、孤儿清扫。
 */

import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { purgeOwnerLocalData } from '@/application/identity/purge-owner-local-data'
import { remapOwnerBucket } from '@/application/identity/owner-bucket-migration-service'
import { sweepOrphanMemoryMedia } from '@/application/dreaming/sweep-orphan-memory-media'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import {
  MEMORY_DATABASE_NAME,
  MEMORY_DATABASE_VERSION,
  MEMORY_ITEM_STORE,
  MEMORY_MEDIA_BLOB_INDEX_BY_OWNER,
  MEMORY_MEDIA_BLOB_INDEX_BY_OWNER_LAST_ACCESSED,
  MEMORY_MEDIA_BLOB_STORE,
  MEMORY_MEDIA_META_STORE,
  MEMORY_MEDIA_REF_INDEX_BY_OWNER,
  MEMORY_MEDIA_REF_INDEX_BY_OWNER_BLOB,
  MEMORY_MEDIA_REF_INDEX_BY_OWNER_ITEM,
  MEMORY_MEDIA_REF_INDEX_BY_OWNER_STATUS_UPDATED,
  MEMORY_MEDIA_REF_STORE
} from '@/infrastructure/indexeddb/constants'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { upgradeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db-definition'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import {
  buildMemoryMediaBlobId,
  buildMemoryMediaRefId,
  type MemoryMediaBlobRecord,
  type MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'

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

const localProfile: LocalProfile = {
  localProfileId: '11111111-1111-4111-8111-111111111111',
  createdAt: '2026-07-22T05:00:00.000Z',
  schemaVersion: 1
}

const ownerId = localProfile.localProfileId
const otherOwnerId = '22222222-2222-4222-8222-222222222222'
const ITEM_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ITEM_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const SHA_SHARED = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const SHA_OTHER = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'
const NOW = '2026-12-14T10:00:00.000Z'

function openMemoryDbAtVersion(version: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(MEMORY_DATABASE_NAME, version)
    request.onupgradeneeded = event => {
      const database = request.result
      const transaction = request.transaction
      if (!transaction) {
        reject(new Error('upgrade 缺少 transaction'))
        return
      }
      upgradeMemoryDatabase(database, transaction, event.oldVersion, Number(event.newVersion))
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('openMemoryDbAtVersion 失败'))
  })
}

function makeBlob(owner: string, sha256: string, byteSize = 32): MemoryMediaBlobRecord {
  const bytes = new ArrayBuffer(byteSize)
  return {
    id: buildMemoryMediaBlobId(owner, sha256),
    ownerId: owner,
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

function makeRef(input: {
  owner: string
  itemId: string
  refKey: string
  sha256: string | null
  status?: MemoryMediaRefRecord['status']
  updatedAt?: string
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
    status: input.status ?? (input.sha256 ? 'ready' : 'pending'),
    blobSha256: input.sha256,
    failureCode: null,
    firstFrameOnly: false,
    attemptCount: 0,
    lastAttemptAt: null,
    nextRetryAt: null,
    createdAt: NOW,
    updatedAt: input.updatedAt ?? NOW
  }
}

async function seedSharedBlobTwoItems(): Promise<void> {
  await memoryMediaRepository.putBlobWithRefsAtomic({
    blob: makeBlob(ownerId, SHA_SHARED, 40),
    refs: [
      makeRef({ owner: ownerId, itemId: ITEM_A, refKey: 'img-a', sha256: SHA_SHARED }),
      makeRef({ owner: ownerId, itemId: ITEM_B, refKey: 'img-b', sha256: SHA_SHARED })
    ]
  })
}

describe('memory media · v15', () => {
  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [LOCAL_PROFILE_STORAGE_KEY]: localProfile
      })
    )
    for (const database of await indexedDB.databases()) {
      if (database.name) {
        indexedDB.deleteDatabase(database.name)
      }
    }
  })

  it('v14→v15：旧数据完好、三表与索引存在、重复升级幂等', async () => {
    expect(MEMORY_DATABASE_VERSION).toBe(17)
    const v14 = await openMemoryDbAtVersion(14)
    expect(v14.objectStoreNames.contains(MEMORY_MEDIA_BLOB_STORE)).toBe(false)
    expect(v14.objectStoreNames.contains(MEMORY_ITEM_STORE)).toBe(true)
    await new Promise<void>((resolve, reject) => {
      const tx = v14.transaction(MEMORY_ITEM_STORE, 'readwrite')
      const store = tx.objectStore(MEMORY_ITEM_STORE)
      store.put({
        id: ITEM_A,
        ownerId,
        type: 'text_excerpt',
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
        payload: { selectedText: 'keep me' }
      })
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('seed v14 item failed'))
    })
    v14.close()

    const v15 = await openMemoryDbAtVersion(15)
    expect(v15.objectStoreNames.contains(MEMORY_MEDIA_BLOB_STORE)).toBe(true)
    expect(v15.objectStoreNames.contains(MEMORY_MEDIA_REF_STORE)).toBe(true)
    expect(v15.objectStoreNames.contains(MEMORY_MEDIA_META_STORE)).toBe(true)
    const blobStore = v15.transaction(MEMORY_MEDIA_BLOB_STORE).objectStore(MEMORY_MEDIA_BLOB_STORE)
    expect(blobStore.indexNames.contains(MEMORY_MEDIA_BLOB_INDEX_BY_OWNER)).toBe(true)
    expect(blobStore.indexNames.contains(MEMORY_MEDIA_BLOB_INDEX_BY_OWNER_LAST_ACCESSED)).toBe(true)
    const refStore = v15.transaction(MEMORY_MEDIA_REF_STORE).objectStore(MEMORY_MEDIA_REF_STORE)
    expect(refStore.indexNames.contains(MEMORY_MEDIA_REF_INDEX_BY_OWNER)).toBe(true)
    expect(refStore.indexNames.contains(MEMORY_MEDIA_REF_INDEX_BY_OWNER_ITEM)).toBe(true)
    expect(refStore.indexNames.contains(MEMORY_MEDIA_REF_INDEX_BY_OWNER_BLOB)).toBe(true)
    expect(refStore.indexNames.contains(MEMORY_MEDIA_REF_INDEX_BY_OWNER_STATUS_UPDATED)).toBe(true)
    const item = await requestToPromise(
      v15.transaction(MEMORY_ITEM_STORE).objectStore(MEMORY_ITEM_STORE).get(ITEM_A)
    )
    expect(
      (item as { payload?: { selectedText?: string } } | undefined)?.payload?.selectedText
    ).toBe('keep me')
    v15.close()

    // 重复打开当前版本：幂等，不炸
    const again = await openMemoryDbAtVersion(MEMORY_DATABASE_VERSION)
    expect(again.objectStoreNames.contains(MEMORY_MEDIA_BLOB_STORE)).toBe(true)
    again.close()
  })

  it('共享 blob：删一图存、删二图与 meta 归零', async () => {
    await initializeMemoryDatabase()
    await seedSharedBlobTwoItems()
    const meta1 = await memoryMediaRepository.getMeta(ownerId)
    expect(meta1?.blobCount).toBe(1)
    expect(meta1?.totalBytes).toBe(40)

    await memoryMediaRepository.releaseMediaForMemoryItems(ownerId, [ITEM_A])
    expect(await memoryMediaRepository.getBlob(ownerId, SHA_SHARED)).not.toBeNull()
    const aRefs = await memoryMediaRepository.listRefsByItem(ownerId, ITEM_A)
    expect(aRefs).toHaveLength(1)
    expect(aRefs[0]?.deletedAt).toBeTruthy()
    expect(await memoryMediaRepository.listRefsByItem(ownerId, ITEM_B)).toHaveLength(1)
    expect((await memoryMediaRepository.getMeta(ownerId))?.blobCount).toBe(1)

    await memoryMediaRepository.releaseMediaForMemoryItems(ownerId, [ITEM_B])
    await memoryMediaRepository.harvestTombstonedRefs(ownerId, '2099-01-01T00:00:00.000Z')
    expect(await memoryMediaRepository.getBlob(ownerId, SHA_SHARED)).toBeNull()
    expect(await memoryMediaRepository.getMeta(ownerId)).toBeNull()
    expect(await memoryMediaRepository.countByOwner(ownerId)).toEqual({
      refs: 0,
      blobs: 0,
      meta: 0
    })
  })

  it('softDelete 即释放；hardDeleteMany / replaceOwnerItems 联动', async () => {
    await initializeMemoryDatabase()
    const excerpt = createTextExcerptMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: {
        selectedText: 'media soft delete body text enough',
        pageTitle: 'Media',
        sourceUrl: 'https://media.example/a'
      },
      captureEntry: 'popup',
      now: () => NOW
    })
    await memoryItemRepository.putMany([{ ...excerpt, id: ITEM_A }])
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(ownerId, SHA_SHARED, 20),
      refs: [makeRef({ owner: ownerId, itemId: ITEM_A, refKey: 'solo', sha256: SHA_SHARED })]
    })

    await memoryItemRepository.softDelete(ITEM_A)
    const tombstoned = await memoryMediaRepository.listRefsByItem(ownerId, ITEM_A)
    expect(tombstoned).toHaveLength(1)
    expect(tombstoned[0]?.deletedAt).toBeTruthy()
    expect(await memoryMediaRepository.getBlob(ownerId, SHA_SHARED)).not.toBeNull()
    await memoryMediaRepository.harvestTombstonedRefs(ownerId, '2099-01-01T00:00:00.000Z')
    expect(await memoryMediaRepository.getBlob(ownerId, SHA_SHARED)).toBeNull()

    // 重建后 hardDelete
    await memoryItemRepository.putMany([{ ...excerpt, id: ITEM_A, deletedAt: null }])
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(ownerId, SHA_OTHER, 15),
      refs: [makeRef({ owner: ownerId, itemId: ITEM_A, refKey: 'hd', sha256: SHA_OTHER })]
    })
    await memoryItemRepository.hardDeleteMany([ITEM_A])
    await memoryMediaRepository.harvestTombstonedRefs(ownerId, '2099-01-01T00:00:00.000Z')
    expect(await memoryMediaRepository.getBlob(ownerId, SHA_OTHER)).toBeNull()

    // replaceOwnerItems 清空联动（墓碑 → 收割）
    await memoryItemRepository.putMany([{ ...excerpt, id: ITEM_B }])
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(ownerId, SHA_SHARED, 12),
      refs: [makeRef({ owner: ownerId, itemId: ITEM_B, refKey: 'rp', sha256: SHA_SHARED })]
    })
    await memoryItemRepository.replaceOwnerItems(ownerId, [])
    await memoryMediaRepository.harvestTombstonedRefs(ownerId, '2099-01-01T00:00:00.000Z')
    expect(await memoryMediaRepository.countByOwner(ownerId)).toEqual({
      refs: 0,
      blobs: 0,
      meta: 0
    })
  })

  it('remap：迁移后可查、同 hash 合并、源桶清空', async () => {
    await initializeMemoryDatabase()
    const excerpt = createTextExcerptMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: {
        selectedText: 'remap media excerpt body text',
        pageTitle: 'Remap',
        sourceUrl: 'https://media.example/remap'
      },
      captureEntry: 'popup',
      now: () => NOW
    })
    await memoryItemRepository.putMany([{ ...excerpt, id: ITEM_A }])
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(ownerId, SHA_SHARED, 50),
      refs: [makeRef({ owner: ownerId, itemId: ITEM_A, refKey: 'm1', sha256: SHA_SHARED })]
    })
    // 目标已有同 hash
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(otherOwnerId, SHA_SHARED, 50),
      refs: [
        makeRef({
          owner: otherOwnerId,
          itemId: ITEM_B,
          refKey: 'keep',
          sha256: SHA_SHARED,
          updatedAt: '2026-12-14T11:00:00.000Z'
        })
      ]
    })

    const result = await remapOwnerBucket(ownerId, otherOwnerId)
    expect(result.remappedMediaBlobs).toBe(1)
    expect(result.remappedMediaRefs).toBe(1)
    expect(await memoryMediaRepository.countByOwner(ownerId)).toEqual({
      refs: 0,
      blobs: 0,
      meta: 0
    })
    const toCount = await memoryMediaRepository.countByOwner(otherOwnerId)
    expect(toCount.blobs).toBe(1)
    expect(toCount.refs).toBe(2)
    expect(await memoryMediaRepository.listRefsByItem(otherOwnerId, ITEM_A)).toHaveLength(1)
    expect(await memoryMediaRepository.getBlob(otherOwnerId, SHA_SHARED)).not.toBeNull()
  })

  it('purge 后三表该 owner 归零，其他 owner 不受影响', async () => {
    await initializeMemoryDatabase()
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(ownerId, SHA_SHARED, 10),
      refs: [makeRef({ owner: ownerId, itemId: ITEM_A, refKey: 'p1', sha256: SHA_SHARED })]
    })
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(otherOwnerId, SHA_OTHER, 8),
      refs: [makeRef({ owner: otherOwnerId, itemId: ITEM_B, refKey: 'p2', sha256: SHA_OTHER })]
    })

    await purgeOwnerLocalData(ownerId, { clearGlobalPrivacyCaches: false })
    expect(await memoryMediaRepository.countByOwner(ownerId)).toEqual({
      refs: 0,
      blobs: 0,
      meta: 0
    })
    expect(await memoryMediaRepository.countByOwner(otherOwnerId)).toEqual({
      refs: 1,
      blobs: 1,
      meta: 1
    })
  })

  it('备份导入软删行触发释放；孤儿清扫不误删在用图', async () => {
    await initializeMemoryDatabase()
    const excerpt = createTextExcerptMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: {
        selectedText: 'import soft delete media body',
        pageTitle: 'Import',
        sourceUrl: 'https://media.example/import'
      },
      captureEntry: 'popup',
      now: () => NOW
    })
    await memoryItemRepository.putMany([{ ...excerpt, id: ITEM_A }])
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(ownerId, SHA_SHARED, 22),
      refs: [makeRef({ owner: ownerId, itemId: ITEM_A, refKey: 'imp', sha256: SHA_SHARED })]
    })

    // 模拟导入软删行：putMany + release（与 import-local-memory-service 同序）
    const soft = {
      ...excerpt,
      id: ITEM_A,
      deletedAt: '2026-12-14T12:00:00.000Z',
      updatedAt: '2026-12-14T12:00:00.000Z'
    }
    await memoryItemRepository.putMany([soft])
    await memoryMediaRepository.releaseMediaForMemoryItems(ownerId, [ITEM_A])
    const afterRelease = await memoryMediaRepository.listRefsByItem(ownerId, ITEM_A)
    expect(afterRelease.some(r => r.deletedAt != null)).toBe(true)

    // 孤儿清扫：软删条目残留 ref + 在用图并存
    const liveExcerpt = createTextExcerptMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: {
        selectedText: 'live media excerpt body text',
        pageTitle: 'Live',
        sourceUrl: 'https://media.example/live'
      },
      captureEntry: 'popup',
      now: () => NOW
    })
    await memoryItemRepository.putMany([{ ...liveExcerpt, id: ITEM_B, deletedAt: null }])
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(ownerId, SHA_OTHER, 18),
      refs: [makeRef({ owner: ownerId, itemId: ITEM_B, refKey: 'live', sha256: SHA_OTHER })]
    })
    // 手工塞一条孤儿 ref（条目已软删 ITEM_A）
    await memoryMediaRepository.putRefsMany([
      makeRef({ owner: ownerId, itemId: ITEM_A, refKey: 'orphan', sha256: null, status: 'pending' })
    ])
    // 零引用孤立 blob
    await indexedDBManager.withTransaction(
      [MEMORY_MEDIA_BLOB_STORE, MEMORY_MEDIA_META_STORE],
      'readwrite',
      async tx => {
        const orphanBlob = makeBlob(ownerId, SHA_SHARED, 9)
        await requestToPromise(tx.objectStore(MEMORY_MEDIA_BLOB_STORE).put(orphanBlob))
        await requestToPromise(
          tx.objectStore(MEMORY_MEDIA_META_STORE).put({
            ownerId,
            totalBytes: 18 + 9,
            blobCount: 2,
            updatedAt: NOW
          })
        )
      }
    )

    await sweepOrphanMemoryMedia(ownerId)
    const orphanAfterSweep = await memoryMediaRepository.listRefsByItem(ownerId, ITEM_A)
    expect(orphanAfterSweep.some(r => r.refKey === 'orphan' && r.deletedAt != null)).toBe(true)
    expect(await memoryMediaRepository.getBlob(ownerId, SHA_OTHER)).not.toBeNull()
    expect(await memoryMediaRepository.listRefsByItem(ownerId, ITEM_B)).toHaveLength(1)
    const itemARefs = await memoryMediaRepository.listRefsByItem(ownerId, ITEM_A)
    expect(itemARefs.every(r => r.deletedAt != null)).toBe(true)
    await memoryMediaRepository.harvestTombstonedRefs(ownerId, '2099-01-01T00:00:00.000Z')
    expect(await memoryMediaRepository.getBlob(ownerId, SHA_SHARED)).toBeNull()
    expect(await memoryMediaRepository.listRefsByItem(ownerId, ITEM_A)).toHaveLength(0)
  })

  it('meta 自愈：手工改错 totalBytes 后 recount 修正', async () => {
    await initializeMemoryDatabase()
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(ownerId, SHA_SHARED, 33),
      refs: [makeRef({ owner: ownerId, itemId: ITEM_A, refKey: 'meta', sha256: SHA_SHARED })]
    })
    await indexedDBManager.withTransaction(MEMORY_MEDIA_META_STORE, 'readwrite', async tx => {
      await requestToPromise(
        tx.objectStore(MEMORY_MEDIA_META_STORE).put({
          ownerId,
          totalBytes: 9999,
          blobCount: 99,
          updatedAt: NOW
        })
      )
    })
    const healed = await memoryMediaRepository.recountMeta(ownerId)
    expect(healed.totalBytes).toBe(33)
    expect(healed.blobCount).toBe(1)
  })

  it('recountMeta：blobCount=0 时 delete meta 行而非 put 空行', async () => {
    await initializeMemoryDatabase()
    await indexedDBManager.withTransaction(MEMORY_MEDIA_META_STORE, 'readwrite', async tx => {
      await requestToPromise(
        tx.objectStore(MEMORY_MEDIA_META_STORE).put({
          ownerId,
          totalBytes: 0,
          blobCount: 0,
          updatedAt: NOW,
          softQuotaWarnedAt: null
        })
      )
    })
    expect((await memoryMediaRepository.countByOwner(ownerId)).meta).toBe(1)
    const recounted = await memoryMediaRepository.recountMeta(ownerId)
    expect(recounted.blobCount).toBe(0)
    expect(await memoryMediaRepository.getMeta(ownerId)).toBeNull()
    expect((await memoryMediaRepository.countByOwner(ownerId)).meta).toBe(0)
  })

  it('countDistinctReadySha256ForItems：跨桶同 sha 计 1；零引用 blob 不计', async () => {
    await initializeMemoryDatabase()
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(ownerId, SHA_SHARED, 20),
      refs: [makeRef({ owner: ownerId, itemId: ITEM_A, refKey: 'a', sha256: SHA_SHARED })]
    })
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(otherOwnerId, SHA_SHARED, 20),
      refs: [makeRef({ owner: otherOwnerId, itemId: ITEM_B, refKey: 'b', sha256: SHA_SHARED })]
    })
    // 零引用孤儿 blob（同 owner 另一 sha）不计
    await indexedDBManager.withTransaction(MEMORY_MEDIA_BLOB_STORE, 'readwrite', async tx => {
      await requestToPromise(
        tx.objectStore(MEMORY_MEDIA_BLOB_STORE).put(makeBlob(ownerId, SHA_OTHER, 8))
      )
    })

    const count = await memoryMediaRepository.countDistinctReadySha256ForItems([
      { ownerId, id: ITEM_A },
      { ownerId: otherOwnerId, id: ITEM_B }
    ])
    expect(count).toBe(1)
  })

  it('孤儿 owner 媒体桶：无条目时整桶清掉', async () => {
    await initializeMemoryDatabase()
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(otherOwnerId, SHA_OTHER, 7),
      refs: [makeRef({ owner: otherOwnerId, itemId: ITEM_B, refKey: 'ghost', sha256: SHA_OTHER })]
    })
    // otherOwner 无 memory_items
    const swept = await sweepOrphanMemoryMedia(ownerId)
    expect(swept.purgedOwnerBuckets).toBeGreaterThanOrEqual(1)
    expect(await memoryMediaRepository.countByOwner(otherOwnerId)).toEqual({
      refs: 0,
      blobs: 0,
      meta: 0
    })
  })
})
