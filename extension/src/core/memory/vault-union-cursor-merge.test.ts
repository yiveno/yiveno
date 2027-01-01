import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { VaultChromeBookmarkLeaf } from '@/core/memory/vault-asset-union'
import {
  buildSortedDisjointBookmarkItems,
  buildVaultUnionReference,
  compareVaultUnionItems,
  filterDisjointChromeBookmarkLeaves,
  findNextBookmarkSliceStart,
  mergeVaultUnionPage,
  normalizeVaultUnionSavedAtIso,
  type VaultUnionCursor
} from '@/core/memory/vault-union-cursor-merge'

const baseContext = {
  ownerId: '11111111-1111-4111-8111-111111111111',
  sourceLocalProfileId: '22222222-2222-4222-8222-222222222222'
}

function testUrl(path: string, host = 'example.com'): string {
  return ['https:', '', host, path].join('/')
}

function makeExcerpt(id: string, savedAt: string, sourceUrl?: string): MemoryItem {
  const item = createTextExcerptMemoryItem({
    ...baseContext,
    now: () => savedAt,
    payload: {
      selectedText: `excerpt-${id}`,
      pageTitle: `title-${id}`,
      ...(sourceUrl ? { sourceUrl } : {})
    }
  })
  return {
    ...item,
    id,
    savedAt: normalizeVaultUnionSavedAtIso(savedAt)
  }
}

function makeBookmark(id: string, savedAt: string, url: string): MemoryItem {
  const item = createBookmarkMemoryItem({
    ...baseContext,
    now: () => savedAt,
    payload: {
      title: `bm-${id}`,
      url,
      chromeCreatedAt: savedAt
    }
  })
  return {
    ...item,
    id,
    savedAt: normalizeVaultUnionSavedAtIso(savedAt)
  }
}

function makeLeaf(
  chromeId: string,
  savedAt: string,
  url: string,
  memoryItemId?: string
): VaultChromeBookmarkLeaf {
  return {
    chromeId,
    title: `leaf-${chromeId}`,
    url,
    domain: 'example.com',
    savedAt,
    ...(memoryItemId ? { memoryItemId } : {})
  }
}

function drainPureUnionPages(
  sortedA: readonly MemoryItem[],
  sortedB: readonly MemoryItem[],
  limit: number,
  sort: 'newest' | 'oldest' = 'newest'
): { items: MemoryItem[]; pageCount: number } {
  const out: MemoryItem[] = []
  let cursor: VaultUnionCursor | null = null
  let pageCount = 0

  for (;;) {
    const aStart =
      cursor?.memoryExhausted === true
        ? sortedA.length
        : findNextBookmarkSliceStart(sortedA, cursor?.memoryCursor ?? null, sort)
    const aWindow = sortedA.slice(aStart, aStart + limit)
    const aHasMore = aStart + aWindow.length < sortedA.length

    const bStart =
      cursor?.bookmarkExhausted === true
        ? sortedB.length
        : findNextBookmarkSliceStart(sortedB, cursor?.bookmarkCursor ?? null, sort)
    const bWindow = sortedB.slice(bStart, bStart + limit)
    const bHasMore = bStart + bWindow.length < sortedB.length

    const page = mergeVaultUnionPage({
      memoryItems: aWindow,
      memoryHasMore: aHasMore,
      bookmarkItems: bWindow,
      bookmarkHasMore: bHasMore,
      limit,
      sort,
      previousCursor: cursor
    })
    out.push(...page.items)
    pageCount += 1

    if (!page.hasMore) {
      expect(page.nextCursor).toBeNull()
      break
    }
    expect(page.nextCursor).not.toBeNull()
    cursor = page.nextCursor
  }

  return { items: out, pageCount }
}

