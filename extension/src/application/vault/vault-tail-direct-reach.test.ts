/**
 * 9-102-3 尾部直达反例测试（仓储层 / 联合分页服务 / 搜索锚点 / 高墓碑占比）：
 * 1. 尾部直达内容与全集顺序翻页末尾 100% 一致（单类型 updatedAt + 全部并集 savedAt + 搜索 anchor='tail'）
 * 2. 尾部向上游标接续（beforeCursor / direction='backward' + prependVaultUnionPrevPage）零重复零漏
 * 3. 高墓碑占比形态（2,000 条墓碑 + 60 条活条目，墓碑时间覆盖前后两端）：尾部直达走稀疏活条目索引，零墓碑扫描阻塞
 */

import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  invalidateBookmarkVaultTreeCache,
  rememberBookmarkVaultTreeBuild
} from '@/application/memory/bookmark-vault-tree-cache'
import { invalidateVaultUnionBookmarkCache } from '@/application/vault/vault-union-bookmark-cache'
import { listVaultUnionPage } from '@/application/vault/vault-union-page-service'
import { searchVaultByOmniboxKeyword } from '@/application/vault/vault-keyword-search'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import {
  BOOKMARK_VAULT_INDEX_VERSION,
  computeBookmarkVaultStructureHash,
  type BookmarkVaultIndex,
  type BookmarkVaultIndexNode
} from '@/core/memory/bookmark-vault-index'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { VaultUnionCursor } from '@/core/memory/vault-union-cursor-merge'
import {
  ACTIVE_INDEX_BACKFILL_META_STORE,
  ACTIVE_INDEX_BACKFILL_SCHEMA_VERSION,
  MEMORY_ITEM_STORE,
  SAVED_AT_BACKFILL_META_STORE,
  SAVED_AT_BACKFILL_SCHEMA_VERSION
} from '@/infrastructure/indexeddb/constants'
import { indexedDBManager } from '@/infrastructure/indexeddb/manager'
import { resetMemoryDatabaseInitializationForTests } from '@/infrastructure/indexeddb/memory-db'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import {
  applyVaultUnionTailPage,
  canLoadPrevVaultUnionPage,
  prependVaultUnionPrevPage
} from '@/pages/vault/vault-union-pagination'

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
  localProfileId: '91023000-0000-4000-8000-000000000001',
  createdAt: '2026-07-22T05:00:00.000Z',
  schemaVersion: 1
}
const ownerId = localProfile.localProfileId

function seedBookmarkTreeCache(bookmarkNodes: BookmarkVaultIndexNode[]): void {
  const folder: BookmarkVaultIndexNode = {
    chromeId: 'folder-1',
    parentId: null,
    kind: 'folder',
    title: 'Bookmarks Bar',
    childIds: bookmarkNodes.map(n => n.chromeId),
    hasNote: false
  }
  const index: BookmarkVaultIndex = {
    version: BOOKMARK_VAULT_INDEX_VERSION,
    nodes: [folder, ...bookmarkNodes],
    rootIds: ['folder-1'],
    bookmarkCount: bookmarkNodes.length
  }
  const structureHash = computeBookmarkVaultStructureHash(index)
  rememberBookmarkVaultTreeBuild(index, structureHash)
}

