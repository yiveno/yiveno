/**
 * 0101-25 P1：savedAt 落盘衍生字段、IDB v18 索引（零扫表升级）、
 * 应用层分批幂等回填 + meta 门控、keyset 游标分页、轻量活跃计数与 5 万库 O(pageSize) 量测。
 */

import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { purgeOwnerLocalData } from '@/application/identity/purge-owner-local-data'
import { ensureMemoryItemsSavedAtBackfill } from '@/application/memory/ensure-memory-items-saved-at-backfill'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import { resolveMemoryItemSavedAtIso } from '@/core/memory/memory-item-saved-at'
import {
  MEMORY_DATABASE_NAME,
  MEMORY_DATABASE_VERSION,
  MEMORY_ITEM_INDEX_BY_OWNER_SAVED_AT,
  MEMORY_ITEM_INDEX_BY_OWNER_TYPE_SAVED_AT,
  MEMORY_ITEM_STORE,
  SAVED_AT_BACKFILL_META_STORE,
  SAVED_AT_BACKFILL_SCHEMA_VERSION
} from '@/infrastructure/indexeddb/constants'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { upgradeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db-definition'
import {
  memoryItemRepository,
  type ListPageBySavedAtCursorOptions,
  type MemoryItemSavedAtCursor
} from '@/infrastructure/indexeddb/memory-item-repository'

type StorageMap = Record<string, unknown>

function testUrl(path: string): string {
  return ['https:', '', 'example.com', path].join('/')
}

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

const localProfile: LocalProfile = {
  localProfileId: '11111111-1111-4111-8111-111111111111',
  createdAt: '2026-07-22T05:00:00.000Z',
  schemaVersion: 1
}
const ownerId = localProfile.localProfileId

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

async function clearDatabases(): Promise<void> {
  resetMemoryDatabaseInitializationForTests()
  for (const database of await indexedDB.databases()) {
    if (database.name) {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.deleteDatabase(database.name!)
        req.onsuccess = () => resolve()
        req.onerror = () => reject(req.error ?? new Error('deleteDatabase failed'))
        req.onblocked = () => resolve()
      })
    }
  }
}

/** 构造缺少 savedAt 的 v17 存量记录。 */
function stripSavedAt(item: MemoryItem): Record<string, unknown> {
  const clone: Record<string, unknown> = { ...item }
  delete clone.savedAt
  return clone
}

/** 用 listPageBySavedAtCursor 遍历全部页，返回所有条目 id 与每页 usedSavedAtIndex。 */
async function drainAllPages(options: Omit<ListPageBySavedAtCursorOptions, 'cursor'>): Promise<{
  ids: string[]
  pages: Array<{ ids: string[]; hasMore: boolean; nextCursor: MemoryItemSavedAtCursor | null }>
  usedIndexFlags: boolean[]
}> {
  const ids: string[] = []
  const pages: Array<{
    ids: string[]
    hasMore: boolean
    nextCursor: MemoryItemSavedAtCursor | null
  }> = []
  const usedIndexFlags: boolean[] = []
  let cursor: MemoryItemSavedAtCursor | null = null

  for (let guard = 0; guard < 200; guard += 1) {
    const res = await memoryItemRepository.listPageBySavedAtCursor({
      ...options,
      cursor
    })
    usedIndexFlags.push(res.usedSavedAtIndex)
    const pageIds = res.items.map(item => item.id)
    ids.push(...pageIds)
    pages.push({ ids: pageIds, hasMore: res.hasMore, nextCursor: res.nextCursor })
    if (!res.hasMore) {
      expect(res.nextCursor).toBeNull()
      break
    }
    expect(res.nextCursor).not.toBeNull()
    cursor = res.nextCursor
  }

  return { ids, pages, usedIndexFlags }
}

