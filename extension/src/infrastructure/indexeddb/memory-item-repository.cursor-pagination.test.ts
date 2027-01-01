import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import { MEMORY_ITEM_STORE } from '@/infrastructure/indexeddb/constants'
import { indexedDBManager } from '@/infrastructure/indexeddb/manager'
import { resetMemoryDatabaseInitializationForTests } from '@/infrastructure/indexeddb/memory-db'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'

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
      const keyList = Array.isArray(keys) ? keys : [keys]
      for (const key of keyList) {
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

/** 直接单事务灌库（跳过单条 put 副作用，供万级分页量测）。 */
async function seedBookmarksDirect(
  count: number,
  options: {
    softDeletedIndices?: ReadonlySet<number>
    queryMatchEvery?: number
    queryToken?: string
  } = {}
): Promise<void> {
  await memoryItemRepository.ensureReady()
  const ownerId = localProfile.localProfileId
  const baseMs = Date.UTC(2025, 0, 1, 0, 0, 0, 0)
  const softDeleted = options.softDeletedIndices
  const queryEvery = options.queryMatchEvery ?? 0
  const queryToken = options.queryToken ?? 'hotneedle'
  const urlPrefix = ['https:', '', 'example.com', 'p'].join('/')

  await indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readwrite', async transaction => {
    const store = transaction.objectStore(MEMORY_ITEM_STORE)
    for (let index = 0; index < count; index += 1) {
      const iso = new Date(baseMs + index * 1000).toISOString()
      const isMatch = queryEvery > 0 && index % queryEvery === 0
      const item: MemoryItem = createBookmarkMemoryItem({
        ownerId,
        sourceLocalProfileId: ownerId,
        payload: {
          title: isMatch ? `Item ${index} ${queryToken}` : `Item ${index}`,
          url: `${urlPrefix}/${index}`
        },
        now: () => iso
      })
      const record: MemoryItem = softDeleted?.has(index) ? { ...item, deletedAt: iso } : item
      store.put(record)
    }
  })
}

