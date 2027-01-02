/**
 * 2-102-11：墓碑污染首屏加载性能回归测试。
 *
 * 覆盖：
 * 1. v18→v19 零扫表升级（ADR-022）：4 个活条目稀疏索引 + active_index_backfill_meta 表就位
 * 2. 写入/软删稀疏键维护 + 分批幂等回填（跳过干净墓碑，零 cursor.update，不改 updatedAt）
 * 3. 未回填兜底路径：游标内先轻量预检 raw.deletedAt，绝不对墓碑做 safeParseMemoryItem 全行 Zod
 * 4. 墓碑重形态 fixture（100 活 + 50,000 墓碑，墓碑 updatedAt 全新于活条目）vs 0 墓碑基线：
 *    首屏 listByOwner / countActiveByOwner / savedAt 游标 / excerptIds / summary / hasAny 耗时同阶且结果 100% 一致
 * 5. 50,000 活条目形态不回归：单页 O(pageSize) + 计数 O(log N)
 */

import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { purgeOwnerLocalData } from '@/application/identity/purge-owner-local-data'
import { ensureMemoryItemsActiveIndexBackfill } from '@/application/memory/ensure-memory-items-active-index-backfill'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import * as memoryItemCore from '@/core/memory/memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  ACTIVE_INDEX_BACKFILL_META_STORE,
  ACTIVE_INDEX_BACKFILL_SCHEMA_VERSION,
  MEMORY_DATABASE_NAME,
  MEMORY_DATABASE_VERSION,
  MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_SAVED_AT,
  MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED,
  MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_SAVED_AT,
  MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_UPDATED,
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
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'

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
  localProfileId: '22222222-2222-4222-8222-222222222222',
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

function stripActiveSparseFields(item: MemoryItem): Record<string, unknown> {
  const clone: Record<string, unknown> = { ...item }
  delete clone.activeUpdatedAt
  delete clone.activeSavedAt
  return clone
}

function spyIdbIndexOps() {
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
  const countSpy = vi.spyOn(IDBIndex.prototype, 'count')
  return {
    get cursorValueReads() {
      return cursorValueReads
    },
    getAllSpy,
    countSpy,
    restore() {
      openCursorSpy.mockRestore()
      getAllSpy.mockRestore()
      countSpy.mockRestore()
    }
  }
}

function makeMemoryRecord(options: {
  index: number
  type: 'text_excerpt' | 'bookmark'
  savedIso: string
  updatedIso: string
  deletedAt: string | null
  includeActiveSparseKeys: boolean
}): MemoryItem {
  const idHex = options.index.toString(16).padStart(12, '0')
  const id = `00000000-0000-4000-8000-${idHex}`
  const sparse =
    options.includeActiveSparseKeys && options.deletedAt == null
      ? {
          activeUpdatedAt: options.updatedIso,
          activeSavedAt: options.savedIso
        }
      : {}

  if (options.type === 'bookmark') {
    return {
      id,
      ownerId,
      sourceLocalProfileId: ownerId,
      type: 'bookmark',
      payload: {
        title: `Bookmark ${options.index}`,
        url: testUrl(`bm/${options.index}`),
        domain: 'example.com',
        chromeCreatedAt: options.savedIso
      },
      clues: {
        title: `Bookmark ${options.index}`,
        sourceUrl: testUrl(`bm/${options.index}`),
        domain: 'example.com',
        keywords: [],
        entities: [],
        tags: ['bookmark'],
        openCount: 0,
        settledCount: 0,
        dismissCount: 0
      },
      createdAt: options.savedIso,
      savedAt: options.savedIso,
      updatedAt: options.updatedIso,
      deletedAt: options.deletedAt,
      ...sparse
    }
  }

  return {
    id,
    ownerId,
    sourceLocalProfileId: ownerId,
    type: 'text_excerpt',
    payload: {
      selectedText: `Excerpt body ${options.index}`,
      pageTitle: `Excerpt ${options.index}`,
      sourceUrl: testUrl(`ex/${options.index}`),
      domain: 'example.com',
      dedupeSourceKey: testUrl(`ex/${options.index}`)
    },
    clues: {
      title: `Excerpt ${options.index}`,
      textExcerpt: `Excerpt body ${options.index}`,
      sourceUrl: testUrl(`ex/${options.index}`),
      domain: 'example.com',
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0
    },
    createdAt: options.savedIso,
    savedAt: options.savedIso,
    updatedAt: options.updatedIso,
    deletedAt: options.deletedAt,
    ...sparse
  }
}