/** 统计单次查询期间 IDB 索引游标读条数与 getAll 调用。 */
function spyIdbCursorReads() {
  let cursorValueReads = 0
  const origOpenCursor = IDBIndex.prototype.openCursor
  const openCursorSpy = vi.spyOn(IDBIndex.prototype, 'openCursor').mockImplementation(function (
    this: IDBIndex,
    ...args: Parameters<IDBIndex['openCursor']>
  ): IDBRequest<IDBCursorWithValue | null> {
    const req = origOpenCursor.apply(this, args)
    req.addEventListener('success', () => {
      if (req.result) {
        cursorValueReads += 1
      }
    })
    return req
  })
  const getAllSpy = vi.spyOn(IDBIndex.prototype, 'getAll')
  return {
    get cursorValueReads() {
      return cursorValueReads
    },
    getAllSpy,
    restore() {
      openCursorSpy.mockRestore()
      getAllSpy.mockRestore()
    }
  }
}

/** 直接单事务灌库（含 savedAt + 回填完成 meta，供 5 万库 O(pageSize) 量测）。 */
async function seedSavedAtDbDirect(
  count: number,
  options: { softDeletedIndices?: ReadonlySet<number>; markMetaReady?: boolean } = {}
): Promise<void> {
  await memoryItemRepository.ensureReady()
  const baseMs = Date.UTC(2025, 0, 1, 0, 0, 0, 0)
  const softDeleted = options.softDeletedIndices

  await indexedDBManager.withTransaction(
    [MEMORY_ITEM_STORE, SAVED_AT_BACKFILL_META_STORE],
    'readwrite',
    async transaction => {
      const store = transaction.objectStore(MEMORY_ITEM_STORE)
      for (let index = 0; index < count; index += 1) {
        const savedIso = new Date(baseMs + index * 1000).toISOString()
        // 故意让 updatedAt 与 savedAt 逆序，验证排序键走 savedAt 而非 updatedAt
        const updatedIso = new Date(baseMs + (count - index) * 1000).toISOString()
        const idHex = index.toString(16).padStart(12, '0')
        const id = `00000000-0000-4000-8000-${idHex}`
        const isBookmark = index % 2 === 0
        const deletedAt = softDeleted?.has(index) ? updatedIso : null
        const record: MemoryItem = isBookmark
          ? {
              id,
              ownerId,
              sourceLocalProfileId: ownerId,
              type: 'bookmark',
              payload: {
                title: `Bookmark ${index}`,
                url: testUrl(`s/${index}`),
                domain: 'example.com',
                chromeCreatedAt: savedIso
              },
              clues: {
                title: `Bookmark ${index}`,
                sourceUrl: testUrl(`s/${index}`),
                domain: 'example.com',
                keywords: [],
                entities: [],
                tags: ['bookmark'],
                openCount: 0,
                settledCount: 0,
                dismissCount: 0
              },
              createdAt: savedIso,
              savedAt: savedIso,
              updatedAt: updatedIso,
              deletedAt
            }
          : {
              id,
              ownerId,
              sourceLocalProfileId: ownerId,
              type: 'text_excerpt',
              payload: {
                selectedText: `Excerpt body ${index}`,
                pageTitle: `Excerpt ${index}`,
                sourceUrl: testUrl(`e/${index}`),
                domain: 'example.com',
                dedupeSourceKey: testUrl(`e/${index}`)
              },
              clues: {
                title: `Excerpt ${index}`,
                textExcerpt: `Excerpt body ${index}`,
                sourceUrl: testUrl(`e/${index}`),
                domain: 'example.com',
                keywords: [],
                entities: [],
                tags: [],
                openCount: 0,
                settledCount: 0,
                dismissCount: 0
              },
              createdAt: savedIso,
              savedAt: savedIso,
              updatedAt: updatedIso,
              deletedAt
            }
        store.put(record)
      }

      if (options.markMetaReady !== false) {
        transaction.objectStore(SAVED_AT_BACKFILL_META_STORE).put({
          ownerId,
          schemaVersion: SAVED_AT_BACKFILL_SCHEMA_VERSION,
          completedAt: new Date().toISOString(),
          updatedCount: count,
          scannedCount: count
        })
      }
    }
  )
}

