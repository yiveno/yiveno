/**
 * 0101-25 P3：Vault「全部」tab 游标分页状态机单测 + Vault.vue 静态去全量化契约 + 5 万库端到端验收量测。
 */

import 'fake-indexeddb/auto'

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ensureMemoryItemsSavedAtBackfill } from '@/application/memory/ensure-memory-items-saved-at-backfill'
import {
  invalidateBookmarkVaultTreeCache,
  rememberBookmarkVaultTreeBuild
} from '@/application/memory/bookmark-vault-tree-cache'
import { invalidateVaultUnionBookmarkCache } from '@/application/vault/vault-union-bookmark-cache'
import {
  handleListSelectableExcerptIds,
  handleListVaultUnionPage
} from '@/background/handlers/memory-handler'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import {
  BOOKMARK_VAULT_INDEX_VERSION,
  computeBookmarkVaultStructureHash,
  type BookmarkVaultIndex,
  type BookmarkVaultIndexNode
} from '@/core/memory/bookmark-vault-index'
import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import { collectChromeBookmarkLeavesFromIndex } from '@/core/memory/vault-asset-union'
import {
  buildVaultUnionReference,
  normalizeVaultUnionSavedAtIso
} from '@/core/memory/vault-union-cursor-merge'
import type { ListVaultUnionPageSuccessResponse } from '@/core/messaging/memory-messages'
import { MEMORY_DATABASE_NAME, MEMORY_ITEM_STORE } from '@/infrastructure/indexeddb/constants'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { bumpMemoryUrlRevision } from '@/infrastructure/memory/memory-url-revision'
import {
  fetchVaultBatchSelectableExcerptIdsByCursor,
  VAULT_BATCH_SELECT_ALL_CURSOR_LIMIT
} from '@/pages/vault/vault-batch-select-all-query'
import {
  appendVaultUnionNextPage,
  applyVaultUnionFirstPage,
  canLoadMoreVaultUnionPage,
  createEmptyVaultUnionPaginationState,
  removeItemFromVaultUnionState,
  VAULT_UNION_PAGE_LIMIT
} from '@/pages/vault/vault-union-pagination'

type StorageMap = Record<string, unknown>

function testUrl(path: string, host = 'example.com'): string {
  return ['https:', '', host, path].join('/')
}

function createChromeMock(initial: StorageMap = {}) {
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

function buildIndexFromNodes(bookmarkNodes: BookmarkVaultIndexNode[]): BookmarkVaultIndex {
  const folder: BookmarkVaultIndexNode = {
    chromeId: 'folder-1',
    parentId: null,
    kind: 'folder',
    title: 'Bookmarks Bar',
    childIds: bookmarkNodes.map(n => n.chromeId),
    hasNote: false
  }
  return {
    version: BOOKMARK_VAULT_INDEX_VERSION,
    nodes: [folder, ...bookmarkNodes],
    rootIds: ['folder-1'],
    bookmarkCount: bookmarkNodes.length
  }
}

function seedBookmarkTreeCache(bookmarkNodes: BookmarkVaultIndexNode[]): {
  index: BookmarkVaultIndex
  structureHash: string
} {
  const index = buildIndexFromNodes(bookmarkNodes)
  const structureHash = computeBookmarkVaultStructureHash(index)
  rememberBookmarkVaultTreeBuild(index, structureHash)
  return { index, structureHash }
}

async function bulkInsertMemoryItemsFast(items: MemoryItem[]): Promise<void> {
  await initializeMemoryDatabase()
  const BATCH = 2000
  for (let start = 0; start < items.length; start += BATCH) {
    const slice = items.slice(start, start + BATCH)
    await indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readwrite', async transaction => {
      const store = transaction.objectStore(MEMORY_ITEM_STORE)
      for (const item of slice) {
        await requestToPromise(store.put(item))
      }
    })
  }
  bumpMemoryUrlRevision()
}

async function clearDatabases(): Promise<void> {
  resetMemoryDatabaseInitializationForTests()
  indexedDBManager.close()
  invalidateBookmarkVaultTreeCache()
  invalidateVaultUnionBookmarkCache()
  await new Promise<void>(resolveDone => {
    const req = indexedDB.deleteDatabase(MEMORY_DATABASE_NAME)
    req.onsuccess = () => resolveDone()
    req.onerror = () => resolveDone()
    req.onblocked = () => resolveDone()
  })
}

