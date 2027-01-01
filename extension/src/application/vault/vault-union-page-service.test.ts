/**
 * 0101-25 P2：SW 侧两路游标归并服务集成测试 + 10k+10k 分页拼接逐条 ID 一致性与 <1MB 单页响应验收。
 */

import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ensureMemoryItemsSavedAtBackfill } from '@/application/memory/ensure-memory-items-saved-at-backfill'
import {
  invalidateBookmarkVaultTreeCache,
  rememberBookmarkVaultTreeBuild
} from '@/application/memory/bookmark-vault-tree-cache'
import { invalidateVaultUnionBookmarkCache } from '@/application/vault/vault-union-bookmark-cache'
import {
  listSelectableExcerptIds,
  listVaultUnionPage
} from '@/application/vault/vault-union-page-service'
import {
  handleListSelectableExcerptIds,
  handleListVaultUnionPage
} from '@/background/handlers/memory-handler'
import { MESSAGE_MAP } from '@/background/message-map'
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
  collectChromeBookmarkLeavesFromIndex,
  isVaultSyntheticBookmarkItem
} from '@/core/memory/vault-asset-union'
import {
  buildVaultUnionReference,
  normalizeVaultUnionSavedAtIso,
  type VaultUnionCursor,
  type VaultUnionKey
} from '@/core/memory/vault-union-cursor-merge'
import { MEMORY_DATABASE_NAME, MEMORY_ITEM_STORE } from '@/infrastructure/indexeddb/constants'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { bumpMemoryUrlRevision } from '@/infrastructure/memory/memory-url-revision'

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
  return {
    storage: { local },
    store
  }
}

const localProfile: LocalProfile = {
  localProfileId: '11111111-1111-4111-8111-111111111111',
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
  const BATCH = 1000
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
  await new Promise<void>(resolve => {
    const req = indexedDB.deleteDatabase(MEMORY_DATABASE_NAME)
    req.onsuccess = () => resolve()
    req.onerror = () => resolve()
    req.onblocked = () => resolve()
  })
}