describe('0101-25 P1：savedAt 索引基建、v18 零扫表升库、回填门控与 keyset 游标', () => {
  beforeEach(async () => {
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [LOCAL_PROFILE_STORAGE_KEY]: localProfile
      })
    )
    await clearDatabases()
  })

  it('1) 写入落盘衍生字段 savedAt（resolveMemoryItemSavedAtIso 统一计算）', async () => {
    const bookmarkWithChrome = await memoryItemRepository.createBookmark({
      payload: {
        title: 'Chrome Starred',
        url: testUrl('chrome-starred'),
        chromeCreatedAt: '2025-03-10T12:34:56.000Z'
      }
    })
    const storedBm = await memoryItemRepository.getById(bookmarkWithChrome.id)
    expect(storedBm?.savedAt).toBe('2025-03-10T12:34:56.000Z')
    expect(storedBm?.savedAt).toBe(resolveMemoryItemSavedAtIso(storedBm!))

    const { item: excerpt } = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'savedAt excerpt text',
        pageTitle: 'Excerpt Page',
        sourceUrl: testUrl('excerpt')
      },
      createdAt: '2025-04-01T08:00:00.000Z'
    })
    const storedEx = await memoryItemRepository.getById(excerpt.id)
    expect(storedEx?.savedAt).toBe('2025-04-01T08:00:00.000Z')
    expect(storedEx?.savedAt).toBe(resolveMemoryItemSavedAtIso(storedEx!))

    // setSavedAtForDev 同步更新落盘 savedAt
    await memoryItemRepository.setSavedAtForDev(excerpt.id, '2024-01-02T03:04:05.000Z')
    const moved = await memoryItemRepository.getById(excerpt.id)
    expect(moved?.savedAt).toBe('2024-01-02T03:04:05.000Z')
  })

  it('2) v17→v18 真实升级：零错误、零扫表（ADR-022）、双索引与 meta 表就位且旧数据完好', async () => {
    expect(MEMORY_DATABASE_VERSION).toBeGreaterThanOrEqual(18)

    const v17 = await openMemoryDbAtVersion(17)
    expect(v17.objectStoreNames.contains(SAVED_AT_BACKFILL_META_STORE)).toBe(false)
    const v17Store = v17.transaction(MEMORY_ITEM_STORE, 'readonly').objectStore(MEMORY_ITEM_STORE)
    expect(v17Store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_SAVED_AT)).toBe(false)
    expect(v17Store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_SAVED_AT)).toBe(false)

    const legacyBm = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: {
        title: 'Legacy V17 Bookmark',
        url: testUrl('v17-bm'),
        chromeCreatedAt: '2025-01-15T10:00:00.000Z'
      },
      now: () => '2026-06-01T00:00:00.000Z'
    })
    const legacyEx = createTextExcerptMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: {
        selectedText: 'Legacy V17 Excerpt',
        pageTitle: 'V17 Excerpt',
        sourceUrl: testUrl('v17-ex')
      },
      createdAt: '2025-02-20T10:00:00.000Z',
      now: () => '2026-05-01T00:00:00.000Z'
    })

    await new Promise<void>((resolve, reject) => {
      const tx = v17.transaction(MEMORY_ITEM_STORE, 'readwrite')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('v17 seed 失败'))
      tx.objectStore(MEMORY_ITEM_STORE).put(stripSavedAt(legacyBm))
      tx.objectStore(MEMORY_ITEM_STORE).put(stripSavedAt(legacyEx))
    })
    v17.close()
    resetMemoryDatabaseInitializationForTests()

    // 升级期间监控：绝不允许对 memory_items 扫表或读记录
    const storeOpenCursorSpy = vi.spyOn(IDBObjectStore.prototype, 'openCursor')
    const storeGetAllSpy = vi.spyOn(IDBObjectStore.prototype, 'getAll')
    const storeGetSpy = vi.spyOn(IDBObjectStore.prototype, 'get')
    const indexOpenCursorSpy = vi.spyOn(IDBIndex.prototype, 'openCursor')
    const indexGetAllSpy = vi.spyOn(IDBIndex.prototype, 'getAll')

    try {
      await initializeMemoryDatabase()
      expect(storeOpenCursorSpy).not.toHaveBeenCalled()
      expect(storeGetAllSpy).not.toHaveBeenCalled()
      expect(storeGetSpy).not.toHaveBeenCalled()
      expect(indexOpenCursorSpy).not.toHaveBeenCalled()
      expect(indexGetAllSpy).not.toHaveBeenCalled()
    } finally {
      storeOpenCursorSpy.mockRestore()
      storeGetAllSpy.mockRestore()
      storeGetSpy.mockRestore()
      indexOpenCursorSpy.mockRestore()
      indexGetAllSpy.mockRestore()
    }

    await indexedDBManager.withTransaction(
      [MEMORY_ITEM_STORE, SAVED_AT_BACKFILL_META_STORE],
      'readonly',
      async tx => {
        const store = tx.objectStore(MEMORY_ITEM_STORE)
        expect(store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_SAVED_AT)).toBe(true)
        expect(store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_SAVED_AT)).toBe(true)
        // 升库本身不写 meta 完成标记
        const meta = await requestToPromise(
          tx.objectStore(SAVED_AT_BACKFILL_META_STORE).get(ownerId)
        )
        expect(meta).toBeUndefined()
      }
    )

    // 旧条目完好且尚未有 savedAt
    const rawBm = await memoryItemRepository.getById(legacyBm.id)
    expect(rawBm?.id).toBe(legacyBm.id)
    expect(rawBm?.savedAt).toBeUndefined()
  })

  it('3) 存量分批幂等回填 + meta 门控：回填前后多维度查询 100% 一致，不改 updatedAt，重跑 O(1)', async () => {
    const v17 = await openMemoryDbAtVersion(17)
    const tiedIso = '2025-05-05T05:05:05.000Z'
    const seeded: MemoryItem[] = [
      createBookmarkMemoryItem({
        ownerId,
        sourceLocalProfileId: ownerId,
        payload: {
          title: 'Tie A needle',
          url: testUrl('tie-a'),
          chromeCreatedAt: tiedIso
        },
        now: () => '2026-01-01T00:00:01.000Z'
      }),
      createTextExcerptMemoryItem({
        ownerId,
        sourceLocalProfileId: ownerId,
        payload: {
          selectedText: 'Tie B excerpt needle',
          pageTitle: 'Tie B',
          sourceUrl: testUrl('tie-b')
        },
        createdAt: tiedIso,
        now: () => '2026-01-01T00:00:02.000Z'
      }),
      createBookmarkMemoryItem({
        ownerId,
        sourceLocalProfileId: ownerId,
        payload: {
          title: 'Tie C',
          url: testUrl('tie-c'),
          chromeCreatedAt: tiedIso
        },
        now: () => '2026-01-01T00:00:03.000Z'
      }),
      createTextExcerptMemoryItem({
        ownerId,
        sourceLocalProfileId: ownerId,
        payload: {
          selectedText: 'Newest excerpt needle',
          pageTitle: 'Newest',
          sourceUrl: testUrl('newest')
        },
        createdAt: '2025-09-01T00:00:00.000Z',
        now: () => '2025-09-01T00:00:00.000Z'
      }),
      {
        ...createBookmarkMemoryItem({
          ownerId,
          sourceLocalProfileId: ownerId,
          payload: {
            title: 'Soft Deleted Mid',
            url: testUrl('deleted-mid'),
            chromeCreatedAt: '2025-07-01T00:00:00.000Z'
          },
          now: () => '2026-02-01T00:00:00.000Z'
        }),
        deletedAt: '2026-02-02T00:00:00.000Z'
      },
      createBookmarkMemoryItem({
        ownerId,
        sourceLocalProfileId: ownerId,
        payload: {
          title: 'Oldest Bookmark',
          url: testUrl('oldest'),
          chromeCreatedAt: '2024-01-01T00:00:00.000Z'
        },
        now: () => '2026-08-01T00:00:00.000Z'
      }),
      createTextExcerptMemoryItem({
        ownerId,
        sourceLocalProfileId: ownerId,
        payload: {
          selectedText: 'Mid Excerpt 2',
          pageTitle: 'Mid 2',
          sourceUrl: testUrl('mid2')
        },
        createdAt: '2025-06-01T00:00:00.000Z',
        now: () => '2026-03-01T00:00:00.000Z'
      })
    ]

    const updatedAtBefore = new Map(seeded.map(item => [item.id, item.updatedAt]))
    await new Promise<void>((resolve, reject) => {
      const tx = v17.transaction(MEMORY_ITEM_STORE, 'readwrite')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('v17 seed 失败'))
      for (const item of seeded) {
        tx.objectStore(MEMORY_ITEM_STORE).put(stripSavedAt(item))
      }
    })
    v17.close()
    resetMemoryDatabaseInitializationForTests()

    await initializeMemoryDatabase()
    expect(await memoryItemRepository.isSavedAtIndexReady(ownerId)).toBe(false)

    // 回填前（门控回退旧路径）多维度基线
    const beforeAllDesc = await drainAllPages({ limit: 2 })
    const beforeAllAsc = await drainAllPages({ limit: 2, sort: 'oldest' })
    const beforeBmDesc = await drainAllPages({ type: 'bookmark', limit: 2 })
    const beforeExDesc = await drainAllPages({ type: 'text_excerpt', limit: 2 })
    const beforeQueryDesc = await drainAllPages({ query: 'needle', limit: 2 })

    expect(beforeAllDesc.usedIndexFlags.every(f => f === false)).toBe(true)
    expect(beforeAllDesc.ids).toHaveLength(6)

    // 应用层分批回填（batchSize=2，并发调用 single-flight）
    const batchProgress: number[] = []
    const [r1, r2] = await Promise.all([
      ensureMemoryItemsSavedAtBackfill({
        ownerId,
        batchSize: 2,
        yieldBetweenBatches: false,
        onBatch: p => {
          batchProgress.push(p.batchIndex)
        }
      }),
      ensureMemoryItemsSavedAtBackfill({ ownerId, batchSize: 2, yieldBetweenBatches: false })
    ])
    expect(r1).toEqual(r2)
    expect(r1.alreadyCompleted).toBe(false)
    expect(r1.scannedCount).toBe(7)
    expect(r1.updatedCount).toBe(7)
    expect(r1.batchCount).toBeGreaterThanOrEqual(4)
    expect(batchProgress.length).toBe(r1.batchCount)
    expect(await memoryItemRepository.isSavedAtIndexReady(ownerId)).toBe(true)

    // 不改 updatedAt
    for (const [id, prevUpdatedAt] of updatedAtBefore) {
      const after = await memoryItemRepository.getById(id, ownerId, { includeDeleted: true })
      expect(after?.updatedAt).toBe(prevUpdatedAt)
      expect(after?.savedAt).toBe(resolveMemoryItemSavedAtIso(after!))
    }

    // 幂等重跑：直接命中 meta O(1) 返回
    const rerun = await ensureMemoryItemsSavedAtBackfill({ ownerId })
    expect(rerun.alreadyCompleted).toBe(true)
    expect(rerun.scannedCount).toBe(0)
    expect(rerun.updatedCount).toBe(0)
    expect(rerun.batchCount).toBe(0)

    // 回填后（走 savedAt 索引游标）与回填前逐页完全一致
    const afterAllDesc = await drainAllPages({ limit: 2 })
    const afterAllAsc = await drainAllPages({ limit: 2, sort: 'oldest' })
    const afterBmDesc = await drainAllPages({ type: 'bookmark', limit: 2 })
    const afterExDesc = await drainAllPages({ type: 'text_excerpt', limit: 2 })
    const afterQueryDesc = await drainAllPages({ query: 'needle', limit: 2 })

    expect(afterAllDesc.usedIndexFlags.every(f => f === true)).toBe(true)
    expect(afterAllDesc.pages).toEqual(beforeAllDesc.pages)
    expect(afterAllAsc.pages).toEqual(beforeAllAsc.pages)
    expect(afterBmDesc.pages).toEqual(beforeBmDesc.pages)
    expect(afterExDesc.pages).toEqual(beforeExDesc.pages)
    expect(afterQueryDesc.pages).toEqual(beforeQueryDesc.pages)

    // purgeOwnerLocalData 清零 saved_at_backfill_meta
    await purgeOwnerLocalData(ownerId, { clearGlobalPrivacyCaches: false })
    expect(await memoryItemRepository.isSavedAtIndexReady(ownerId)).toBe(false)
  })

  it('4) listPageBySavedAtCursor 软删续读补齐 + countActiveByOwnerLightweight 准确性', async () => {
    const softDeleted = new Set<number>()
    for (let i = 0; i < 30; i += 1) {
      softDeleted.add(199 - i * 2)
    }
    await seedSavedAtDbDirect(200, { softDeletedIndices: softDeleted })

    const spy = spyIdbCursorReads()
    try {
      const page1 = await memoryItemRepository.listPageBySavedAtCursor({ limit: 50 })
      expect(page1.usedSavedAtIndex).toBe(true)
      expect(page1.items).toHaveLength(50)
      expect(page1.hasMore).toBe(true)
      expect(page1.nextCursor).not.toBeNull()
      expect(page1.items.every(item => item.deletedAt == null)).toBe(true)
      expect(spy.getAllSpy).not.toHaveBeenCalled()
      expect(spy.cursorValueReads).toBeLessThanOrEqual(2 * 50)

      const page2 = await memoryItemRepository.listPageBySavedAtCursor({
        limit: 50,
        cursor: page1.nextCursor
      })
      expect(page2.items).toHaveLength(50)
      expect(page2.hasMore).toBe(true)
      const ids1 = new Set(page1.items.map(i => i.id))
      expect(page2.items.some(i => ids1.has(i.id))).toBe(false)
    } finally {
      spy.restore()
    }

    // 塞入 1 条损坏行验证轻量计数跳过损坏行
    await indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readwrite', async tx => {
      tx.objectStore(MEMORY_ITEM_STORE).put({
        id: 'corrupt-row-id',
        ownerId,
        type: 'unknown_type',
        deletedAt: null
      })
    })

    const [lightAll, lightBm, lightEx, fullAll, fullBm, fullEx] = await Promise.all([
      memoryItemRepository.countActiveByOwnerLightweight(),
      memoryItemRepository.countActiveByOwnerLightweight({ type: 'bookmark' }),
      memoryItemRepository.countActiveByOwnerLightweight({ type: 'text_excerpt' }),
      memoryItemRepository.countActiveByOwner(),
      memoryItemRepository.countActiveByOwner('bookmark'),
      memoryItemRepository.countActiveByOwner('text_excerpt')
    ])

    expect(lightAll).toBe(170)
    expect(lightAll).toBe(fullAll)
    expect(lightBm).toBe(fullBm)
    expect(lightEx).toBe(fullEx)
    expect(lightBm + lightEx).toBe(lightAll)
  })

  it(
    '5) 5 万库 vs 1 万库：listPageBySavedAtCursor 单页读 O(pageSize) + 轻量活跃计数对比量测',
    { timeout: 60_000 },
    async () => {
      const PAGE_SIZE = 200
      const RUNS = 3

      async function measureDb(total: number) {
        await clearDatabases()
        await seedSavedAtDbDirect(total)

        // 预热
        const warm1 = await memoryItemRepository.listPageBySavedAtCursor({ limit: PAGE_SIZE })
        expect(warm1.usedSavedAtIndex).toBe(true)
        expect(warm1.items).toHaveLength(PAGE_SIZE)

        // 推进 10 页拿到深页 cursor（第 2000 条处）
        let deepCursor = warm1.nextCursor
        for (let p = 1; p < 10; p += 1) {
          const step = await memoryItemRepository.listPageBySavedAtCursor({
            limit: PAGE_SIZE,
            cursor: deepCursor
          })
          deepCursor = step.nextCursor
        }
        expect(deepCursor).not.toBeNull()

        const measurePage = async (cursor: MemoryItemSavedAtCursor | null) => {
          const times: number[] = []
          let lastReads = 0
          for (let run = 0; run < RUNS; run += 1) {
            const spy = spyIdbCursorReads()
            try {
              const t0 = performance.now()
              const res = await memoryItemRepository.listPageBySavedAtCursor({
                limit: PAGE_SIZE,
                cursor
              })
              times.push(performance.now() - t0)
              lastReads = spy.cursorValueReads
              expect(res.usedSavedAtIndex).toBe(true)
              expect(res.items).toHaveLength(PAGE_SIZE)
              expect(spy.getAllSpy).not.toHaveBeenCalled()
            } finally {
              spy.restore()
            }
          }
          times.sort((a, b) => a - b)
          return {
            medianMs: times[Math.floor(times.length / 2)]!,
            reads: lastReads
          }
        }

        const firstPage = await measurePage(null)
        const secondPage = await measurePage(warm1.nextCursor)
        const deepPage = await measurePage(deepCursor)

        const tLight0 = performance.now()
        const lightCount = await memoryItemRepository.countActiveByOwnerLightweight()
        const lightCountMs = performance.now() - tLight0
        expect(lightCount).toBe(total)

        // 2-102-11 起 countActiveByOwner 也已升级为稀疏索引 / 轻量批量计数（无全行 Zod），
        // 此处验证两者计数完全一致且均为轻量耗时
        let fullCountMs: number | null = null
        if (total <= 10_000) {
          const tFull0 = performance.now()
          const fullCount = await memoryItemRepository.countActiveByOwner()
          fullCountMs = performance.now() - tFull0
          expect(fullCount).toBe(total)
        }

        return { firstPage, secondPage, deepPage, lightCountMs, fullCountMs }
      }

      const bench10k = await measureDb(10_000)
      const bench50k = await measureDb(50_000)

      // O(pageSize) 游标读上限断言（200 条 + 1 条 hasMore 探针 + 1 条游标边界跳过）
      expect(bench50k.firstPage.reads).toBeLessThanOrEqual(PAGE_SIZE + 2)
      expect(bench50k.secondPage.reads).toBeLessThanOrEqual(PAGE_SIZE + 2)
      expect(bench50k.deepPage.reads).toBeLessThanOrEqual(PAGE_SIZE + 2)

      // countActiveByOwner 与 countActiveByOwnerLightweight 均已走轻量计数（无全行 Zod）
      expect(bench10k.fullCountMs).not.toBeNull()
      expect(bench10k.lightCountMs).toBeLessThan(2000)
      expect(bench10k.fullCountMs!).toBeLessThan(2000)

      console.info('[0101-25 P1 bench]', {
        pageSize: PAGE_SIZE,
        bench10k: {
          firstMs: Number(bench10k.firstPage.medianMs.toFixed(2)),
          firstReads: bench10k.firstPage.reads,
          secondMs: Number(bench10k.secondPage.medianMs.toFixed(2)),
          secondReads: bench10k.secondPage.reads,
          deepMs: Number(bench10k.deepPage.medianMs.toFixed(2)),
          deepReads: bench10k.deepPage.reads,
          lightCountMs: Number(bench10k.lightCountMs.toFixed(2)),
          fullCountMs: bench10k.fullCountMs != null ? Number(bench10k.fullCountMs.toFixed(2)) : null
        },
        bench50k: {
          firstMs: Number(bench50k.firstPage.medianMs.toFixed(2)),
          firstReads: bench50k.firstPage.reads,
          secondMs: Number(bench50k.secondPage.medianMs.toFixed(2)),
          secondReads: bench50k.secondPage.reads,
          deepMs: Number(bench50k.deepPage.medianMs.toFixed(2)),
          deepReads: bench50k.deepPage.reads,
          lightCountMs: Number(bench50k.lightCountMs.toFixed(2))
        }
      })
    }
  )
})