function makeSampleExcerpt(id: string, savedAt: string): MemoryItem {
  const base = createTextExcerptMemoryItem({
    ownerId,
    sourceLocalProfileId: ownerId,
    now: () => savedAt,
    payload: {
      selectedText: `Excerpt ${id}`,
      sourceUrl: testUrl(`ex/${id}`),
      pageTitle: `Title ${id}`
    }
  })
  return { ...base, id, savedAt }
}

function makeSampleBookmark(id: string, savedAt: string): MemoryItem {
  const base = createBookmarkMemoryItem({
    ownerId,
    sourceLocalProfileId: ownerId,
    now: () => savedAt,
    payload: {
      title: `BM ${id}`,
      url: testUrl(`bm/${id}`),
      chromeCreatedAt: savedAt
    }
  })
  return { ...base, id, savedAt }
}

describe('vault-union-pagination state machine', () => {
  it('applies first page, appends next page with id dedup, and handles local removal', () => {
    const empty = createEmptyVaultUnionPaginationState('newest')
    expect(empty.items).toEqual([])
    expect(empty.selectableExcerptCount).toBeNull()
    expect(canLoadMoreVaultUnionPage(empty)).toBe(false)

    const e1 = makeSampleExcerpt('id-1', '2026-08-03T00:00:00.000Z')
    const b2 = makeSampleBookmark('id-2', '2026-08-02T00:00:00.000Z')
    const e3 = makeSampleExcerpt('id-3', '2026-08-01T00:00:00.000Z')

    const page1: ListVaultUnionPageSuccessResponse = {
      ok: true,
      items: [e1, b2],
      nextCursor: {
        memoryCursor: { savedAt: '2026-08-02T00:00:00.000Z', id: 'id-2' },
        bookmarkCursor: null
      },
      hasMore: true,
      total: 3,
      selectableExcerptCount: 2,
      bookmarkStructureHash: 'hash-1',
      memoryUrlRevision: 1
    }

    const s1 = applyVaultUnionFirstPage(page1, 'newest')
    expect(s1.items.map(i => i.id)).toEqual(['id-1', 'id-2'])
    expect(s1.total).toBe(3)
    expect(s1.selectableExcerptCount).toBe(2)
    expect(canLoadMoreVaultUnionPage(s1)).toBe(true)

    // Page 2 intentionally repeats id-2 to simulate concurrent write overlap
    const page2: ListVaultUnionPageSuccessResponse = {
      ok: true,
      items: [b2, e3],
      nextCursor: null,
      hasMore: false,
      total: 3,
      selectableExcerptCount: 2,
      bookmarkStructureHash: 'hash-1',
      memoryUrlRevision: 1
    }

    const s2 = appendVaultUnionNextPage(s1, page2)
    expect(s2.items.map(i => i.id)).toEqual(['id-1', 'id-2', 'id-3'])
    expect(canLoadMoreVaultUnionPage(s2)).toBe(false)

    // Removing a bookmark decrements total only, not selectableExcerptCount
    const s3 = removeItemFromVaultUnionState(s2, 'id-2')
    expect(s3.items.map(i => i.id)).toEqual(['id-1', 'id-3'])
    expect(s3.total).toBe(2)
    expect(s3.selectableExcerptCount).toBe(2)

    // Removing an excerpt decrements both total and selectableExcerptCount
    const s4 = removeItemFromVaultUnionState(s3, 'id-1')
    expect(s4.items.map(i => i.id)).toEqual(['id-3'])
    expect(s4.total).toBe(1)
    expect(s4.selectableExcerptCount).toBe(1)

    // Removing unknown id is a no-op
    expect(removeItemFromVaultUnionState(s4, 'nonexistent')).toBe(s4)
  })

  it('handles honest empty state and oldest sort', () => {
    const emptyPage: ListVaultUnionPageSuccessResponse = {
      ok: true,
      items: [],
      nextCursor: null,
      hasMore: false,
      total: 0,
      selectableExcerptCount: 0,
      bookmarkStructureHash: 'empty',
      memoryUrlRevision: 0
    }
    const state = applyVaultUnionFirstPage(emptyPage, 'oldest')
    expect(state.items).toEqual([])
    expect(state.total).toBe(0)
    expect(state.selectableExcerptCount).toBe(0)
    expect(state.sort).toBe('oldest')
    expect(canLoadMoreVaultUnionPage(state)).toBe(false)
  })
})