/**
 * 灌库：activeCount 条活条目（text_excerpt 与 bookmark 各半）+ tombstoneCount 条墓碑。
 * 所有墓碑的 updatedAt 与 savedAt 均严格新于全部活条目，复现真实批删/导入撤销后墓碑堵在索引头部的最坏形态。
 */
async function seedTombstoneFixture(options: {
  activeCount: number
  tombstoneCount: number
  markActiveMetaReady?: boolean
  markSavedAtMetaReady?: boolean
  includeActiveSparseKeys?: boolean
}): Promise<void> {
  await memoryItemRepository.ensureReady()
  const activeBaseMs = Date.UTC(2025, 0, 1, 0, 0, 0, 0)
  // 墓碑时间晚于全部活条目 1 年，100% 堵在倒序游标最头部
  const tombstoneBaseMs = Date.UTC(2026, 6, 1, 0, 0, 0, 0)
  const includeSparse = options.includeActiveSparseKeys ?? true
  const BATCH = 5000
  const total = options.activeCount + options.tombstoneCount

  for (let start = 0; start < total; start += BATCH) {
    const end = Math.min(start + BATCH, total)
    await indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readwrite', async tx => {
      const store = tx.objectStore(MEMORY_ITEM_STORE)
      for (let i = start; i < end; i += 1) {
        const isActive = i < options.activeCount
        if (isActive) {
          const ts = new Date(activeBaseMs + i * 1000).toISOString()
          const type = i % 2 === 0 ? 'text_excerpt' : 'bookmark'
          store.put(
            makeMemoryRecord({
              index: i,
              type,
              savedIso: ts,
              updatedIso: ts,
              deletedAt: null,
              includeActiveSparseKeys: includeSparse
            })
          )
        } else {
          const tombIdx = i - options.activeCount
          const ts = new Date(tombstoneBaseMs + tombIdx * 1000).toISOString()
          const type = tombIdx % 2 === 0 ? 'text_excerpt' : 'bookmark'
          store.put(
            makeMemoryRecord({
              index: i,
              type,
              savedIso: ts,
              updatedIso: ts,
              deletedAt: ts,
              includeActiveSparseKeys: includeSparse
            })
          )
        }
      }
    })
  }

  await indexedDBManager.withTransaction(
    [SAVED_AT_BACKFILL_META_STORE, ACTIVE_INDEX_BACKFILL_META_STORE],
    'readwrite',
    async tx => {
      const nowIso = new Date().toISOString()
      if (options.markSavedAtMetaReady !== false) {
        tx.objectStore(SAVED_AT_BACKFILL_META_STORE).put({
          ownerId,
          schemaVersion: SAVED_AT_BACKFILL_SCHEMA_VERSION,
          completedAt: nowIso,
          updatedCount: total,
          scannedCount: total
        })
      }
      if (options.markActiveMetaReady !== false) {
        tx.objectStore(ACTIVE_INDEX_BACKFILL_META_STORE).put({
          ownerId,
          schemaVersion: ACTIVE_INDEX_BACKFILL_SCHEMA_VERSION,
          completedAt: nowIso,
          updatedCount: options.activeCount,
          scannedCount: total
        })
      }
    }
  )
}

async function medianMs<T>(
  runs: number,
  fn: () => Promise<T>
): Promise<{ median: number; last: T }> {
  const times: number[] = []
  let last!: T
  for (let i = 0; i < runs; i += 1) {
    const t0 = performance.now()
    last = await fn()
    times.push(performance.now() - t0)
  }
  times.sort((a, b) => a - b)
  return { median: times[Math.floor(times.length / 2)]!, last }
}