describe('vault-union-cursor-merge', () => {
  it('严格遵守全序 (savedAt DESC, id DESC) 与同毫秒 id 决胜，oldest 精确反序', () => {
    const sameTs = '2026-08-01T10:00:00.000Z'
    const a1 = makeExcerpt('00000000-0000-4000-8000-000000000001', sameTs, testUrl('a1'))
    const a2 = makeExcerpt('00000000-0000-4000-8000-000000000009', sameTs, testUrl('a2'))
    const a3 = makeBookmark(
      '00000000-0000-4000-8000-000000000005',
      '2026-08-02T00:00:00.000Z',
      testUrl('a3')
    )
    const leaves = [
      makeLeaf('c1', sameTs, testUrl('b1')),
      makeLeaf('c2', '2026-08-01T12:00:00.000Z', testUrl('b2'))
    ]

    const refDesc = buildVaultUnionReference([a1, a2, a3], leaves, 'newest')
    const sortedADesc = [a1, a2, a3].sort((l, r) => compareVaultUnionItems(l, r, 'newest'))
    const sortedBDesc = buildSortedDisjointBookmarkItems(
      leaves,
      new Set([testUrl('a1'), testUrl('a2'), testUrl('a3')]),
      'newest'
    )

    for (const pageSize of [1, 2, 3, 5, 10]) {
      const drained = drainPureUnionPages(sortedADesc, sortedBDesc, pageSize, 'newest')
      expect(drained.items.map(i => i.id)).toEqual(refDesc.map(i => i.id))
    }

    const refAsc = buildVaultUnionReference([a1, a2, a3], leaves, 'oldest')
    expect(refAsc.map(i => i.id)).toEqual([...refDesc.map(i => i.id)].reverse())
    const sortedAAsc = [...sortedADesc].reverse()
    const sortedBAsc = [...sortedBDesc].reverse()
    const drainedAsc = drainPureUnionPages(sortedAAsc, sortedBAsc, 2, 'oldest')
    expect(drainedAsc.items.map(i => i.id)).toEqual(refAsc.map(i => i.id))
  })

  it('契约：Memory 内部不去重，仅未入库书签对活跃 Memory URL 去重并剔除带 memoryItemId 叶子', () => {
    const sharedUrl = testUrl('shared-article')
    const excerpt1 = makeExcerpt(
      '00000000-0000-4000-8000-000000000101',
      '2026-09-01T10:00:00.000Z',
      sharedUrl
    )
    const excerpt2 = makeExcerpt(
      '00000000-0000-4000-8000-000000000102',
      '2026-09-01T11:00:00.000Z',
      `${sharedUrl}#section-2`
    )
    const memBookmark = makeBookmark(
      '00000000-0000-4000-8000-000000000103',
      '2026-09-01T12:00:00.000Z',
      sharedUrl
    )

    const leaves: VaultChromeBookmarkLeaf[] = [
      // 命中活跃 Memory URL（规范化小写 host 并剥离 #hash）→ 剔除
      makeLeaf('dup-url', '2026-09-02T00:00:00.000Z', testUrl('shared-article#top', 'EXAMPLE.COM')),
      // 已带 memoryItemId → 剔除
      makeLeaf('aligned', '2026-09-02T01:00:00.000Z', testUrl('aligned-only'), memBookmark.id),
      // 未入库且 URL 不重叠 → 保留
      makeLeaf('disjoint', '2026-09-02T02:00:00.000Z', testUrl('unimported'))
    ]

    const activeUrls = new Set([sharedUrl])
    const disjoint = filterDisjointChromeBookmarkLeaves(leaves, activeUrls)
    expect(disjoint.map(l => l.chromeId)).toEqual(['disjoint'])

    const union = buildVaultUnionReference([excerpt1, excerpt2, memBookmark], leaves, 'newest')
    // Memory 内 3 条同 URL 全部保留 + 1 条未入库书签 = 4
    expect(union).toHaveLength(4)
    expect(union.map(i => i.id)).toContain(excerpt1.id)
    expect(union.map(i => i.id)).toContain(excerpt2.id)
    expect(union.map(i => i.id)).toContain(memBookmark.id)
  })

  it('边界：空流、单路全消耗另一路不推进游标、limit=0', () => {
    const empty = mergeVaultUnionPage({
      memoryItems: [],
      memoryHasMore: false,
      bookmarkItems: [],
      bookmarkHasMore: false,
      limit: 50
    })
    expect(empty.items).toEqual([])
    expect(empty.hasMore).toBe(false)
    expect(empty.nextCursor).toBeNull()

    // B 路全部比 A 路新：第一页全取 B，A 游标保持 null，第二页从 A 头部继续
    const aOnly = [makeExcerpt('00000000-0000-4000-8000-000000000201', '2026-01-01T00:00:00.000Z')]
    const bNewer = buildSortedDisjointBookmarkItems(
      [
        makeLeaf('b1', '2026-10-02T00:00:00.000Z', testUrl('b1')),
        makeLeaf('b2', '2026-10-01T00:00:00.000Z', testUrl('b2'))
      ],
      new Set(),
      'newest'
    )

    const p1 = mergeVaultUnionPage({
      memoryItems: aOnly,
      memoryHasMore: false,
      bookmarkItems: bNewer,
      bookmarkHasMore: false,
      limit: 2,
      sort: 'newest',
      previousCursor: null
    })
    expect(p1.consumedMemoryCount).toBe(0)
    expect(p1.consumedBookmarkCount).toBe(2)
    expect(p1.hasMore).toBe(true)
    expect(p1.nextCursor?.memoryCursor).toBeNull()
    expect(p1.nextCursor?.memoryExhausted).toBe(false)
    expect(p1.nextCursor?.bookmarkExhausted).toBe(true)

    const drained = drainPureUnionPages(aOnly, bNewer, 2, 'newest')
    expect(drained.items.map(i => i.id)).toEqual([bNewer[0]!.id, bNewer[1]!.id, aOnly[0]!.id])
  })

  it('10k + 10k 纯函数分页拼接与全量并集逐条 ID 完全一致', () => {
    const baseMs = Date.parse('2026-01-01T00:00:00.000Z')
    const memoryItems: MemoryItem[] = []
    const activeUrls = new Set<string>()

    for (let i = 0; i < 10_000; i += 1) {
      // 刻意制造大量同毫秒 savedAt 碰撞，测试 id DESC 决胜
      const ts = new Date(baseMs + Math.floor(i / 5) * 1000).toISOString()
      const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
      const url = testUrl(`mem/${i % 8000}`)
      activeUrls.add(url)
      memoryItems.push(i % 2 === 0 ? makeExcerpt(id, ts, url) : makeBookmark(id, ts, url))
    }

    const leaves: VaultChromeBookmarkLeaf[] = []
    for (let j = 0; j < 10_000; j += 1) {
      const ts = new Date(baseMs + Math.floor(j / 4) * 1000).toISOString()
      if (j < 2000) {
        // 已对齐
        leaves.push(makeLeaf(`aligned-${j}`, ts, testUrl(`aligned/${j}`), memoryItems[j]!.id))
      } else if (j < 4000) {
        // 未入库但命中活跃 Memory URL
        leaves.push(makeLeaf(`overlap-${j}`, ts, testUrl(`mem/${j}`)))
      } else {
        // 6000 条互斥未入库书签
        leaves.push(makeLeaf(`disjoint-${j}`, ts, testUrl(`chrome-only/${j}`)))
      }
    }

    const reference = buildVaultUnionReference(memoryItems, leaves, 'newest')
    expect(reference).toHaveLength(16_000)

    const sortedA = [...memoryItems].sort((l, r) => compareVaultUnionItems(l, r, 'newest'))
    const sortedB = buildSortedDisjointBookmarkItems(leaves, activeUrls, 'newest')
    expect(sortedB).toHaveLength(6_000)

    const drained = drainPureUnionPages(sortedA, sortedB, 100, 'newest')
    expect(drained.pageCount).toBe(160)
    expect(drained.items.map(i => i.id)).toEqual(reference.map(i => i.id))
  })
})