describe('vault-union-page-service (0101-25 P2)', () => {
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

  it('1) SW 侧 B 路缓存按 bookmarkStructureHash + memoryUrlRevision 命中与失效', async () => {
    const excerpt = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'initial excerpt',
        sourceUrl: testUrl('a'),
        pageTitle: 'A'
      }
    })
    await ensureMemoryItemsSavedAtBackfill({ ownerId })

    const { structureHash: hash1 } = seedBookmarkTreeCache([
      {
        chromeId: 'b1',
        parentId: 'folder-1',
        kind: 'bookmark',
        title: 'Overlap A',
        url: testUrl('a'),
        childIds: [],
        hasNote: false,
        savedAt: '2026-08-01T00:00:00.000Z'
      },
      {
        chromeId: 'b2',
        parentId: 'folder-1',
        kind: 'bookmark',
        title: 'Unimported B',
        url: testUrl('b'),
        childIds: [],
        hasNote: false,
        savedAt: '2026-08-02T00:00:00.000Z'
      }
    ])

    const p1 = await listVaultUnionPage({ limit: 50 })
    expect(p1.bookmarkCacheHit).toBe(false)
    expect(p1.bookmarkStructureHash).toBe(hash1)
    expect(p1.total).toBe(2)
    expect(p1.selectableExcerptCount).toBe(1)
    expect(p1.items.map(i => i.id)).toContain(excerpt.item.id)

    // 同 bookmarkStructureHash + 同 memoryUrlRevision → 命中缓存
    const p2 = await listVaultUnionPage({ limit: 50 })
    expect(p2.bookmarkCacheHit).toBe(true)
    expect(p2.memoryUrlRevision).toBe(p1.memoryUrlRevision)
    expect(p2.total).toBe(2)

    // 书签结构变化 → bookmarkStructureHash 变化 → 失效重建
    const { structureHash: hash2 } = seedBookmarkTreeCache([
      {
        chromeId: 'b1',
        parentId: 'folder-1',
        kind: 'bookmark',
        title: 'Overlap A',
        url: testUrl('a'),
        childIds: [],
        hasNote: false,
        savedAt: '2026-08-01T00:00:00.000Z'
      },
      {
        chromeId: 'b2',
        parentId: 'folder-1',
        kind: 'bookmark',
        title: 'Unimported B',
        url: testUrl('b'),
        childIds: [],
        hasNote: false,
        savedAt: '2026-08-02T00:00:00.000Z'
      },
      {
        chromeId: 'b3',
        parentId: 'folder-1',
        kind: 'bookmark',
        title: 'Unimported C',
        url: testUrl('c'),
        childIds: [],
        hasNote: false,
        savedAt: '2026-08-03T00:00:00.000Z'
      }
    ])
    expect(hash2).not.toBe(hash1)

    const p3 = await listVaultUnionPage({ limit: 50 })
    expect(p3.bookmarkCacheHit).toBe(false)
    expect(p3.bookmarkStructureHash).toBe(hash2)
    expect(p3.total).toBe(3)

    // Memory 新增条目命中 b 的 URL → memoryUrlRevision 递增 → B 路自动剔除 b2
    await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'new excerpt on b',
        sourceUrl: testUrl('b'),
        pageTitle: 'B'
      }
    })

    const p4 = await listVaultUnionPage({ limit: 50 })
    expect(p4.bookmarkCacheHit).toBe(false)
    expect(p4.memoryUrlRevision).toBeGreaterThan(p3.memoryUrlRevision)
    // 2 条摘录 + 1 条未入库书签(b3) = 3；b2 已被踢出 B 路
    expect(p4.total).toBe(3)
    expect(p4.selectableExcerptCount).toBe(2)
    const syntheticUrls = p4.items
      .filter(isVaultSyntheticBookmarkItem)
      .map(i => (i.type === 'bookmark' ? i.payload.url : ''))
    expect(syntheticUrls).toEqual([testUrl('c')])
  })

  it('2) 契约验证：Memory 内部不去重、软删不占活跃 URL、消息响应剥离 embedding 且含完整字段', async () => {
    const sharedUrl = testUrl('same-page')
    const deletedOnlyUrl = testUrl('deleted-only')
    const e1 = await memoryItemRepository.createTextExcerpt({
      payload: { selectedText: 'quote 1', sourceUrl: sharedUrl, pageTitle: 'Same' }
    })
    const e2 = await memoryItemRepository.createTextExcerpt({
      payload: { selectedText: 'quote 2', sourceUrl: sharedUrl, pageTitle: 'Same' }
    })
    const bm = await memoryItemRepository.createBookmark({
      payload: { title: 'Same BM', url: sharedUrl, chromeBookmarkId: 'aligned-1' }
    })
    const deletedExcerpt = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'will delete',
        sourceUrl: deletedOnlyUrl,
        pageTitle: 'Del'
      }
    })
    await memoryItemRepository.softDelete(deletedExcerpt.item.id)

    // 注入 clues.embedding 字段验证出口剥离
    await memoryItemRepository.putEnrichmentClues({
      ...e1.item,
      clues: {
        ...e1.item.clues,
        embedding: [0.1, 0.2, 0.3],
        embeddingModel: 'test-model',
        embeddingDim: 3
      }
    })
    await ensureMemoryItemsSavedAtBackfill({ ownerId })

    seedBookmarkTreeCache([
      {
        chromeId: 'aligned-1',
        parentId: 'folder-1',
        kind: 'bookmark',
        title: 'Aligned',
        url: sharedUrl,
        memoryItemId: bm.id,
        childIds: [],
        hasNote: false,
        savedAt: '2026-08-01T00:00:00.000Z'
      },
      {
        chromeId: 'overlap-unaligned',
        parentId: 'folder-1',
        kind: 'bookmark',
        title: 'Overlap Unaligned',
        url: `${sharedUrl}#anchor`,
        childIds: [],
        hasNote: false,
        savedAt: '2026-08-02T00:00:00.000Z'
      },
      {
        chromeId: 'survived-after-soft-delete',
        parentId: 'folder-1',
        kind: 'bookmark',
        title: 'Survived',
        url: deletedOnlyUrl,
        childIds: [],
        hasNote: false,
        savedAt: '2026-08-03T00:00:00.000Z'
      }
    ])

    // 验证 MESSAGE_MAP 注册
    expect(MESSAGE_MAP.LIST_VAULT_UNION_PAGE).toBeDefined()
    expect(MESSAGE_MAP.LIST_SELECTABLE_EXCERPT_IDS).toBeDefined()

    const unionRes = await handleListVaultUnionPage({ limit: 50 })
    expect(unionRes.ok).toBe(true)
    if (!unionRes.ok || !('items' in unionRes) || !('selectableExcerptCount' in unionRes)) {
      throw new Error('unexpected LIST_VAULT_UNION_PAGE response')
    }
    // Memory 3 条（2 摘录 + 1 书签，同 URL 不去重）+ 1 条 B 路书签（软删摘录的 URL 不阻拦）= 4
    expect(unionRes.total).toBe(4)
    expect(unionRes.selectableExcerptCount).toBe(2)
    expect(unionRes.hasMore).toBe(false)
    expect(unionRes.nextCursor).toBeNull()
    expect(unionRes.items).toHaveLength(4)

    const returnedE1 = unionRes.items.find(i => i.id === e1.item.id)
    expect(returnedE1).toBeDefined()
    expect(returnedE1?.clues.embedding).toBeUndefined()
    expect(returnedE1?.clues.embeddingModel).toBeUndefined()
    expect(returnedE1?.clues.embeddingDim).toBeUndefined()

    const idsRes = await handleListSelectableExcerptIds({ limit: 1 })
    expect(idsRes.ok).toBe(true)
    if (!idsRes.ok || !('ids' in idsRes)) {
      throw new Error('unexpected LIST_SELECTABLE_EXCERPT_IDS response')
    }
    expect(idsRes.selectableExcerptCount).toBe(2)
    expect(idsRes.total).toBe(2)
    expect(idsRes.ids).toHaveLength(1)
    expect(idsRes.hasMore).toBe(true)
    expect(idsRes.nextCursor).not.toBeNull()

    const idsRes2 = await handleListSelectableExcerptIds({ limit: 10, cursor: idsRes.nextCursor })
    expect(idsRes2.ok).toBe(true)
    if (!idsRes2.ok || !('ids' in idsRes2)) {
      throw new Error('unexpected LIST_SELECTABLE_EXCERPT_IDS page 2 response')
    }
    expect(idsRes2.hasMore).toBe(false)
    expect(idsRes2.nextCursor).toBeNull()
    expect([...idsRes.ids, ...idsRes2.ids].sort()).toEqual([e1.item.id, e2.item.id].sort())
  })

  it('3) 10k + 10k 验收：分页拼接与全量并集逐条 ID 一致、单页响应 < 1MB、可选摘录 ID 全量一致', async () => {
    const baseMs = Date.parse('2026-01-01T00:00:00.000Z')
    const memoryItems: MemoryItem[] = []
    const expectedExcerptEntries: Array<{ id: string; savedAt: string }> = []

    for (let i = 0; i < 10_000; i += 1) {
      const savedAt = normalizeVaultUnionSavedAtIso(
        new Date(baseMs + Math.floor(i / 4) * 1000).toISOString()
      )
      const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
      // 前 8000 个 URL 复用，构造 Memory 内部同 URL 多摘录/书签场景
      const url = testUrl(`mem/${i % 8000}`)
      if (i % 2 === 0) {
        const item = createTextExcerptMemoryItem({
          ownerId,
          sourceLocalProfileId: ownerId,
          now: () => savedAt,
          payload: {
            selectedText: `Excerpt body #${i} with realistic snippet text for size measurement.`,
            sourceUrl: url,
            pageTitle: `Article Title ${i}`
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
            title: `Saved Bookmark ${i}`,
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
    for (let j = 0; j < 10_000; j += 1) {
      const savedAt = normalizeVaultUnionSavedAtIso(
        new Date(baseMs + Math.floor(j / 3) * 1000).toISOString()
      )
      if (j < 3000) {
        // 带 memoryItemId → B 路剔除
        bookmarkNodes.push({
          chromeId: `c-aligned-${j}`,
          parentId: 'folder-1',
          kind: 'bookmark',
          title: `Aligned Chrome ${j}`,
          url: testUrl(`aligned/${j}`),
          memoryItemId: memoryItems[j]!.id,
          childIds: [],
          hasNote: false,
          savedAt
        })
      } else if (j < 4000) {
        // 无 memoryItemId 但命中活跃 Memory URL → B 路剔除
        bookmarkNodes.push({
          chromeId: `c-overlap-${j}`,
          parentId: 'folder-1',
          kind: 'bookmark',
          title: `Overlap Chrome ${j}`,
          url: testUrl(`mem/${j}`),
          childIds: [],
          hasNote: false,
          savedAt
        })
      } else {
        // 6000 条互斥未入库书签 → B 路保留
        bookmarkNodes.push({
          chromeId: `c-disjoint-${j}`,
          parentId: 'folder-1',
          kind: 'bookmark',
          title: `Chrome Only Bookmark ${j}`,
          url: testUrl(`chrome-only/${j}`),
          childIds: [],
          hasNote: false,
          savedAt
        })
      }
    }

    const { index } = seedBookmarkTreeCache(bookmarkNodes)
    const leaves = collectChromeBookmarkLeavesFromIndex(index)
    const reference = buildVaultUnionReference(memoryItems, leaves, 'newest')
    const referenceIds = reference.map(item => item.id)
    expect(referenceIds).toHaveLength(16_000)

    // 分页拉满全集并量测耗时与单页字节数
    const PAGE_SIZE = 100
    const ONE_MB = 1024 * 1024
    const pagedIds: string[] = []
    let cursor: VaultUnionCursor | null = null
    let pageCount = 0
    let maxPageBytes = 0
    let totalPageBytes = 0
    let coldFirstPageMs = 0
    let warmTotalMs = 0
    let warmPages = 0

    const drainStartedAt = performance.now()
    for (;;) {
      const t0 = performance.now()
      const res = await handleListVaultUnionPage({ limit: PAGE_SIZE, cursor })
      const elapsed = performance.now() - t0

      expect(res.ok).toBe(true)
      if (!res.ok || !('items' in res) || !('selectableExcerptCount' in res)) {
        throw new Error('unexpected LIST_VAULT_UNION_PAGE response')
      }
      const bytes = Buffer.byteLength(JSON.stringify(res), 'utf8')
      expect(bytes).toBeLessThan(ONE_MB)
      maxPageBytes = Math.max(maxPageBytes, bytes)
      totalPageBytes += bytes

      expect(res.total).toBe(16_000)
      expect(res.selectableExcerptCount).toBe(5_000)

      if (pageCount === 0) {
        coldFirstPageMs = elapsed
      } else {
        warmTotalMs += elapsed
        warmPages += 1
      }

      for (const item of res.items) {
        pagedIds.push(item.id)
      }
      pageCount += 1

      if (!res.hasMore) {
        expect(res.nextCursor).toBeNull()
        break
      }
      expect(res.nextCursor).not.toBeNull()
      cursor = res.nextCursor
    }
    const totalDrainMs = performance.now() - drainStartedAt

    expect(pageCount).toBe(160)
    expect(pagedIds).toEqual(referenceIds)

    // 同步验收 LIST_SELECTABLE_EXCERPT_IDS 5k 摘录分页拼接
    const pagedExcerptIds: string[] = []
    let excerptCursor: VaultUnionKey | null = null
    let maxExcerptIdsBytes = 0
    let excerptPages = 0
    const excerptDrainStart = performance.now()
    for (;;) {
      const res = await listSelectableExcerptIds({ limit: 2000, cursor: excerptCursor })
      const bytes = Buffer.byteLength(JSON.stringify({ ok: true, ...res }), 'utf8')
      expect(bytes).toBeLessThan(ONE_MB)
      maxExcerptIdsBytes = Math.max(maxExcerptIdsBytes, bytes)
      expect(res.selectableExcerptCount).toBe(5_000)
      expect(res.total).toBe(5_000)
      pagedExcerptIds.push(...res.ids)
      excerptPages += 1
      if (!res.hasMore) {
        expect(res.nextCursor).toBeNull()
        break
      }
      expect(res.nextCursor).not.toBeNull()
      excerptCursor = res.nextCursor
    }
    const excerptDrainMs = performance.now() - excerptDrainStart

    expectedExcerptEntries.sort((l, r) => {
      const tc = l.savedAt < r.savedAt ? -1 : l.savedAt > r.savedAt ? 1 : 0
      const asc = tc !== 0 ? tc : l.id < r.id ? -1 : l.id > r.id ? 1 : 0
      return -asc
    })
    expect(excerptPages).toBe(3)
    expect(pagedExcerptIds).toEqual(expectedExcerptEntries.map(e => e.id))

    console.info(
      '[0101-25 P2 10k+10k 基准]',
      JSON.stringify({
        memoryCount: 10_000,
        chromeBookmarkLeafCount: 10_000,
        unionTotal: 16_000,
        selectableExcerptCount: 5_000,
        unionPageSize: PAGE_SIZE,
        unionPages: pageCount,
        coldFirstPageMs: Number(coldFirstPageMs.toFixed(2)),
        warmAvgPageMs: Number((warmTotalMs / Math.max(1, warmPages)).toFixed(2)),
        totalDrainMs: Number(totalDrainMs.toFixed(2)),
        maxUnionPageBytes: maxPageBytes,
        avgUnionPageBytes: Math.round(totalPageBytes / pageCount),
        excerptIdsPages: excerptPages,
        maxExcerptIdsPageBytes: maxExcerptIdsBytes,
        excerptIdsDrainMs: Number(excerptDrainMs.toFixed(2))
      })
    )
  }, 60_000)
})