describe('2-102-11：墓碑污染首屏加载修复与性能回归', () => {
  beforeEach(async () => {
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [LOCAL_PROFILE_STORAGE_KEY]: localProfile
      })
    )
    await clearDatabases()
  })

  it('1) v18→v19 真实升级：零扫表（ADR-022）、4 个活条目稀疏索引与 meta 表就位且旧数据完好', async () => {
    expect(MEMORY_DATABASE_VERSION).toBeGreaterThanOrEqual(19)

    const v18 = await openMemoryDbAtVersion(18)
    expect(v18.objectStoreNames.contains(ACTIVE_INDEX_BACKFILL_META_STORE)).toBe(false)
    const v18Store = v18.transaction(MEMORY_ITEM_STORE, 'readonly').objectStore(MEMORY_ITEM_STORE)
    expect(v18Store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED)).toBe(false)
    expect(v18Store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_UPDATED)).toBe(false)
    expect(v18Store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_SAVED_AT)).toBe(false)
    expect(v18Store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_SAVED_AT)).toBe(
      false
    )

    const legacyItem = createTextExcerptMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: {
        selectedText: 'Legacy v18 excerpt',
        pageTitle: 'Legacy v18',
        sourceUrl: testUrl('legacy-v18')
      },
      now: () => '2026-06-01T00:00:00.000Z'
    })
    await new Promise<void>((resolve, reject) => {
      const tx = v18.transaction(MEMORY_ITEM_STORE, 'readwrite')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('v18 seed 失败'))
      tx.objectStore(MEMORY_ITEM_STORE).put(stripActiveSparseFields(legacyItem))
    })
    v18.close()
    resetMemoryDatabaseInitializationForTests()

    const storeOpenCursorSpy = vi.spyOn(IDBObjectStore.prototype, 'openCursor')
    const storeGetAllSpy = vi.spyOn(IDBObjectStore.prototype, 'getAll')
    const indexOpenCursorSpy = vi.spyOn(IDBIndex.prototype, 'openCursor')
    const indexGetAllSpy = vi.spyOn(IDBIndex.prototype, 'getAll')
    try {
      await initializeMemoryDatabase()
      expect(storeOpenCursorSpy).not.toHaveBeenCalled()
      expect(storeGetAllSpy).not.toHaveBeenCalled()
      expect(indexOpenCursorSpy).not.toHaveBeenCalled()
      expect(indexGetAllSpy).not.toHaveBeenCalled()
    } finally {
      storeOpenCursorSpy.mockRestore()
      storeGetAllSpy.mockRestore()
      indexOpenCursorSpy.mockRestore()
      indexGetAllSpy.mockRestore()
    }

    await indexedDBManager.withTransaction(
      [MEMORY_ITEM_STORE, ACTIVE_INDEX_BACKFILL_META_STORE],
      'readonly',
      async tx => {
        const store = tx.objectStore(MEMORY_ITEM_STORE)
        expect(store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED)).toBe(true)
        expect(store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_UPDATED)).toBe(true)
        expect(store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_SAVED_AT)).toBe(true)
        expect(store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_SAVED_AT)).toBe(
          true
        )
        const meta = await requestToPromise(
          tx.objectStore(ACTIVE_INDEX_BACKFILL_META_STORE).get(ownerId)
        )
        expect(meta).toBeUndefined()
      }
    )

    const intact = await memoryItemRepository.getById(legacyItem.id)
    expect(intact?.id).toBe(legacyItem.id)
  })

  it('2) 稀疏键维护 + 存量回填跳过干净墓碑（零 Zod、零多余更新）+ single-flight + purge 清零', async () => {
    const v18 = await openMemoryDbAtVersion(18)
    const active1 = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: { title: 'Active BM', url: testUrl('a-bm') },
      now: () => '2026-01-01T00:00:00.000Z'
    })
    const active2 = createTextExcerptMemoryItem({
      ownerId,
      sourceLocalProfileId: ownerId,
      payload: { selectedText: 'Active EX', pageTitle: 'EX', sourceUrl: testUrl('a-ex') },
      now: () => '2026-01-02T00:00:00.000Z'
    })
    const tomb1: MemoryItem = {
      ...createTextExcerptMemoryItem({
        ownerId,
        sourceLocalProfileId: ownerId,
        payload: { selectedText: 'Deleted EX', pageTitle: 'Del', sourceUrl: testUrl('d-ex') },
        now: () => '2026-05-01T00:00:00.000Z'
      }),
      deletedAt: '2026-05-02T00:00:00.000Z'
    }
    const updatedBefore = new Map([
      [active1.id, active1.updatedAt],
      [active2.id, active2.updatedAt],
      [tomb1.id, tomb1.updatedAt]
    ])

    await new Promise<void>((resolve, reject) => {
      const tx = v18.transaction(MEMORY_ITEM_STORE, 'readwrite')
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error('v18 seed 失败'))
      tx.objectStore(MEMORY_ITEM_STORE).put(stripActiveSparseFields(active1))
      tx.objectStore(MEMORY_ITEM_STORE).put(stripActiveSparseFields(active2))
      tx.objectStore(MEMORY_ITEM_STORE).put(stripActiveSparseFields(tomb1))
    })
    v18.close()
    resetMemoryDatabaseInitializationForTests()

    await initializeMemoryDatabase()
    expect(await memoryItemRepository.isActiveIndexReady(ownerId)).toBe(false)

    // single-flight 并发回填：只更新 2 条活条目，1 条干净墓碑直接跳过
    const [r1, r2] = await Promise.all([
      ensureMemoryItemsActiveIndexBackfill({ ownerId, batchSize: 2, yieldBetweenBatches: false }),
      ensureMemoryItemsActiveIndexBackfill({ ownerId, batchSize: 2, yieldBetweenBatches: false })
    ])
    expect(r1).toEqual(r2)
    expect(r1.alreadyCompleted).toBe(false)
    expect(r1.scannedCount).toBe(3)
    expect(r1.updatedCount).toBe(2)
    expect(await memoryItemRepository.isActiveIndexReady(ownerId)).toBe(true)

    // updatedAt 保持不变；活条目落盘稀疏键，墓碑无稀疏键
    for (const [id, prev] of updatedBefore) {
      const after = await memoryItemRepository.getById(id, ownerId, { includeDeleted: true })
      expect(after?.updatedAt).toBe(prev)
      if (after?.deletedAt == null) {
        expect(after?.activeUpdatedAt).toBe(after?.updatedAt)
        expect(after?.activeSavedAt).toBe(after?.savedAt)
      } else {
        expect(after?.activeUpdatedAt).toBeUndefined()
        expect(after?.activeSavedAt).toBeUndefined()
      }
    }

    // 软删活条目后立即剥离稀疏键，稀疏索引计数立即减 1
    expect(await memoryItemRepository.countActiveByOwner()).toBe(2)
    await memoryItemRepository.softDelete(active2.id)
    expect(await memoryItemRepository.countActiveByOwner()).toBe(1)
    const deletedActive2 = await memoryItemRepository.getById(active2.id, ownerId, {
      includeDeleted: true
    })
    expect(deletedActive2?.activeUpdatedAt).toBeUndefined()
    expect(deletedActive2?.activeSavedAt).toBeUndefined()

    // 幂等重跑 O(1)
    const rerun = await ensureMemoryItemsActiveIndexBackfill({ ownerId })
    expect(rerun.alreadyCompleted).toBe(true)
    expect(rerun.scannedCount).toBe(0)

    // purgeOwnerLocalData 清零 active_index_backfill_meta
    await purgeOwnerLocalData(ownerId, { clearGlobalPrivacyCaches: false })
    expect(await memoryItemRepository.isActiveIndexReady(ownerId)).toBe(false)
  })

  it('3) 未回填兜底路径：绝不对墓碑调用 safeParseMemoryItem（零墓碑全行 Zod）', async () => {
    await seedTombstoneFixture({
      activeCount: 20,
      tombstoneCount: 200,
      markActiveMetaReady: false,
      markSavedAtMetaReady: true,
      includeActiveSparseKeys: false
    })
    expect(await memoryItemRepository.isActiveIndexReady(ownerId)).toBe(false)

    const parseSpy = vi.spyOn(memoryItemCore, 'safeParseMemoryItem')
    try {
      const page = await memoryItemRepository.listByOwner({
        type: 'text_excerpt',
        limit: 10,
        sort: 'newest'
      })
      expect(page).toHaveLength(10)
      expect(page.every(item => item.deletedAt == null)).toBe(true)
      // 仅对 10 条活条目做 Zod，绝不解析前置 100 条 text_excerpt 墓碑
      expect(parseSpy).toHaveBeenCalledTimes(10)

      parseSpy.mockClear()
      const total = await memoryItemRepository.countActiveByOwner('text_excerpt')
      expect(total).toBe(10)
      // countActiveByOwner 兜底走轻量批量读取，0 次 Zod
      expect(parseSpy).toHaveBeenCalledTimes(0)

      parseSpy.mockClear()
      const savedPage = await memoryItemRepository.listPageBySavedAtCursor({
        type: 'text_excerpt',
        limit: 10
      })
      expect(savedPage.items).toHaveLength(10)
      expect(parseSpy).toHaveBeenCalledTimes(10)
    } finally {
      parseSpy.mockRestore()
    }
  })

  it(
    '4) 墓碑重形态（100 活 + 50,000 墓碑，墓碑 updatedAt 全新于活条目）vs 0 墓碑基线：首屏耗时同阶且结果一致',
    { timeout: 120_000 },
    async () => {
      const PAGE_SIZE = 50
      const RUNS = 5

      async function measureScenario(tombstoneCount: number) {
        await clearDatabases()
        await seedTombstoneFixture({
          activeCount: 100,
          tombstoneCount,
          markActiveMetaReady: true,
          markSavedAtMetaReady: true,
          includeActiveSparseKeys: true
        })

        // 预热
        await memoryItemRepository.listByOwner({
          type: 'text_excerpt',
          limit: PAGE_SIZE,
          sort: 'newest'
        })
        await memoryItemRepository.countActiveByOwner('text_excerpt')

        // 1. 首屏 listByOwner 第一页（重点本 text_excerpt newest）
        const listSpy = spyIdbIndexOps()
        let listFirst: Awaited<ReturnType<typeof medianMs<MemoryItem[]>>>
        try {
          listFirst = await medianMs(RUNS, () =>
            memoryItemRepository.listByOwner({
              type: 'text_excerpt',
              limit: PAGE_SIZE,
              sort: 'newest'
            })
          )
        } finally {
          listSpy.restore()
        }

        // 2. 首屏 countActiveByOwner（重点本 text_excerpt 与全量）
        const countSpy = spyIdbIndexOps()
        let countExcerpt: Awaited<ReturnType<typeof medianMs<number>>>
        let countAll: Awaited<ReturnType<typeof medianMs<number>>>
        let countLight: Awaited<ReturnType<typeof medianMs<number>>>
        let countGetAllCalls = 0
        let countIdbCountCalls = 0
        try {
          countExcerpt = await medianMs(RUNS, () =>
            memoryItemRepository.countActiveByOwner('text_excerpt')
          )
          countAll = await medianMs(RUNS, () => memoryItemRepository.countActiveByOwner())
          countLight = await medianMs(RUNS, () =>
            memoryItemRepository.countActiveByOwnerLightweight({ type: 'text_excerpt' })
          )
          countGetAllCalls = countSpy.getAllSpy.mock.calls.length
          countIdbCountCalls = countSpy.countSpy.mock.calls.length
        } finally {
          countSpy.restore()
        }

        // 3. listPageBySavedAtCursor 第一页
        const savedAtPage = await medianMs(RUNS, () =>
          memoryItemRepository.listPageBySavedAtCursor({
            type: 'text_excerpt',
            limit: PAGE_SIZE,
            sort: 'newest'
          })
        )

        // 4. listActiveExcerptIdsPageBySavedAtCursor 第一页
        const excerptIdsPage = await medianMs(RUNS, () =>
          memoryItemRepository.listActiveExcerptIdsPageBySavedAtCursor({
            limit: PAGE_SIZE,
            sort: 'newest'
          })
        )

        // 5. getActiveUrlAndCountSummaryLightweight（同步全选/统计）
        const summary = await medianMs(RUNS, () =>
          memoryItemRepository.getActiveUrlAndCountSummaryLightweight()
        )

        // 6. hasAnyActiveByOwner
        const hasAny = await medianMs(RUNS, () => memoryItemRepository.hasAnyActiveByOwner())

        return {
          listFirst,
          listReadsPerRun: listSpy.cursorValueReads / RUNS,
          countExcerpt,
          countAll,
          countLight,
          countGetAllCalls,
          countIdbCountCalls,
          savedAtPage,
          excerptIdsPage,
          summary,
          hasAny
        }
      }

      const baseline = await measureScenario(0)
      const heavyTombstone = await measureScenario(50_000)

      // 正确性断言：结果条目、顺序、总数 100% 一致，零墓碑泄漏
      expect(heavyTombstone.listFirst.last.map(i => i.id)).toEqual(
        baseline.listFirst.last.map(i => i.id)
      )
      expect(heavyTombstone.listFirst.last).toHaveLength(50)
      expect(heavyTombstone.listFirst.last.every(i => i.deletedAt == null)).toBe(true)
      expect(heavyTombstone.countExcerpt.last).toBe(50)
      expect(heavyTombstone.countAll.last).toBe(100)
      expect(heavyTombstone.countLight.last).toBe(50)
      expect(heavyTombstone.savedAtPage.last.items.map(i => i.id)).toEqual(
        baseline.savedAtPage.last.items.map(i => i.id)
      )
      expect(heavyTombstone.excerptIdsPage.last.ids).toEqual(baseline.excerptIdsPage.last.ids)
      expect(heavyTombstone.summary.last.activeMemoryCount).toBe(100)
      expect(heavyTombstone.summary.last.activeExcerptCount).toBe(50)
      expect(heavyTombstone.summary.last.activeMemoryUrls.size).toBe(100)
      expect(heavyTombstone.hasAny.last).toBe(true)

      // 复杂度断言：50,000 墓碑下 list 只读 50 条活条目，count 走 index.count() 零 getAll
      expect(heavyTombstone.listReadsPerRun).toBe(PAGE_SIZE)
      expect(heavyTombstone.countGetAllCalls).toBe(0)
      expect(heavyTombstone.countIdbCountCalls).toBeGreaterThanOrEqual(RUNS * 3)

      // 耗时量级同阶断言：50,000 墓碑下首屏 list 与 count 均保持毫秒级（与 0 墓碑同阶）
      expect(heavyTombstone.listFirst.median).toBeLessThan(
        Math.max(50, baseline.listFirst.median * 5)
      )
      expect(heavyTombstone.countExcerpt.median).toBeLessThan(
        Math.max(20, baseline.countExcerpt.median * 5)
      )
      expect(heavyTombstone.savedAtPage.median).toBeLessThan(
        Math.max(50, baseline.savedAtPage.median * 5)
      )
      expect(heavyTombstone.summary.median).toBeLessThan(Math.max(50, baseline.summary.median * 5))

      console.info('[2-102-11 heavy-tombstone bench]', {
        baseline_100a_0t: {
          listPage1Ms: Number(baseline.listFirst.median.toFixed(2)),
          listReadsPerRun: baseline.listReadsPerRun,
          countExcerptMs: Number(baseline.countExcerpt.median.toFixed(2)),
          countAllMs: Number(baseline.countAll.median.toFixed(2)),
          countLightMs: Number(baseline.countLight.median.toFixed(2)),
          savedAtPage1Ms: Number(baseline.savedAtPage.median.toFixed(2)),
          excerptIdsPage1Ms: Number(baseline.excerptIdsPage.median.toFixed(2)),
          summaryMs: Number(baseline.summary.median.toFixed(2)),
          hasAnyMs: Number(baseline.hasAny.median.toFixed(2))
        },
        heavy_100a_50000t: {
          listPage1Ms: Number(heavyTombstone.listFirst.median.toFixed(2)),
          listReadsPerRun: heavyTombstone.listReadsPerRun,
          countExcerptMs: Number(heavyTombstone.countExcerpt.median.toFixed(2)),
          countAllMs: Number(heavyTombstone.countAll.median.toFixed(2)),
          countLightMs: Number(heavyTombstone.countLight.median.toFixed(2)),
          savedAtPage1Ms: Number(heavyTombstone.savedAtPage.median.toFixed(2)),
          excerptIdsPage1Ms: Number(heavyTombstone.excerptIdsPage.median.toFixed(2)),
          summaryMs: Number(heavyTombstone.summary.median.toFixed(2)),
          hasAnyMs: Number(heavyTombstone.hasAny.median.toFixed(2))
        }
      })
    }
  )

  it(
    '5) 50,000 活条目形态不回归：首屏 list / savedAt 游标 O(pageSize) 且 countActive O(log N)',
    { timeout: 120_000 },
    async () => {
      const PAGE_SIZE = 50
      const RUNS = 5

      await clearDatabases()
      await seedTombstoneFixture({
        activeCount: 50_000,
        tombstoneCount: 0,
        markActiveMetaReady: true,
        markSavedAtMetaReady: true,
        includeActiveSparseKeys: true
      })

      // 预热
      await memoryItemRepository.listByOwner({
        type: 'text_excerpt',
        limit: PAGE_SIZE,
        sort: 'newest'
      })

      const spy = spyIdbIndexOps()
      let listPage1: Awaited<ReturnType<typeof medianMs<MemoryItem[]>>>
      let countAll: Awaited<ReturnType<typeof medianMs<number>>>
      let countExcerpt: Awaited<ReturnType<typeof medianMs<number>>>
      let savedAtPage1: Awaited<
        ReturnType<
          typeof medianMs<Awaited<ReturnType<typeof memoryItemRepository.listPageBySavedAtCursor>>>
        >
      >
      try {
        listPage1 = await medianMs(RUNS, () =>
          memoryItemRepository.listByOwner({
            type: 'text_excerpt',
            limit: PAGE_SIZE,
            sort: 'newest'
          })
        )
        countAll = await medianMs(RUNS, () => memoryItemRepository.countActiveByOwner())
        countExcerpt = await medianMs(RUNS, () =>
          memoryItemRepository.countActiveByOwner('text_excerpt')
        )
        savedAtPage1 = await medianMs(RUNS, () =>
          memoryItemRepository.listPageBySavedAtCursor({
            type: 'text_excerpt',
            limit: PAGE_SIZE,
            sort: 'newest'
          })
        )
      } finally {
        spy.restore()
      }

      expect(listPage1.last).toHaveLength(PAGE_SIZE)
      expect(countAll.last).toBe(50_000)
      expect(countExcerpt.last).toBe(25_000)
      expect(savedAtPage1.last.items).toHaveLength(PAGE_SIZE)
      expect(spy.getAllSpy).not.toHaveBeenCalled()
      // 每次 list + savedAtPage1 合计 ≤ 102 次游标读
      expect(spy.cursorValueReads / RUNS).toBeLessThanOrEqual(PAGE_SIZE * 2 + 2)
      expect(listPage1.median).toBeLessThan(100)
      expect(countAll.median).toBeLessThan(50)
      expect(countExcerpt.median).toBeLessThan(50)

      console.info('[2-102-11 50k-active bench]', {
        listPage1Ms: Number(listPage1.median.toFixed(2)),
        savedAtPage1Ms: Number(savedAtPage1.median.toFixed(2)),
        countAllMs: Number(countAll.median.toFixed(2)),
        countExcerptMs: Number(countExcerpt.median.toFixed(2)),
        readsPerRun: spy.cursorValueReads / RUNS
      })
    }
  )
})
