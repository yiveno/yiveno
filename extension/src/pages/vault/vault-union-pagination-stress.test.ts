/**
 * 0101-25 P4：1 万 / 5 万 / 10 万三档 Vault「全部」tab 压测（首屏 / 续页 / 全选 / 计数）+ 去 all:true 静态契约。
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
import {
  normalizeVaultUnionSavedAtIso,
  type VaultUnionKey
} from '@/core/memory/vault-union-cursor-merge'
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
  VAULT_UNION_PAGE_LIMIT
} from '@/pages/vault/vault-union-pagination'

type StorageMap = Record<string, unknown>

const ONE_MB = 1024 * 1024
const WARM_FIRST_PAGE_RUNS = 5
const NEXT_PAGE_SAMPLE_COUNT = 10

const localProfile: LocalProfile = {
  localProfileId: '33333333-3333-4333-8333-333333333333',
  createdAt: '2026-07-22T05:00:00.000Z',
  schemaVersion: 1
}
const ownerId = localProfile.localProfileId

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

function seedBookmarkTreeCache(bookmarkNodes: BookmarkVaultIndexNode[]): void {
  const index = buildIndexFromNodes(bookmarkNodes)
  const structureHash = computeBookmarkVaultStructureHash(index)
  rememberBookmarkVaultTreeBuild(index, structureHash)
}

async function bulkInsertMemoryItemsFast(items: MemoryItem[]): Promise<void> {
  await initializeMemoryDatabase()
  const BATCH = 2500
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

function itemToKey(item: MemoryItem): VaultUnionKey {
  const savedAt = normalizeVaultUnionSavedAtIso(item.savedAt ?? item.createdAt)
  return { savedAt, id: item.id }
}

function compareKeysNewest(a: VaultUnionKey, b: VaultUnionKey): number {
  if (a.savedAt !== b.savedAt) {
    return a.savedAt > b.savedAt ? -1 : 1
  }
  return a.id > b.id ? -1 : a.id < b.id ? 1 : 0
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? 0
  }
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
}

type TierSpec = {
  label: string
  unionTotal: number
  memoryCount: number
  excerptCount: number
  chromeCount: number
  alignedCount: number
  overlapCount: number
}

type TierMetrics = {
  tier: string
  unionTotal: number
  memoryCount: number
  chromeLeafCount: number
  selectableExcerptCount: number
  coldFirstPageMs: number
  warmFirstPageAvgMs: number
  warmFirstPageMedianMs: number
  firstPageBytes: number
  nextPagesSampled: number
  nextPageAvgMs: number
  nextPageMaxMs: number
  maxUnionPageBytes: number
  selectAllPages: number
  selectAllTotalMs: number
  selectAllAvgPageMs: number
  maxSelectAllPageBytes: number
  countCheckPassed: boolean
}

const TIERS: readonly TierSpec[] = [
  {
    label: '10k',
    unionTotal: 10_000,
    memoryCount: 5_000,
    excerptCount: 3_000,
    chromeCount: 7_000,
    alignedCount: 1_000,
    overlapCount: 1_000
  },
  {
    label: '50k',
    unionTotal: 50_000,
    memoryCount: 25_000,
    excerptCount: 15_000,
    chromeCount: 35_000,
    alignedCount: 5_000,
    overlapCount: 5_000
  },
  {
    label: '100k',
    unionTotal: 100_000,
    memoryCount: 50_000,
    excerptCount: 30_000,
    chromeCount: 70_000,
    alignedCount: 10_000,
    overlapCount: 10_000
  }
]

async function runTierBenchmark(spec: TierSpec): Promise<TierMetrics> {
  await clearDatabases()
  const chromeMock = createChromeMock({
    [LOCAL_PROFILE_STORAGE_KEY]: localProfile
  })
  vi.stubGlobal('chrome', {
    storage: chromeMock.storage
  })
  await initializeMemoryDatabase()

  const baseMs = Date.parse('2026-01-01T00:00:00.000Z')
  const memoryItems: MemoryItem[] = new Array(spec.memoryCount)
  const urlMod = Math.max(1, spec.memoryCount - Math.floor(spec.memoryCount / 5))

  for (let i = 0; i < spec.memoryCount; i += 1) {
    const savedAt = normalizeVaultUnionSavedAtIso(
      new Date(baseMs + Math.floor(i / 5) * 1000).toISOString()
    )
    const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
    const url = testUrl(`mem/${i % urlMod}`)
    if (i < spec.excerptCount) {
      const item = createTextExcerptMemoryItem({
        ownerId,
        sourceLocalProfileId: ownerId,
        now: () => savedAt,
        payload: {
          selectedText: `Excerpt #${i} realistic snippet body for ${spec.label} stress benchmark.`,
          sourceUrl: url,
          pageTitle: `Article ${i}`
        }
      })
      memoryItems[i] = { ...item, id, savedAt }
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
      memoryItems[i] = { ...item, id, savedAt }
    }
  }

  await bulkInsertMemoryItemsFast(memoryItems)
  await ensureMemoryItemsSavedAtBackfill({ ownerId, yieldBetweenBatches: false })

  const bookmarkNodes: BookmarkVaultIndexNode[] = new Array(spec.chromeCount)
  for (let j = 0; j < spec.chromeCount; j += 1) {
    const savedAt = normalizeVaultUnionSavedAtIso(
      new Date(baseMs + Math.floor(j / 4) * 1000).toISOString()
    )
    if (j < spec.alignedCount) {
      bookmarkNodes[j] = {
        chromeId: `c-aligned-${j}`,
        parentId: 'folder-1',
        kind: 'bookmark',
        title: `Aligned ${j}`,
        url: testUrl(`aligned/${j}`),
        memoryItemId: memoryItems[j]!.id,
        childIds: [],
        hasNote: false,
        savedAt
      }
    } else if (j < spec.alignedCount + spec.overlapCount) {
      bookmarkNodes[j] = {
        chromeId: `c-overlap-${j}`,
        parentId: 'folder-1',
        kind: 'bookmark',
        title: `Overlap ${j}`,
        url: testUrl(`mem/${j}`),
        childIds: [],
        hasNote: false,
        savedAt
      }
    } else {
      bookmarkNodes[j] = {
        chromeId: `c-disjoint-${j}`,
        parentId: 'folder-1',
        kind: 'bookmark',
        title: `Chrome Only ${j}`,
        url: testUrl(`chrome-only/${j}`),
        childIds: [],
        hasNote: false,
        savedAt
      }
    }
  }

  seedBookmarkTreeCache(bookmarkNodes)

  // 1) 首屏冷启动（构建 SW 书签互斥缓存 + 读第 1 页）
  const tCold0 = performance.now()
  const firstRes = await handleListVaultUnionPage({
    limit: VAULT_UNION_PAGE_LIMIT,
    sort: 'newest'
  })
  const coldFirstPageMs = performance.now() - tCold0
  expect(firstRes.ok).toBe(true)
  if (!firstRes.ok || !('items' in firstRes) || !('selectableExcerptCount' in firstRes)) {
    throw new Error(`[${spec.label}] unexpected first page response`)
  }
  const firstPageBytes = Buffer.byteLength(JSON.stringify(firstRes), 'utf8')
  expect(firstRes.items).toHaveLength(VAULT_UNION_PAGE_LIMIT)
  expect(firstRes.total).toBe(spec.unionTotal)
  expect(firstRes.selectableExcerptCount).toBe(spec.excerptCount)
  expect(firstRes.hasMore).toBe(true)
  expect(firstRes.nextCursor).not.toBeNull()
  expect(firstPageBytes).toBeLessThan(ONE_MB)

  // 2) 首屏热命中（SW 互斥缓存命中，验证 O(pageSize) 耗时不随库规模线性增长）
  const warmSamples: number[] = []
  let maxUnionPageBytes = firstPageBytes
  for (let r = 0; r < WARM_FIRST_PAGE_RUNS; r += 1) {
    const t0 = performance.now()
    const warmRes = await handleListVaultUnionPage({
      limit: VAULT_UNION_PAGE_LIMIT,
      sort: 'newest'
    })
    const elapsed = performance.now() - t0
    expect(warmRes.ok).toBe(true)
    if (!warmRes.ok || !('items' in warmRes) || !('selectableExcerptCount' in warmRes)) {
      throw new Error(`[${spec.label}] unexpected warm first page response`)
    }
    expect(warmRes.items).toHaveLength(VAULT_UNION_PAGE_LIMIT)
    expect(warmRes.total).toBe(spec.unionTotal)
    expect(warmRes.selectableExcerptCount).toBe(spec.excerptCount)
    const bytes = Buffer.byteLength(JSON.stringify(warmRes), 'utf8')
    expect(bytes).toBeLessThan(ONE_MB)
    maxUnionPageBytes = Math.max(maxUnionPageBytes, bytes)
    warmSamples.push(elapsed)
  }

  // 3) 续页（连续游标翻 10 页，校验单页 < 1MB、零重复、严格全序）
  let state = applyVaultUnionFirstPage(firstRes, 'newest')
  const nextPageTimes: number[] = []
  for (let p = 0; p < NEXT_PAGE_SAMPLE_COUNT; p += 1) {
    const t0 = performance.now()
    const nextRes = await handleListVaultUnionPage({
      limit: VAULT_UNION_PAGE_LIMIT,
      cursor: state.nextCursor,
      sort: 'newest'
    })
    const elapsed = performance.now() - t0
    expect(nextRes.ok).toBe(true)
    if (!nextRes.ok || !('items' in nextRes) || !('selectableExcerptCount' in nextRes)) {
      throw new Error(`[${spec.label}] unexpected next page response`)
    }
    expect(nextRes.items).toHaveLength(VAULT_UNION_PAGE_LIMIT)
    expect(nextRes.total).toBe(spec.unionTotal)
    expect(nextRes.selectableExcerptCount).toBe(spec.excerptCount)
    const bytes = Buffer.byteLength(JSON.stringify(nextRes), 'utf8')
    expect(bytes).toBeLessThan(ONE_MB)
    maxUnionPageBytes = Math.max(maxUnionPageBytes, bytes)
    nextPageTimes.push(elapsed)
    state = appendVaultUnionNextPage(state, nextRes)
  }

  const expectedSampledCount = VAULT_UNION_PAGE_LIMIT * (1 + NEXT_PAGE_SAMPLE_COUNT)
  expect(state.items).toHaveLength(expectedSampledCount)
  expect(new Set(state.items.map(i => i.id)).size).toBe(expectedSampledCount)
  for (let k = 1; k < state.items.length; k += 1) {
    const prevKey = itemToKey(state.items[k - 1]!)
    const currKey = itemToKey(state.items[k]!)
    expect(compareKeysNewest(prevKey, currKey)).toBeLessThan(0)
  }

  // 4) 全选（LIST_SELECTABLE_EXCERPT_IDS 游标分页拉满全部可选摘录 ID）
  let selectAllPages = 0
  let maxSelectAllPageBytes = 0
  let selectAllCountMatched = true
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
        throw new Error(`[${spec.label}] unexpected select-all response`)
      }
      if (res.selectableExcerptCount !== spec.excerptCount || res.total !== spec.excerptCount) {
        selectAllCountMatched = false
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
  const selectAllTotalMs = performance.now() - tSelectAll0

  expect(selectedIds).toHaveLength(spec.excerptCount)
  expect(new Set(selectedIds).size).toBe(spec.excerptCount)
  expect(selectAllCountMatched).toBe(true)

  const warmFirstPageAvgMs = warmSamples.reduce((acc, v) => acc + v, 0) / warmSamples.length
  const nextPageAvgMs = nextPageTimes.reduce((acc, v) => acc + v, 0) / nextPageTimes.length
  const nextPageMaxMs = Math.max(...nextPageTimes)

  return {
    tier: spec.label,
    unionTotal: spec.unionTotal,
    memoryCount: spec.memoryCount,
    chromeLeafCount: spec.chromeCount,
    selectableExcerptCount: spec.excerptCount,
    coldFirstPageMs: Number(coldFirstPageMs.toFixed(2)),
    warmFirstPageAvgMs: Number(warmFirstPageAvgMs.toFixed(2)),
    warmFirstPageMedianMs: Number(median(warmSamples).toFixed(2)),
    firstPageBytes,
    nextPagesSampled: NEXT_PAGE_SAMPLE_COUNT,
    nextPageAvgMs: Number(nextPageAvgMs.toFixed(2)),
    nextPageMaxMs: Number(nextPageMaxMs.toFixed(2)),
    maxUnionPageBytes,
    selectAllPages,
    selectAllTotalMs: Number(selectAllTotalMs.toFixed(2)),
    selectAllAvgPageMs: Number((selectAllTotalMs / Math.max(1, selectAllPages)).toFixed(2)),
    maxSelectAllPageBytes,
    countCheckPassed: selectAllCountMatched
  }
}

describe('P4 去全量化 IPC 静态契约 (0101-25)', () => {
  it('memory-messages.ts 与 memory-handler.ts 已彻底移除 LIST_MEMORY_ITEMS all:true 口子', () => {
    const messagesPath = resolve(__dirname, '../../core/messaging/memory-messages.ts')
    const handlerPath = resolve(__dirname, '../../background/handlers/memory-handler.ts')
    const messagesSrc = readFileSync(messagesPath, 'utf8')
    const handlerSrc = readFileSync(handlerPath, 'utf8')

    expect(messagesSrc).not.toMatch(/\ball:\s*z\.boolean\(\)/)
    expect(handlerSrc).not.toMatch(/options\?\.all\s*===\s*true/)
    expect(handlerSrc).not.toMatch(/all:\s*true/)
  })
})

describe('P4 三档压测：1 万 / 5 万 / 10 万全部 tab 首屏 / 续页 / 全选 / 计数 (0101-25)', () => {
  beforeEach(async () => {
    await clearDatabases()
  })

  it('三档单页响应均 < 1MB 且热首屏耗时不随库规模线性增长', async () => {
    const results: TierMetrics[] = []
    for (const spec of TIERS) {
      results.push(await runTierBenchmark(spec))
    }

    console.info('[0101-25 P4 三档压测量测表]', JSON.stringify(results))

    const [t10k, t50k, t100k] = results
    expect(t10k && t50k && t100k).toBeTruthy()
    if (!t10k || !t50k || !t100k) {
      return
    }

    // 单页响应均 < 1MB
    for (const row of results) {
      expect(row.firstPageBytes).toBeLessThan(ONE_MB)
      expect(row.maxUnionPageBytes).toBeLessThan(ONE_MB)
      expect(row.maxSelectAllPageBytes).toBeLessThan(ONE_MB)
      expect(row.countCheckPassed).toBe(true)
    }

    // 热首屏不随 10x 库规模线性增长（线性增长为 10x；此处断言 100k/10k 中位比值 < 3 且中位 < 200ms）
    const warmRatio100kTo10k = t100k.warmFirstPageMedianMs / Math.max(t10k.warmFirstPageMedianMs, 1)
    expect(warmRatio100kTo10k).toBeLessThan(3)
    expect(t100k.warmFirstPageMedianMs).toBeLessThan(200)
  }, 300_000)
})