async function clearDatabases(): Promise<void> {
  resetMemoryDatabaseInitializationForTests()
  indexedDBManager.close()
  invalidateBookmarkVaultTreeCache()
  invalidateVaultUnionBookmarkCache()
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

function makeRecord(options: {
  index: number
  type: 'text_excerpt' | 'bookmark'
  savedIso: string
  updatedIso: string
  deletedAt: string | null
  keywordTag?: string
}): MemoryItem {
  const idHex = options.index.toString(16).padStart(12, '0')
  const id = `91023000-0000-4000-8000-${idHex}`
  const sparse =
    options.deletedAt == null
      ? {
          activeUpdatedAt: options.updatedIso,
          activeSavedAt: options.savedIso
        }
      : {}
  const tag = options.keywordTag ?? 'tailcheck'
  if (options.type === 'bookmark') {
    const url = testUrl(`bm/${options.index}`)
    return {
      id,
      ownerId,
      sourceLocalProfileId: ownerId,
      type: 'bookmark',
      payload: {
        title: `Bookmark ${tag} #${options.index}`,
        url,
        domain: 'example.com',
        chromeCreatedAt: options.savedIso
      },
      clues: {
        title: `Bookmark ${tag} #${options.index}`,
        sourceUrl: url,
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
  const url = testUrl(`ex/${options.index}`)
  return {
    id,
    ownerId,
    sourceLocalProfileId: ownerId,
    type: 'text_excerpt',
    payload: {
      selectedText: `Excerpt ${tag} body #${options.index}`,
      pageTitle: `Excerpt ${tag} #${options.index}`,
      sourceUrl: url,
      domain: 'example.com',
      dedupeSourceKey: url
    },
    clues: {
      title: `Excerpt ${tag} #${options.index}`,
      textExcerpt: `Excerpt ${tag} body #${options.index}`,
      sourceUrl: url,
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

async function seedItems(records: readonly MemoryItem[]): Promise<void> {
  await memoryItemRepository.ensureReady()
  const BATCH = 1000
  for (let start = 0; start < records.length; start += BATCH) {
    const slice = records.slice(start, start + BATCH)
    await indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readwrite', async tx => {
      const store = tx.objectStore(MEMORY_ITEM_STORE)
      for (const rec of slice) {
        store.put(rec)
      }
    })
  }
  const activeCount = records.filter(r => r.deletedAt == null).length
  await indexedDBManager.withTransaction(
    [SAVED_AT_BACKFILL_META_STORE, ACTIVE_INDEX_BACKFILL_META_STORE],
    'readwrite',
    async tx => {
      const nowIso = new Date().toISOString()
      tx.objectStore(SAVED_AT_BACKFILL_META_STORE).put({
        ownerId,
        schemaVersion: SAVED_AT_BACKFILL_SCHEMA_VERSION,
        completedAt: nowIso,
        updatedCount: records.length,
        scannedCount: records.length
      })
      tx.objectStore(ACTIVE_INDEX_BACKFILL_META_STORE).put({
        ownerId,
        schemaVersion: ACTIVE_INDEX_BACKFILL_SCHEMA_VERSION,
        completedAt: nowIso,
        updatedCount: activeCount,
        scannedCount: records.length
      })
    }
  )
}

function spyIdbCursorReads() {
  let cursorValueReads = 0
  const origOpenCursor = IDBIndex.prototype.openCursor
  const spy = vi.spyOn(IDBIndex.prototype, 'openCursor').mockImplementation(function (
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
  return {
    get reads() {
      return cursorValueReads
    },
    restore() {
      spy.mockRestore()
    }
  }
}

describe('9-102-3 尾部直达与向上游标接续反例测试', () => {
  beforeEach(async () => {
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [LOCAL_PROFILE_STORAGE_KEY]: localProfile
      })
    )
    await clearDatabases()
  })

  it('单类型（text_excerpt）尾页直达 + 向上游标接续：尾页与全集末尾一致，全量反扫零重复零漏', async () => {
    const baseMs = Date.UTC(2026, 0, 1, 0, 0, 0, 0)
    const records: MemoryItem[] = []
    for (let i = 0; i < 65; i += 1) {
      // 故意构造部分同秒时间戳，验证 (updatedAt, id) 复合边界不漏不重
      const ts = new Date(baseMs + Math.floor(i / 3) * 1000).toISOString()
      records.push(
        makeRecord({
          index: i,
          type: 'text_excerpt',
          savedIso: ts,
          updatedIso: ts,
          deletedAt: null
        })
      )
    }
    await seedItems(records)

    const fullForward = await memoryItemRepository.listByOwner({
      type: 'text_excerpt',
      limit: 100,
      sort: 'newest'
    })
    expect(fullForward).toHaveLength(65)

    // 1. 尾页直达（limit=20）：必须与全集最后 20 条完全一致
    const tail = await memoryItemRepository.listTailOrPrevPageByUpdatedAt({
      type: 'text_excerpt',
      limit: 20,
      sort: 'newest'
    })
    expect(await memoryItemRepository.isActiveIndexReady(ownerId)).toBe(true)
    expect(tail.items.map(i => i.id)).toEqual(fullForward.slice(-20).map(i => i.id))
    expect(tail.hasPrev).toBe(true)
    expect(tail.prevCursor).not.toBeNull()

    // 2. 从尾页逐页向上接续直至头部：拼回全集零重复零漏
    let collected: MemoryItem[] = [...tail.items]
    let cursor = tail.prevCursor
    let hasPrev = tail.hasPrev
    let guard = 0
    while (hasPrev && cursor) {
      guard += 1
      expect(guard).toBeLessThan(20)
      const prev = await memoryItemRepository.listTailOrPrevPageByUpdatedAt({
        type: 'text_excerpt',
        limit: 20,
        sort: 'newest',
        beforeCursor: cursor
      })
      collected = [...prev.items, ...collected]
      cursor = prev.prevCursor
      hasPrev = prev.hasPrev
    }

    expect(collected).toHaveLength(65)
    expect(new Set(collected.map(i => i.id)).size).toBe(65)
    expect(collected.map(i => i.id)).toEqual(fullForward.map(i => i.id))
  })

  it('全部并集（Memory ∪ Chrome 书签）尾页直达 + 向上游标接续：含同时间戳 tie-break，零重复零漏', async () => {
    const baseMs = Date.UTC(2026, 2, 1, 0, 0, 0, 0)
    const records: MemoryItem[] = []
    for (let i = 0; i < 45; i += 1) {
      const ts = new Date(baseMs + i * 2000).toISOString()
      records.push(
        makeRecord({
          index: i,
          type: i % 3 === 0 ? 'bookmark' : 'text_excerpt',
          savedIso: ts,
          updatedIso: ts,
          deletedAt: null
        })
      )
    }
    await seedItems(records)

    // 构造 35 条未入库 Chrome 书签，部分与 Memory 同 savedAt 触发 tie-break
    const bookmarkNodes: BookmarkVaultIndexNode[] = Array.from({ length: 35 }, (_, i) => ({
      chromeId: `cb-${i}`,
      parentId: 'folder-1',
      kind: 'bookmark',
      title: `Chrome BM #${i}`,
      url: testUrl(`chrome-only/${i}`),
      childIds: [],
      hasNote: false,
      savedAt: new Date(baseMs + i * 2000).toISOString()
    }))
    seedBookmarkTreeCache(bookmarkNodes)

    // 先正向翻完取得权威全集顺序
    const forwardAll: MemoryItem[] = []
    let fwdCursor: VaultUnionCursor | null = null
    let fwdHasMore = true
    while (fwdHasMore) {
      const page = await listVaultUnionPage({
        limit: 25,
        cursor: fwdCursor,
        sort: 'newest'
      })
      forwardAll.push(...page.items)
      fwdCursor = page.nextCursor
      fwdHasMore = page.hasMore
    }
    expect(forwardAll).toHaveLength(80)

    // 尾部直达（1 次请求，direction='backward', cursor=null）
    const tailRes = await listVaultUnionPage({
      limit: 25,
      cursor: null,
      sort: 'newest',
      direction: 'backward'
    })
    let state = applyVaultUnionTailPage({ ok: true, ...tailRes }, 'newest')
    expect(state.items.map(i => i.id)).toEqual(forwardAll.slice(-25).map(i => i.id))
    expect(state.hasMore).toBe(false)
    expect(state.hasPrev).toBe(true)
    expect(state.windowStartIndex).toBe(55)

    // 向上接续直到顶部
    let guard = 0
    while (canLoadPrevVaultUnionPage(state)) {
      guard += 1
      expect(guard).toBeLessThan(10)
      const prevRes = await listVaultUnionPage({
        limit: 25,
        cursor: state.prevCursor,
        sort: 'newest',
        direction: 'backward'
      })
      state = prependVaultUnionPrevPage(state, { ok: true, ...prevRes })
    }

    expect(state.windowStartIndex).toBe(0)
    expect(state.hasPrev).toBe(false)
    expect(state.items).toHaveLength(80)
    expect(new Set(state.items.map(i => i.id)).size).toBe(80)
    expect(state.items.map(i => i.id)).toEqual(forwardAll.map(i => i.id))
  })

  it('搜索态 anchor=tail 直达尾页与 windowStartIndex / hasPrev 语义正确', async () => {
    const baseMs = Date.UTC(2026, 3, 1, 0, 0, 0, 0)
    const records: MemoryItem[] = Array.from({ length: 50 }, (_, i) => {
      const ts = new Date(baseMs + i * 1000).toISOString()
      return makeRecord({
        index: i,
        type: 'text_excerpt',
        savedIso: ts,
        updatedIso: ts,
        deletedAt: null,
        keywordTag: 'quantum'
      })
    })
    await seedItems(records)

    const full = await searchVaultByOmniboxKeyword({
      query: 'quantum',
      limit: 100,
      offset: 0,
      includeChromeBookmarkLeaves: false
    })
    expect(full.total).toBe(50)

    const tail = await searchVaultByOmniboxKeyword({
      query: 'quantum',
      limit: 15,
      offset: 0,
      anchor: 'tail',
      includeChromeBookmarkLeaves: false
    })
    expect(tail.total).toBe(50)
    expect(tail.windowStartIndex).toBe(35)
    expect(tail.hasPrev).toBe(true)
    expect(tail.items.map(i => i.id)).toEqual(full.items.slice(35).map(i => i.id))
  })

  it('高墓碑占比形态（2,000 墓碑覆盖最早与最晚两端 + 60 活条目）：尾页直达零墓碑扫描阻塞', async () => {
    const oldestTombBaseMs = Date.UTC(2024, 0, 1, 0, 0, 0, 0)
    const activeBaseMs = Date.UTC(2025, 6, 1, 0, 0, 0, 0)
    const newestTombBaseMs = Date.UTC(2026, 6, 1, 0, 0, 0, 0)
    const records: MemoryItem[] = []
    let idx = 0

    // 1,000 条极旧墓碑（最坏情况：直接堵在尾页反向游标最前面！）
    for (let i = 0; i < 1000; i += 1) {
      const ts = new Date(oldestTombBaseMs + i * 1000).toISOString()
      records.push(
        makeRecord({
          index: idx++,
          type: 'text_excerpt',
          savedIso: ts,
          updatedIso: ts,
          deletedAt: ts
        })
      )
    }
    // 60 条活条目
    for (let i = 0; i < 60; i += 1) {
      const ts = new Date(activeBaseMs + i * 1000).toISOString()
      records.push(
        makeRecord({
          index: idx++,
          type: 'text_excerpt',
          savedIso: ts,
          updatedIso: ts,
          deletedAt: null
        })
      )
    }
    // 1,000 条极新墓碑
    for (let i = 0; i < 1000; i += 1) {
      const ts = new Date(newestTombBaseMs + i * 1000).toISOString()
      records.push(
        makeRecord({
          index: idx++,
          type: 'text_excerpt',
          savedIso: ts,
          updatedIso: ts,
          deletedAt: ts
        })
      )
    }
    await seedItems(records)

    const fullActive = await memoryItemRepository.listByOwner({
      type: 'text_excerpt',
      limit: 100,
      sort: 'newest'
    })
    expect(fullActive).toHaveLength(60)

    const spy = spyIdbCursorReads()
    let tail: Awaited<ReturnType<typeof memoryItemRepository.listTailOrPrevPageByUpdatedAt>>
    try {
      tail = await memoryItemRepository.listTailOrPrevPageByUpdatedAt({
        type: 'text_excerpt',
        limit: 20,
        sort: 'newest'
      })
    } finally {
      spy.restore()
    }

    expect(await memoryItemRepository.isActiveIndexReady(ownerId)).toBe(true)
    expect(tail.items).toHaveLength(20)
    expect(tail.items.every(i => i.deletedAt == null)).toBe(true)
    expect(tail.items.map(i => i.id)).toEqual(fullActive.slice(-20).map(i => i.id))
    // 走稀疏活条目索引：只读 limit+1=21 条，绝不扫描 1,000 条极旧墓碑
    expect(spy.reads).toBeLessThanOrEqual(21)

    // 并集层 direction='backward' 同样走稀疏索引不被极旧墓碑堵
    seedBookmarkTreeCache([])
    const unionSpy = spyIdbCursorReads()
    let unionTail: Awaited<ReturnType<typeof listVaultUnionPage>>
    try {
      unionTail = await listVaultUnionPage({
        limit: 20,
        cursor: null,
        sort: 'newest',
        direction: 'backward'
      })
    } finally {
      unionSpy.restore()
    }
    expect(unionTail.items).toHaveLength(20)
    expect(unionTail.items.map(i => i.id)).toEqual(fullActive.slice(-20).map(i => i.id))
    expect(unionSpy.reads).toBeLessThanOrEqual(21)
  })
})
