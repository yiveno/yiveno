import 'fake-indexeddb/auto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { memoryItemService } from '@/application/memory/memory-item-service'
import { handleDeleteMemoryItemsBatch } from '@/background/handlers/memory-handler'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import {
  MEMORY_MEDIA_REF_STORE,
  MEMORY_REGION_PREVIEW_STORE
} from '@/infrastructure/indexeddb/constants'
import { keywordIndexRepository } from '@/infrastructure/indexeddb/keyword-index-repository'
import { indexedDBManager } from '@/infrastructure/indexeddb/manager'
import { resetMemoryDatabaseInitializationForTests } from '@/infrastructure/indexeddb/memory-db'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import {
  buildMemoryMediaBlobId,
  buildMemoryMediaRefId,
  type MemoryMediaBlobRecord,
  type MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'
import { regionPreviewRepository } from '@/infrastructure/indexeddb/region-preview-repository'
import { readChromeBookmarkDeleteTombstoneIds } from '@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage'

type StorageMap = Record<string, unknown>

function createChromeStorageMock(initial: StorageMap = {}) {
  const store: StorageMap = { ...initial }
  const local = {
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
  return { storage: { local }, store }
}

const OWNER_ID = '11111111-1111-4111-8111-111111111111'
const BASE_ARTICLE_URL = 'https://example.com/article'
const BASE_BOOKMARK_URL = 'https://bookmark.example.com'

const localProfile: LocalProfile = {
  localProfileId: OWNER_ID,
  createdAt: '2026-07-22T05:00:00.000Z',
  schemaVersion: 1
}

function buildParsedClue(raw: string) {
  return parseRecallClue(raw)
}

async function resetDb() {
  resetMemoryDatabaseInitializationForTests()
  for (const database of await indexedDB.databases()) {
    if (database.name) {
      indexedDB.deleteDatabase(database.name)
    }
  }
}

describe('memory-item-repository softDeleteMany & single-delete fast path', () => {
  beforeEach(async () => {
    await resetDb()
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [LOCAL_PROFILE_STORAGE_KEY]: localProfile
      })
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('小批软删（<=500）走 applyItemTokenDiffs 一把清，不 markDirty，列表与 Recall 均排除已删条目', async () => {
    const items = Array.from({ length: 12 }, (_, idx) =>
      createTextExcerptMemoryItem({
        ownerId: OWNER_ID,
        sourceLocalProfileId: OWNER_ID,
        payload: {
          selectedText: `alpha${idx} quantum distributed consensus architecture note`,
          sourceUrl: BASE_ARTICLE_URL,
          pageTitle: `SmallBatch-${idx}`
        },
        now: () => new Date(Date.UTC(2026, 6, 1, 0, 0, idx)).toISOString()
      })
    )
    await memoryItemRepository.putMany(items)
    await keywordIndexRepository.ensureReadyForOwner(OWNER_ID)

    const markDirtySpy = vi.spyOn(keywordIndexRepository, 'markDirty')
    const applyDiffsSpy = vi.spyOn(keywordIndexRepository, 'applyItemTokenDiffs')

    const toDelete = items.slice(0, 8).map(item => item.id)
    const kept = items.slice(8)

    const result = await memoryItemRepository.softDeleteMany(toDelete, {
      deleteRegionPreviews: true
    })

    expect(result.deletedIds.sort()).toEqual([...toDelete].sort())
    expect(result.notFoundIds).toEqual([])
    expect(result.failedIds).toEqual([])
    expect(result.newlyDeletedCount).toBe(8)
    expect(result.hasDeletedExcerpt).toBe(true)
    expect(applyDiffsSpy).toHaveBeenCalledTimes(1)
    expect(markDirtySpy).not.toHaveBeenCalled()

    // 列表不出现已删条目
    const active = await memoryItemRepository.listAllActiveByOwner()
    expect(active.map(item => item.id).sort()).toEqual(kept.map(item => item.id).sort())

    // Recall 不出现已删条目，未删条目仍可检索
    const deletedRecall = await memoryItemService.listForKeywordRecall({
      rawClue: 'alpha0',
      parsed: buildParsedClue('alpha0')
    })
    expect(deletedRecall.items.some(item => toDelete.includes(item.id))).toBe(false)

    const keptRecall = await memoryItemService.listForKeywordRecall({
      rawClue: 'alpha9',
      parsed: buildParsedClue('alpha9')
    })
    expect(keptRecall.items.map(item => item.id)).toContain(kept[1]!.id)
  })

  it('无媒体与无框选裁剪时不开 memory_media_refs / memory_region_previews readwrite 事务', async () => {
    const items = Array.from({ length: 5 }, (_, idx) =>
      createTextExcerptMemoryItem({
        ownerId: OWNER_ID,
        sourceLocalProfileId: OWNER_ID,
        payload: {
          selectedText: `nomedia item ${idx}`,
          sourceUrl: BASE_ARTICLE_URL,
          pageTitle: `NoMedia-${idx}`
        }
      })
    )
    await memoryItemRepository.putMany(items)

    const txSpy = vi.spyOn(indexedDBManager, 'withTransaction')
    await memoryItemRepository.softDeleteMany(
      items.map(item => item.id),
      { deleteRegionPreviews: true }
    )

    const rwMediaOrRegion = txSpy.mock.calls.filter(([stores, mode]) => {
      if (mode !== 'readwrite') return false
      const list = Array.isArray(stores) ? stores : [stores]
      return list.includes(MEMORY_MEDIA_REF_STORE) || list.includes(MEMORY_REGION_PREVIEW_STORE)
    })
    expect(rwMediaOrRegion).toHaveLength(0)
  })

  it('有媒体引用与框选裁剪时整批释放：共享 blob 仅引用归零才物理删，region_previews 批量清', async () => {
    const items = Array.from({ length: 3 }, (_, idx) =>
      createTextExcerptMemoryItem({
        ownerId: OWNER_ID,
        sourceLocalProfileId: OWNER_ID,
        payload: {
          selectedText: `media item ${idx}`,
          sourceUrl: BASE_ARTICLE_URL,
          pageTitle: `Media-${idx}`
        }
      })
    )
    await memoryItemRepository.putMany(items)

    const now = '2026-07-22T06:00:00.000Z'
    const sharedHash = 'a'.repeat(64)
    const uniqueHash = 'b'.repeat(64)
    const makeBlob = (sha256: string, byteSize = 32): MemoryMediaBlobRecord => ({
      id: buildMemoryMediaBlobId(OWNER_ID, sha256),
      ownerId: OWNER_ID,
      sha256,
      mimeType: 'image/webp',
      byteSize,
      width: 16,
      height: 16,
      originalByteSize: byteSize + 8,
      originalMimeType: 'image/png',
      encodedKind: 'webp',
      isAnimated: false,
      hasAlpha: true,
      thumbByteSize: 0,
      thumbWidth: 0,
      thumbHeight: 0,
      thumbMimeType: null,
      createdAt: now,
      lastAccessedAt: now,
      bytes: new ArrayBuffer(byteSize),
      thumbBytes: null
    })
    const makeRef = (
      memoryItemId: string,
      refKey: string,
      sha256: string
    ): MemoryMediaRefRecord => ({
      id: buildMemoryMediaRefId(OWNER_ID, memoryItemId, refKey),
      ownerId: OWNER_ID,
      memoryItemId,
      refKey,
      sourceKind: 'markdown_image',
      sourceUrl: BASE_ARTICLE_URL,
      sourceUrlHash: refKey,
      urlLooksSigned: false,
      alt: 'alt',
      status: 'ready',
      blobSha256: sha256,
      failureCode: null,
      firstFrameOnly: false,
      attemptCount: 1,
      lastAttemptAt: now,
      nextRetryAt: null,
      createdAt: now,
      updatedAt: now
    })

    // items[0] 和 items[2] 共享 sharedHash；items[0] 独享 uniqueHash
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(sharedHash, 40),
      refs: [
        makeRef(items[0]!.id, 'shared-0', sharedHash),
        makeRef(items[2]!.id, 'shared-2', sharedHash)
      ]
    })
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob: makeBlob(uniqueHash, 24),
      refs: [makeRef(items[0]!.id, 'unique-0', uniqueHash)]
    })

    // items[0] 与 items[1] 有框选裁剪
    for (const item of [items[0]!, items[1]!]) {
      await regionPreviewRepository.put({
        id: item.id,
        ownerId: OWNER_ID,
        memoryItemId: item.id,
        bytes: new Uint8Array([9, 8, 7]).buffer,
        mimeType: 'image/jpeg',
        byteSize: 3,
        width: 100,
        height: 60,
        capturedAt: now,
        rectCss: { x: 0, y: 0, width: 100, height: 60 },
        viewport: { width: 800, height: 600 },
        devicePixelRatio: 1
      })
    }

    // 批量删除 items[0] 与 items[1]，保留 items[2]
    const result = await memoryItemRepository.softDeleteMany([items[0]!.id, items[1]!.id], {
      deleteRegionPreviews: true
    })
    expect(result.newlyDeletedCount).toBe(2)

    // items[0] 的 refs 均已墓碑，items[2] 的共享 ref 仍存活
    const item0Refs = await memoryMediaRepository.listRefsByItem(OWNER_ID, items[0]!.id)
    expect(item0Refs).toHaveLength(2)
    expect(item0Refs.every(ref => ref.deletedAt != null)).toBe(true)
    const item2Refs = await memoryMediaRepository.listRefsByItem(OWNER_ID, items[2]!.id)
    expect(item2Refs).toHaveLength(1)
    expect(item2Refs[0]?.deletedAt).toBeNull()

    // 收割已墓碑 refs 后：uniqueHash 物理删，sharedHash 仍被 items[2] 持有故保留
    await memoryMediaRepository.harvestTombstonedRefs(OWNER_ID, '2099-01-01T00:00:00.000Z')
    expect(await memoryMediaRepository.getBlob(OWNER_ID, uniqueHash)).toBeNull()
    expect(await memoryMediaRepository.getBlob(OWNER_ID, sharedHash)).not.toBeNull()

    // region_previews 已批量清空
    expect(await regionPreviewRepository.getByMemoryItemId(OWNER_ID, items[0]!.id)).toBeNull()
    expect(await regionPreviewRepository.getByMemoryItemId(OWNER_ID, items[1]!.id)).toBeNull()
  })

  it('批量软删书签：单次 storage RMW 写墓碑且防止 upsertBookmarkFromChrome 复活', async () => {
    const bookmarks = Array.from({ length: 4 }, (_, idx) =>
      createBookmarkMemoryItem({
        ownerId: OWNER_ID,
        sourceLocalProfileId: OWNER_ID,
        payload: {
          title: `Bookmark ${idx}`,
          url: BASE_BOOKMARK_URL,
          chromeBookmarkId: `chrome-batch-${idx}`
        }
      })
    )
    await memoryItemRepository.putMany(bookmarks)
    vi.mocked(chrome.storage.local.set).mockClear()

    const result = await memoryItemRepository.softDeleteMany(
      bookmarks.map(b => b.id),
      { writeBookmarkTombstones: true }
    )
    expect(result.newlyDeletedCount).toBe(4)
    expect(result.hasDeletedBookmark).toBe(true)

    // 仅 1 次 chrome.storage.local.set（批量 RMW）
    expect(chrome.storage.local.set).toHaveBeenCalledTimes(1)
    const tombstones = await readChromeBookmarkDeleteTombstoneIds(OWNER_ID)
    for (let idx = 0; idx < 4; idx += 1) {
      expect(tombstones.has(`chrome-batch-${idx}`)).toBe(true)
    }

    // 墓碑阻止复活
    const skipped = await memoryItemRepository.upsertBookmarkFromChrome({
      payload: {
        title: 'Should not revive',
        url: BASE_BOOKMARK_URL,
        chromeBookmarkId: 'chrome-batch-0'
      },
      captureEntry: 'sync'
    })
    expect(skipped.wrote).toBe(false)
    expect(skipped.item.deletedAt).toBeTruthy()
  })

  it('单条 softDelete 透传 existing 收口重复 getById 读取', async () => {
    const { item } = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'single delete existing passthrough',
        sourceUrl: BASE_ARTICLE_URL,
        pageTitle: 'Single'
      }
    })
    const getByIdSpy = vi.spyOn(memoryItemRepository, 'getById')
    const deleted = await memoryItemRepository.softDelete(item.id, { existing: item })
    expect(deleted?.deletedAt).toBeTruthy()
    expect(getByIdSpy).not.toHaveBeenCalled()
  })

  it('2000 条批量软删压测：总耗时与 IDB 事务数对比旧逐条路径，且倒排重建后搜索准确', async () => {
    const TOTAL = 2000
    const KEEP_COUNT = 10
    const items = Array.from({ length: TOTAL + KEEP_COUNT }, (_, idx) =>
      createTextExcerptMemoryItem({
        ownerId: OWNER_ID,
        sourceLocalProfileId: OWNER_ID,
        payload: {
          selectedText: `benchitem${idx} distributed storage indexeddb transaction performance tuning highlight`,
          sourceUrl: BASE_ARTICLE_URL,
          pageTitle: `Bench Highlight ${idx}`
        },
        now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, idx)).toISOString()
      })
    )
    await memoryItemRepository.putMany(items)
    await keywordIndexRepository.ensureReadyForOwner(OWNER_ID)

    const deleteIds = items.slice(0, TOTAL).map(item => item.id)
    const keptItems = items.slice(TOTAL)

    const markDirtySpy = vi.spyOn(keywordIndexRepository, 'markDirty')
    const txSpy = vi.spyOn(indexedDBManager, 'withTransaction')

    const batchStart = performance.now()
    const batchResult = await memoryItemRepository.softDeleteMany(deleteIds, {
      deleteRegionPreviews: true
    })
    const batchMs = performance.now() - batchStart
    const batchTxCount = txSpy.mock.calls.length

    expect(batchResult.newlyDeletedCount).toBe(TOTAL)
    expect(batchResult.failedIds).toEqual([])
    expect(markDirtySpy).toHaveBeenCalledWith(OWNER_ID)
    // 2000 条 / 200 = 10 个 memory_items 事务 + 1 次只读探测 + 1 次 markDirty = 12 个事务
    expect(batchTxCount).toBeLessThanOrEqual(20)

    // 列表仅剩未删的 10 条
    const remaining = await memoryItemRepository.listAllActiveByOwner()
    expect(remaining).toHaveLength(KEEP_COUNT)
    expect(remaining.map(item => item.id).sort()).toEqual(keptItems.map(item => item.id).sort())

    // 倒排重建后搜索准确：已删不命中，保留命中
    const deletedLookup = await keywordIndexRepository.lookupCandidateIdsByTokens(
      ['benchitem0'],
      OWNER_ID
    )
    expect(deletedLookup?.rebuilt).toBe(true)
    expect(deletedLookup?.ids).toEqual([])

    const keptLookup = await keywordIndexRepository.lookupCandidateIdsByTokens(
      [`benchitem${TOTAL}`],
      OWNER_ID
    )
    expect(keptLookup?.ids).toEqual([keptItems[0]!.id])

    // 对比旧路径：在干净库上抽样 100 条逐条 softDelete，按线性推算 2000 条
    txSpy.mockRestore()
    markDirtySpy.mockRestore()
    await resetDb()
    const SAMPLE = 100
    const sampleItems = Array.from({ length: SAMPLE }, (_, idx) =>
      createTextExcerptMemoryItem({
        ownerId: OWNER_ID,
        sourceLocalProfileId: OWNER_ID,
        payload: {
          selectedText: `legacyitem${idx} distributed storage indexeddb transaction performance tuning highlight`,
          sourceUrl: BASE_ARTICLE_URL,
          pageTitle: `Legacy Highlight ${idx}`
        },
        now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, idx)).toISOString()
      })
    )
    await memoryItemRepository.putMany(sampleItems)
    await keywordIndexRepository.ensureReadyForOwner(OWNER_ID)

    const legacyTxSpy = vi.spyOn(indexedDBManager, 'withTransaction')
    const legacyStart = performance.now()
    for (const item of sampleItems) {
      await memoryItemRepository.softDelete(item.id)
    }
    const legacySampleMs = performance.now() - legacyStart
    const legacySampleTxCount = legacyTxSpy.mock.calls.length
    const scale = TOTAL / SAMPLE
    const projectedLegacyMs = legacySampleMs * scale
    const projectedLegacyTxCount = legacySampleTxCount * scale

    console.info(
      `[BENCH 2000 softDelete] batch=${batchMs.toFixed(1)}ms (${batchTxCount} IDB txns) vs legacy_projected=${projectedLegacyMs.toFixed(1)}ms (${projectedLegacyTxCount} IDB txns; sample=${SAMPLE} took ${legacySampleMs.toFixed(1)}ms / ${legacySampleTxCount} txns)`
    )

    expect(batchTxCount).toBeLessThan(projectedLegacyTxCount / 50)
  }, 30_000)

  it('真机等价回归：303 条含书签/媒体/框选预览混合经 handleDeleteMemoryItemsBatch 批删全成功', async () => {
    const BOOKMARK_COUNT = 100
    const MEDIA_EXCERPT_COUNT = 100
    const REGION_EXCERPT_COUNT = 103
    const TOTAL = BOOKMARK_COUNT + MEDIA_EXCERPT_COUNT + REGION_EXCERPT_COUNT
    const now = '2027-01-02T03:00:00.000Z'

    const bookmarks = Array.from({ length: BOOKMARK_COUNT }, (_, idx) =>
      createBookmarkMemoryItem({
        ownerId: OWNER_ID,
        sourceLocalProfileId: OWNER_ID,
        payload: {
          title: `RealDevice Bookmark ${idx}`,
          url: `${BASE_BOOKMARK_URL}/${idx}`,
          chromeBookmarkId: `real-bm-${idx}`
        },
        now: () => now
      })
    )
    const mediaExcerpts = Array.from({ length: MEDIA_EXCERPT_COUNT }, (_, idx) =>
      createTextExcerptMemoryItem({
        ownerId: OWNER_ID,
        sourceLocalProfileId: OWNER_ID,
        payload: {
          selectedText: `realmedia${idx} mixed batch delete excerpt with image`,
          sourceUrl: BASE_ARTICLE_URL,
          pageTitle: `RealMedia ${idx}`
        },
        now: () => now
      })
    )
    const regionExcerpts = Array.from({ length: REGION_EXCERPT_COUNT }, (_, idx) =>
      createTextExcerptMemoryItem({
        ownerId: OWNER_ID,
        sourceLocalProfileId: OWNER_ID,
        payload: {
          selectedText: `realregion${idx} mixed batch delete excerpt with crop`,
          sourceUrl: BASE_ARTICLE_URL,
          pageTitle: `RealRegion ${idx}`
        },
        now: () => now
      })
    )
    const allItems = [...bookmarks, ...mediaExcerpts, ...regionExcerpts]
    expect(allItems).toHaveLength(303)
    await memoryItemRepository.putMany(allItems)

    // 挂载媒体引用（100 条共享同一 blob + 各自 ref）
    const mediaSha = 'c'.repeat(64)
    const mediaBlob: MemoryMediaBlobRecord = {
      id: buildMemoryMediaBlobId(OWNER_ID, mediaSha),
      ownerId: OWNER_ID,
      sha256: mediaSha,
      mimeType: 'image/webp',
      byteSize: 24,
      width: 16,
      height: 16,
      originalByteSize: 32,
      originalMimeType: 'image/png',
      encodedKind: 'webp',
      isAnimated: false,
      hasAlpha: false,
      thumbByteSize: 0,
      thumbWidth: 0,
      thumbHeight: 0,
      thumbMimeType: null,
      createdAt: now,
      lastAccessedAt: now,
      bytes: new ArrayBuffer(24),
      thumbBytes: null
    }
    const mediaRefs: MemoryMediaRefRecord[] = mediaExcerpts.map((item, idx) => ({
      id: buildMemoryMediaRefId(OWNER_ID, item.id, `ref-${idx}`),
      ownerId: OWNER_ID,
      memoryItemId: item.id,
      refKey: `ref-${idx}`,
      sourceKind: 'markdown_image',
      sourceUrl: BASE_ARTICLE_URL,
      sourceUrlHash: `hash-${idx}`,
      urlLooksSigned: false,
      alt: `img-${idx}`,
      status: 'ready',
      blobSha256: mediaSha,
      failureCode: null,
      firstFrameOnly: false,
      attemptCount: 1,
      lastAttemptAt: now,
      nextRetryAt: null,
      createdAt: now,
      updatedAt: now
    }))
    await memoryMediaRepository.putBlobWithRefsAtomic({ blob: mediaBlob, refs: mediaRefs })

    // 挂载 103 条框选预览
    for (const item of regionExcerpts) {
      await regionPreviewRepository.put({
        id: item.id,
        ownerId: OWNER_ID,
        memoryItemId: item.id,
        bytes: new Uint8Array([1, 2, 3]).buffer,
        mimeType: 'image/jpeg',
        byteSize: 3,
        width: 100,
        height: 60,
        capturedAt: now,
        rectCss: { x: 0, y: 0, width: 100, height: 60 },
        viewport: { width: 800, height: 600 },
        devicePixelRatio: 1
      })
    }

    const response = await handleDeleteMemoryItemsBatch({
      ids: allItems.map(item => item.id),
      totalCountHint: TOTAL,
      suppressVaultRevisionBump: true
    })

    expect(response.ok).toBe(true)
    if (response.ok && 'deletedIds' in response) {
      expect(response.deletedIds).toHaveLength(TOTAL)
      expect(response.notFoundIds).toEqual([])
      expect(response.failedIds).toEqual([])
    }

    // 列表全清空
    expect(await memoryItemRepository.listAllActiveByOwner()).toHaveLength(0)

    // 100 条书签墓碑均写入
    const tombstones = await readChromeBookmarkDeleteTombstoneIds(OWNER_ID)
    for (let idx = 0; idx < BOOKMARK_COUNT; idx += 1) {
      expect(tombstones.has(`real-bm-${idx}`)).toBe(true)
    }

    // 媒体引用全墓碑且收割后 blob 物理删除
    const sampleRefs = await memoryMediaRepository.listRefsByItem(OWNER_ID, mediaExcerpts[0]!.id)
    expect(sampleRefs).toHaveLength(1)
    expect(sampleRefs[0]?.deletedAt).not.toBeNull()
    await memoryMediaRepository.harvestTombstonedRefs(OWNER_ID, '2099-01-01T00:00:00.000Z')
    expect(await memoryMediaRepository.getBlob(OWNER_ID, mediaSha)).toBeNull()

    // 框选预览全清
    expect(
      await regionPreviewRepository.getByMemoryItemId(OWNER_ID, regionExcerpts[0]!.id)
    ).toBeNull()
    expect(
      await regionPreviewRepository.getByMemoryItemId(
        OWNER_ID,
        regionExcerpts[REGION_EXCERPT_COUNT - 1]!.id
      )
    ).toBeNull()
  }, 15_000)
})