describe('Vault.vue 去全量化静态契约 (0101-25 P3)', () => {
  it('Vault.vue 不再引入 vault-asset-union 全量并集、不调 all: true、走游标分页与全选游标接口', () => {
    const vaultVuePath = resolve(__dirname, 'Vault.vue')
    const source = readFileSync(vaultVuePath, 'utf8')

    expect(source).not.toContain('vault-asset-union')
    expect(source).not.toContain('browseUnionAssets')
    expect(source).not.toContain('listAllMemoryItemsForBrowseUnion')
    expect(source).not.toContain('refreshBrowseUnionFromLoadedSources')
    expect(source).not.toMatch(/all:\s*true/)

    expect(source).toContain('listVaultUnionPage')
    // 全选改 mode+排除集：UI 不再物化 LIST_SELECTABLE / 游标拉 ID
    expect(source).toContain('applyVaultBatchSelectAllOrClearMode')
    expect(source).toContain('deleteVaultBatchSelectionChunk')
    expect(source).not.toContain('fetchVaultBatchSelectableExcerptIdsByCursor')
    expect(source).not.toContain('listSelectableExcerptIds(')
  })
})

describe('5 万库端到端验收：首屏只读一页 + 滚动续页无重复无漏 + oldest 排序 + 全选=全部匹配', () => {
  beforeEach(async () => {
    await clearDatabases()
    const chromeMock = createChromeMock({
      [LOCAL_PROFILE_STORAGE_KEY]: localProfile
    })
    vi.stubGlobal('chrome', {
      storage: chromeMock.storage
    })
    await initializeMemoryDatabase()
  })

  it('50,000 条并集库完整验收与量测', async () => {
    const MEMORY_COUNT = 25_000
    const EXCERPT_COUNT = 15_000
    const CHROME_COUNT = 35_000
    const ALIGNED_COUNT = 5_000
    const OVERLAP_COUNT = 5_000
    const EXPECTED_UNION_TOTAL = 50_000 // 25,000 memory + 25,000 disjoint chrome bookmarks
    const ONE_MB = 1024 * 1024

    const baseMs = Date.parse('2026-01-01T00:00:00.000Z')
    const memoryItems: MemoryItem[] = []
    const expectedExcerptEntries: Array<{ id: string; savedAt: string }> = []

    for (let i = 0; i < MEMORY_COUNT; i += 1) {
      const savedAt = normalizeVaultUnionSavedAtIso(
        new Date(baseMs + Math.floor(i / 5) * 1000).toISOString()
      )
      const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
      const url = testUrl(`mem/${i % 20_000}`)
      if (i < EXCERPT_COUNT) {
        const item = createTextExcerptMemoryItem({
          ownerId,
          sourceLocalProfileId: ownerId,
          now: () => savedAt,
          payload: {
            selectedText: `Excerpt #${i} realistic snippet body for 50k vault cursor test.`,
            sourceUrl: url,
            pageTitle: `Article ${i}`
          }
        })
        const persisted: MemoryItem = { ...item, id, savedAt }
        memoryItems.push(persisted)
        expectedExcerptEntries.push({ id, savedAt })
      } else {
        const item = createBookmarkMemoryItem({
          ownerId,
          sourceLocalProfileId: ownerId,
          now: () => savedAt,
          payload: {
            title: `Memory Bookmark ${i}`,
            url,
            chromeCreatedAt: savedAt
          }
        })
        const persisted: MemoryItem = { ...item, id, savedAt }
        memoryItems.push(persisted)
      }
    }

    await bulkInsertMemoryItemsFast(memoryItems)
    await ensureMemoryItemsSavedAtBackfill({ ownerId, yieldBetweenBatches: false })

    const bookmarkNodes: BookmarkVaultIndexNode[] = []
    for (let j = 0; j < CHROME_COUNT; j += 1) {
      const savedAt = normalizeVaultUnionSavedAtIso(
        new Date(baseMs + Math.floor(j / 4) * 1000).toISOString()
      )
      if (j < ALIGNED_COUNT) {
        bookmarkNodes.push({
          chromeId: `c-aligned-${j}`,
          parentId: 'folder-1',
          kind: 'bookmark',
          title: `Aligned ${j}`,
          url: testUrl(`aligned/${j}`),
          memoryItemId: memoryItems[j]!.id,
          childIds: [],
          hasNote: false,
          savedAt
        })
      } else if (j < ALIGNED_COUNT + OVERLAP_COUNT) {
        bookmarkNodes.push({
          chromeId: `c-overlap-${j}`,
          parentId: 'folder-1',
          kind: 'bookmark',
          title: `Overlap ${j}`,
          url: testUrl(`mem/${j}`),
          childIds: [],
          hasNote: false,
          savedAt
        })
      } else {
        bookmarkNodes.push({
          chromeId: `c-disjoint-${j}`,
          parentId: 'folder-1',
          kind: 'bookmark',
          title: `Chrome Only ${j}`,
          url: testUrl(`chrome-only/${j}`),
          childIds: [],
          hasNote: false,
          savedAt
        })
      }
    }

    const { index } = seedBookmarkTreeCache(bookmarkNodes)
    const leaves = collectChromeBookmarkLeavesFromIndex(index)
    const referenceNewest = buildVaultUnionReference(memoryItems, leaves, 'newest')
    expect(referenceNewest).toHaveLength(EXPECTED_UNION_TOTAL)

    // 1) 首屏只读一页（VAULT_UNION_PAGE_LIMIT = 200）
    const tFirst0 = performance.now()
    const firstRes = await handleListVaultUnionPage({
      limit: VAULT_UNION_PAGE_LIMIT,
      sort: 'newest'
    })
    const firstPageMs = performance.now() - tFirst0
    expect(firstRes.ok).toBe(true)
    if (!firstRes.ok || !('items' in firstRes) || !('selectableExcerptCount' in firstRes)) {
      throw new Error('unexpected first page response')
    }
    const firstPageBytes = Buffer.byteLength(JSON.stringify(firstRes), 'utf8')
    expect(firstRes.items).toHaveLength(VAULT_UNION_PAGE_LIMIT)
    expect(firstRes.total).toBe(EXPECTED_UNION_TOTAL)
    expect(firstRes.selectableExcerptCount).toBe(EXCERPT_COUNT)
    expect(firstRes.hasMore).toBe(true)
    expect(firstRes.nextCursor).not.toBeNull()
    expect(firstPageBytes).toBeLessThan(ONE_MB)

    let state = applyVaultUnionFirstPage(firstRes, 'newest')
    expect(state.items).toHaveLength(VAULT_UNION_PAGE_LIMIT)
    expect(canLoadMoreVaultUnionPage(state)).toBe(true)

    // 2) 滚动续页拉满全部 50,000 条：无重复、无遗漏、逐条 ID 与参考全集一致
    let pageCount = 1
    let maxUnionPageBytes = firstPageBytes
    let warmTotalMs = 0
    let warmPages = 0
    while (canLoadMoreVaultUnionPage(state)) {
      const t0 = performance.now()
      const nextRes = await handleListVaultUnionPage({
        limit: VAULT_UNION_PAGE_LIMIT,
        cursor: state.nextCursor,
        sort: 'newest'
      })
      const elapsed = performance.now() - t0
      expect(nextRes.ok).toBe(true)
      if (!nextRes.ok || !('items' in nextRes) || !('selectableExcerptCount' in nextRes)) {
        throw new Error('unexpected next page response')
      }
      const bytes = Buffer.byteLength(JSON.stringify(nextRes), 'utf8')
      expect(bytes).toBeLessThan(ONE_MB)
      maxUnionPageBytes = Math.max(maxUnionPageBytes, bytes)
      warmTotalMs += elapsed
      warmPages += 1
      pageCount += 1
      state = appendVaultUnionNextPage(state, nextRes)
    }

    expect(pageCount).toBe(EXPECTED_UNION_TOTAL / VAULT_UNION_PAGE_LIMIT)
    expect(state.items).toHaveLength(EXPECTED_UNION_TOTAL)
    expect(new Set(state.items.map(i => i.id)).size).toBe(EXPECTED_UNION_TOTAL)
    expect(state.items.map(i => i.id)).toEqual(referenceNewest.map(i => i.id))

    // 3) oldest 排序验证：前 3 页（600 条）与 oldest 参考序列完全一致，计数不变
    const referenceOldest = buildVaultUnionReference(memoryItems, leaves, 'oldest')
    const oldestFirst = await handleListVaultUnionPage({
      limit: VAULT_UNION_PAGE_LIMIT,
      sort: 'oldest'
    })
    expect(oldestFirst.ok).toBe(true)
    if (
      !oldestFirst.ok ||
      !('items' in oldestFirst) ||
      !('selectableExcerptCount' in oldestFirst)
    ) {
      throw new Error('unexpected oldest first page response')
    }
    let oldestState = applyVaultUnionFirstPage(oldestFirst, 'oldest')
    expect(oldestState.total).toBe(EXPECTED_UNION_TOTAL)
    expect(oldestState.selectableExcerptCount).toBe(EXCERPT_COUNT)
    for (let step = 0; step < 2; step += 1) {
      const nextOldest = await handleListVaultUnionPage({
        limit: VAULT_UNION_PAGE_LIMIT,
        cursor: oldestState.nextCursor,
        sort: 'oldest'
      })
      expect(nextOldest.ok).toBe(true)
      if (!nextOldest.ok || !('items' in nextOldest) || !('selectableExcerptCount' in nextOldest)) {
        throw new Error('unexpected oldest next page response')
      }
      oldestState = appendVaultUnionNextPage(oldestState, nextOldest)
    }
    expect(oldestState.items).toHaveLength(VAULT_UNION_PAGE_LIMIT * 3)
    expect(oldestState.items.map(i => i.id)).toEqual(
      referenceOldest.slice(0, VAULT_UNION_PAGE_LIMIT * 3).map(i => i.id)
    )

    // 4) 全选走 LIST_SELECTABLE_EXCERPT_IDS：命中全部 15,000 条匹配摘录，无重复无漏
    let selectAllPages = 0
    let maxSelectAllPageBytes = 0
    const tSelectAll0 = performance.now()
    const selectedIds = await fetchVaultBatchSelectableExcerptIdsByCursor({
      pageLimit: VAULT_BATCH_SELECT_ALL_CURSOR_LIMIT,
      listPage: async (cursor, limit) => {
        const res = await handleListSelectableExcerptIds({
          cursor,
          limit,
          sort: 'newest'
        })
        expect(res.ok).toBe(true)
        if (!res.ok || !('ids' in res)) {
          throw new Error('unexpected LIST_SELECTABLE_EXCERPT_IDS response')
        }
        const bytes = Buffer.byteLength(JSON.stringify(res), 'utf8')
        expect(bytes).toBeLessThan(ONE_MB)
        maxSelectAllPageBytes = Math.max(maxSelectAllPageBytes, bytes)
        selectAllPages += 1
        return {
          ids: res.ids,
          nextCursor: res.nextCursor,
          hasMore: res.hasMore
        }
      }
    })
    const selectAllMs = performance.now() - tSelectAll0

    expectedExcerptEntries.sort((l, r) => {
      const tc = l.savedAt < r.savedAt ? -1 : l.savedAt > r.savedAt ? 1 : 0
      const asc = tc !== 0 ? tc : l.id < r.id ? -1 : l.id > r.id ? 1 : 0
      return -asc
    })
    expect(selectedIds).toHaveLength(EXCERPT_COUNT)
    expect(new Set(selectedIds).size).toBe(EXCERPT_COUNT)
    expect(selectedIds).toEqual(expectedExcerptEntries.map(e => e.id))

    console.info(
      '[0101-25 P3 50k 实测]',
      JSON.stringify({
        memoryCount: MEMORY_COUNT,
        chromeBookmarkLeafCount: CHROME_COUNT,
        unionTotal: EXPECTED_UNION_TOTAL,
        selectableExcerptCount: EXCERPT_COUNT,
        firstPageLimit: VAULT_UNION_PAGE_LIMIT,
        firstPageItemCount: firstRes.items.length,
        firstPageColdMs: Number(firstPageMs.toFixed(2)),
        firstPageBytes,
        unionPagesTotal: pageCount,
        warmAvgPageMs: Number((warmTotalMs / Math.max(1, warmPages)).toFixed(2)),
        maxUnionPageBytes,
        selectAllPages,
        selectAllCount: selectedIds.length,
        selectAllTotalMs: Number(selectAllMs.toFixed(2)),
        maxSelectAllPageBytes
      })
    )
  }, 120_000)
})