/** 统计单次 listByOwner 期间 IDB 索引游标实际读取条数、advance 调用与 getAll 调用。 */
function spyIdbCursorReads() {
  let cursorValueReads = 0
  const advanceArgs: number[] = []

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

  const origAdvance = IDBCursor.prototype.advance
  const advanceSpy = vi.spyOn(IDBCursor.prototype, 'advance').mockImplementation(function (
    this: IDBCursor,
    count: number
  ) {
    advanceArgs.push(count)
    return origAdvance.call(this, count)
  })

  const getAllSpy = vi.spyOn(IDBIndex.prototype, 'getAll')

  return {
    get cursorValueReads() {
      return cursorValueReads
    },
    advanceArgs,
    getAllSpy,
    restore() {
      openCursorSpy.mockRestore()
      advanceSpy.mockRestore()
      getAllSpy.mockRestore()
    }
  }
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

describe('listByOwner 游标分页下推（0101-24）', () => {
  beforeEach(async () => {
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [LOCAL_PROFILE_STORAGE_KEY]: localProfile
      })
    )
    await clearDatabases()
  })

  it('limit=0 立即返回空数组且零 IDB 读', async () => {
    await seedBookmarksDirect(10)
    const spy = spyIdbCursorReads()
    try {
      const items = await memoryItemRepository.listByOwner({ limit: 0 })
      expect(items).toEqual([])
      expect(spy.cursorValueReads).toBe(0)
      expect(spy.getAllSpy).not.toHaveBeenCalled()
    } finally {
      spy.restore()
    }
  })

  it('软删窗口续读补齐：首屏窗口内含 40 条软删仍返回满页 200 条活数据且不走 getAll', async () => {
    const softDeleted = new Set<number>()
    for (let i = 0; i < 40; i += 1) {
      softDeleted.add(499 - i * 2)
    }
    await seedBookmarksDirect(500, { softDeletedIndices: softDeleted })

    const spy = spyIdbCursorReads()
    try {
      const page = await memoryItemRepository.listByOwner({
        type: 'bookmark',
        limit: 200,
        offset: 0
      })
      expect(page).toHaveLength(200)
      expect(page.every(item => item.deletedAt == null)).toBe(true)
      expect(spy.cursorValueReads).toBe(240)
      expect(spy.cursorValueReads).toBeLessThanOrEqual(2 * 200)
      expect(spy.getAllSpy).not.toHaveBeenCalled()
    } finally {
      spy.restore()
    }
  })

  it('软删窗口续读补齐：翻页 offset=200 窗口内含 40 条软删仍返回 200 条活数据且 IDB 读 ≤ 2×200', async () => {
    const softDeleted = new Set<number>()
    for (let i = 0; i < 40; i += 1) {
      softDeleted.add(799 - i * 2)
    }
    await seedBookmarksDirect(1000, { softDeletedIndices: softDeleted })

    const spy = spyIdbCursorReads()
    try {
      const page = await memoryItemRepository.listByOwner({
        type: 'bookmark',
        limit: 200,
        offset: 200
      })
      expect(page).toHaveLength(200)
      expect(page.every(item => item.deletedAt == null)).toBe(true)
      expect(spy.advanceArgs).toEqual([200])
      expect(spy.cursorValueReads).toBe(241)
      expect(spy.cursorValueReads).toBeLessThanOrEqual(2 * 200)
      expect(spy.getAllSpy).not.toHaveBeenCalled()
    } finally {
      spy.restore()
    }
  })

  it('includeDeleted=true + offset 走 advance(offset) 且包含软删行', async () => {
    const softDeleted = new Set<number>([499, 498, 497])
    await seedBookmarksDirect(500, { softDeletedIndices: softDeleted })

    const spy = spyIdbCursorReads()
    try {
      const page = await memoryItemRepository.listByOwner({
        type: 'bookmark',
        includeDeleted: true,
        offset: 100,
        limit: 20
      })
      expect(page).toHaveLength(20)
      expect(spy.advanceArgs).toEqual([100])
      expect(spy.cursorValueReads).toBe(21)
      expect(spy.getAllSpy).not.toHaveBeenCalled()
    } finally {
      spy.restore()
    }
  })

  it('sort=oldest + offset/limit 走正序游标 advance(offset) 并早停', async () => {
    await seedBookmarksDirect(1000)

    const spy = spyIdbCursorReads()
    try {
      const page = await memoryItemRepository.listByOwner({
        type: 'bookmark',
        sort: 'oldest',
        offset: 200,
        limit: 50
      })
      expect(page).toHaveLength(50)
      expect(page[0]?.type === 'bookmark' && page[0].payload.title).toBe('Item 200')
      expect(page[49]?.type === 'bookmark' && page[49].payload.title).toBe('Item 249')
      expect(spy.advanceArgs).toEqual([200])
      expect(spy.cursorValueReads).toBe(51)
      expect(spy.getAllSpy).not.toHaveBeenCalled()
    } finally {
      spy.restore()
    }
  })

  it('query 扫描凑满 offset+limit 立即早停，不扫全库', async () => {
    await seedBookmarksDirect(2000, { queryMatchEvery: 2, queryToken: 'earlystopneedle' })

    const spy = spyIdbCursorReads()
    try {
      const page = await memoryItemRepository.listByOwner({
        type: 'bookmark',
        query: 'earlystopneedle',
        offset: 10,
        limit: 20
      })
      expect(page).toHaveLength(20)
      expect(spy.cursorValueReads).toBeLessThanOrEqual(65)
      expect(spy.getAllSpy).not.toHaveBeenCalled()
    } finally {
      spy.restore()
    }
  })

  it(
    '5 万条 vs 1 万条库：首屏/翻页 IDB 读 ≤ 2×200 条且耗时比 < 1.5×',
    // 全仓并行/本机 watch 叠载时中位耗时比易抖；读数硬断言仍每轮必过，耗时比允许重试。
    { timeout: 30_000, retry: 2 },
    async () => {
      const PAGE_SIZE = 200
      const RUNS = 3

      async function measureDb(total: number) {
        await clearDatabases()
        await seedBookmarksDirect(total, { queryMatchEvery: 2, queryToken: 'hotneedle' })

        // 预热 1 次消除首次 JIT/事务初始化抖动
        await memoryItemRepository.listByOwner({ limit: PAGE_SIZE, offset: 0 })
        await memoryItemRepository.listByOwner({ limit: PAGE_SIZE, offset: PAGE_SIZE })

        const measurePage = async (offset: number, runs: number) => {
          const times: number[] = []
          let lastReads = 0
          let lastAdvance: number[] = []
          let firstTitle = ''
          let lastTitle = ''

          for (let run = 0; run < runs; run += 1) {
            const spy = spyIdbCursorReads()
            try {
              const t0 = performance.now()
              const rows = await memoryItemRepository.listByOwner({
                limit: PAGE_SIZE,
                offset
              })
              const elapsed = performance.now() - t0
              times.push(elapsed)
              lastReads = spy.cursorValueReads
              lastAdvance = [...spy.advanceArgs]
              expect(rows).toHaveLength(PAGE_SIZE)
              expect(spy.getAllSpy).not.toHaveBeenCalled()
              const firstRow = rows[0]
              const lastRow = rows[rows.length - 1]
              firstTitle = firstRow?.type === 'bookmark' ? firstRow.payload.title : ''
              lastTitle = lastRow?.type === 'bookmark' ? lastRow.payload.title : ''
            } finally {
              spy.restore()
            }
          }

          times.sort((a, b) => a - b)
          const medianMs = times[Math.floor(times.length / 2)]!
          return { medianMs, reads: lastReads, advanceArgs: lastAdvance, firstTitle, lastTitle }
        }

        const firstPage = await measurePage(0, RUNS)
        const secondPage = await measurePage(PAGE_SIZE, RUNS)
        const deepPage = await measurePage(2000, 1)

        const querySpy = spyIdbCursorReads()
        let queryReads = 0
        try {
          const matched = await memoryItemRepository.listByOwner({
            query: 'hotneedle',
            limit: PAGE_SIZE,
            offset: 0
          })
          expect(matched).toHaveLength(PAGE_SIZE)
          queryReads = querySpy.cursorValueReads
        } finally {
          querySpy.restore()
        }

        return { firstPage, secondPage, deepPage, queryReads }
      }

      const bench10k = await measureDb(10_000)
      const bench50k = await measureDb(50_000)

      expect(bench50k.firstPage.firstTitle).toContain('Item 49999')
      expect(bench50k.firstPage.lastTitle).toContain('Item 49800')
      expect(bench50k.secondPage.firstTitle).toContain('Item 49799')
      expect(bench50k.secondPage.lastTitle).toContain('Item 49600')
      expect(bench50k.deepPage.firstTitle).toContain('Item 47999')
      expect(bench50k.deepPage.lastTitle).toContain('Item 47800')

      expect(bench50k.firstPage.reads).toBeLessThanOrEqual(2 * PAGE_SIZE)
      expect(bench50k.secondPage.reads).toBeLessThanOrEqual(2 * PAGE_SIZE)
      expect(bench50k.deepPage.reads).toBeLessThanOrEqual(2 * PAGE_SIZE)
      expect(bench50k.secondPage.advanceArgs).toEqual([PAGE_SIZE])
      expect(bench50k.deepPage.advanceArgs).toEqual([2000])
      expect(bench50k.queryReads).toBeLessThanOrEqual(2 * PAGE_SIZE)

      const firstRatio = (bench50k.firstPage.medianMs + 0.5) / (bench10k.firstPage.medianMs + 0.5)
      const secondRatio =
        (bench50k.secondPage.medianMs + 0.5) / (bench10k.secondPage.medianMs + 0.5)

      console.info('[0101-24 bench]', {
        bench10k: {
          firstMs: Number(bench10k.firstPage.medianMs.toFixed(2)),
          firstReads: bench10k.firstPage.reads,
          secondMs: Number(bench10k.secondPage.medianMs.toFixed(2)),
          secondReads: bench10k.secondPage.reads,
          deepMs: Number(bench10k.deepPage.medianMs.toFixed(2)),
          deepReads: bench10k.deepPage.reads,
          queryReads: bench10k.queryReads
        },
        bench50k: {
          firstMs: Number(bench50k.firstPage.medianMs.toFixed(2)),
          firstReads: bench50k.firstPage.reads,
          secondMs: Number(bench50k.secondPage.medianMs.toFixed(2)),
          secondReads: bench50k.secondPage.reads,
          deepMs: Number(bench50k.deepPage.medianMs.toFixed(2)),
          deepReads: bench50k.deepPage.reads,
          queryReads: bench50k.queryReads
        },
        firstRatio: Number(firstRatio.toFixed(2)),
        secondRatio: Number(secondRatio.toFixed(2))
      })

      expect(firstRatio).toBeLessThan(1.5)
      expect(secondRatio).toBeLessThan(1.5)
    }
  )
})
