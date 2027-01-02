/**
 * 云同步增量：listByOwnerUpdatedAfter 与全量过滤等价；水位失败路径由 handler 测。
 */
import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { resetMemoryDatabaseInitializationForTests } from '@/infrastructure/indexeddb/memory-db'
import { selectMemoryItemsToPush } from '@/core/memory/select-memory-items-to-push'

const localProfile: LocalProfile = {
  localProfileId: '11111111-1111-4111-8111-111111111111',
  createdAt: '2026-07-22T05:00:00.000Z',
  schemaVersion: 1
}

function createChromeMock() {
  const store: Record<string, unknown> = {
    [LOCAL_PROFILE_STORAGE_KEY]: localProfile
  }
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
        set: vi.fn(async (items: Record<string, unknown>) => {
          Object.assign(store, items)
        }),
        remove: vi.fn(async () => undefined)
      }
    },
    runtime: { id: 'ext-sync-incr-test' }
  }
}

describe('listByOwnerUpdatedAfter · 增量与全量等价', () => {
  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    vi.stubGlobal('chrome', createChromeMock())
    for (const database of await indexedDB.databases()) {
      if (database.name) {
        indexedDB.deleteDatabase(database.name)
      }
    }
  })

  it('有水位时增量候选经 selectMemoryItemsToPush 与全量结果一致', async () => {
    const watermark = '2026-02-01T12:00:00.000Z'
    await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'old',
        sourceUrl: 'https://example.com/old',
        pageTitle: 'old',
        domain: 'example.com'
      },
      now: () => '2026-02-01T00:00:00.000Z'
    })
    const { item: newer } = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'new',
        sourceUrl: 'https://example.com/new',
        pageTitle: 'new',
        domain: 'example.com'
      },
      now: () => '2026-02-01T12:00:01.000Z'
    })
    await memoryItemRepository.createBookmark({
      payload: {
        title: 'bm',
        url: 'https://example.com/b',
        chromeBookmarkId: '99'
      },
      now: () => '2026-03-01T00:00:00.000Z'
    })

    const all = await memoryItemRepository.listAllByOwnerId(localProfile.localProfileId, {
      includeDeleted: true
    })
    const incremental = await memoryItemRepository.listByOwnerUpdatedAfter(
      localProfile.localProfileId,
      watermark,
      { includeDeleted: true }
    )

    const fromFull = selectMemoryItemsToPush(all, watermark)
    const fromIncr = selectMemoryItemsToPush(incremental, watermark)
    expect(fromIncr.map(item => item.id).sort()).toEqual(fromFull.map(item => item.id).sort())
    expect(fromIncr.map(item => item.id)).toEqual([newer.id])
  })

  it('countByOwnerId type=text_excerpt 与全量过滤条数一致', async () => {
    await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'a',
        sourceUrl: 'https://example.com/a',
        pageTitle: 'a',
        domain: 'example.com'
      }
    })
    await memoryItemRepository.createBookmark({
      payload: { title: 'b', url: 'https://example.com/b' }
    })

    const count = await memoryItemRepository.countByOwnerId(localProfile.localProfileId, {
      type: 'text_excerpt'
    })
    const all = await memoryItemRepository.listAllByOwnerId(localProfile.localProfileId)
    expect(count).toBe(all.filter(item => item.type === 'text_excerpt').length)
    expect(count).toBe(1)
  })

  it('aggregateOwnerSyncCounts：pending 严格大于水位；同毫秒不计；软删待推计入', async () => {
    const watermark = '2026-02-01T12:00:00.000Z'
    await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'old',
        sourceUrl: 'https://example.com/old',
        pageTitle: 'old',
        domain: 'example.com'
      },
      now: () => '2026-02-01T00:00:00.000Z'
    })
    await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'same',
        sourceUrl: 'https://example.com/same',
        pageTitle: 'same',
        domain: 'example.com'
      },
      now: () => watermark
    })
    const { item: newer } = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'newer',
        sourceUrl: 'https://example.com/newer',
        pageTitle: 'newer',
        domain: 'example.com'
      },
      now: () => '2026-02-01T12:00:01.000Z'
    })
    await memoryItemRepository.createBookmark({
      payload: {
        title: 'bm',
        url: 'https://example.com/b',
        chromeBookmarkId: '88'
      },
      now: () => '2026-03-01T00:00:00.000Z'
    })

    const agg = await memoryItemRepository.aggregateOwnerSyncCounts(localProfile.localProfileId, {
      lastPushedAt: watermark
    })
    const all = await memoryItemRepository.listAllByOwnerId(localProfile.localProfileId, {
      includeDeleted: true
    })
    expect(agg.total).toBe(all.filter(item => item.deletedAt == null).length)
    expect(agg.syncable).toBe(
      all.filter(item => item.deletedAt == null && item.type === 'text_excerpt').length
    )
    // 同毫秒不计；仅 newer
    expect(agg.pendingPush).toBe(1)

    await memoryItemRepository.softDelete(newer.id)
    const afterSoft = await memoryItemRepository.aggregateOwnerSyncCounts(
      localProfile.localProfileId,
      { lastPushedAt: watermark }
    )
    expect(afterSoft.syncable).toBe(2)
    expect(afterSoft.pendingPush).toBe(1)

    // 无水位：软删墓碑不计；活跃摘录仍全计
    const noWatermark = await memoryItemRepository.aggregateOwnerSyncCounts(
      localProfile.localProfileId
    )
    expect(noWatermark.pendingPush).toBe(2)
  })

  it('aggregateOwnerSyncCounts：无水位且仅软删墓碑 → pending=0', async () => {
    const { item } = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'solo',
        sourceUrl: 'https://example.com/solo',
        pageTitle: 'solo',
        domain: 'example.com'
      },
      now: () => '2026-03-01T00:00:00.000Z'
    })
    await memoryItemRepository.softDelete(item.id)
    const agg = await memoryItemRepository.aggregateOwnerSyncCounts(localProfile.localProfileId)
    expect(agg.syncable).toBe(0)
    expect(agg.pendingPush).toBe(0)
  })

  it('9-102-2：listPageByUpdatedAtCursor 同刻 updatedAt 集群跨多批零漏推零重复', async () => {
    const sameTs = '2026-05-01T12:00:00.000Z'
    const total = 520
    const createdIds: string[] = []
    for (let i = 0; i < total; i += 1) {
      const { item } = await memoryItemRepository.createTextExcerpt({
        payload: {
          selectedText: `cluster-${i}`,
          sourceUrl: `https://example.com/c/${i}`,
          pageTitle: `c-${i}`,
          domain: 'example.com'
        },
        now: () => sameTs
      })
      createdIds.push(item.id)
    }
    // 混入一条书签（非云同步面），验证 countSyncablePushCandidates 只计摘录
    await memoryItemRepository.createBookmark({
      payload: { title: 'bm', url: 'https://example.com/bm' },
      now: () => sameTs
    })

    const countAll = await memoryItemRepository.countSyncablePushCandidates({
      ownerId: localProfile.localProfileId
    })
    expect(countAll).toBe(total)

    const seen: string[] = []
    let cursor: { updatedAt: string; id: string } | null = null
    let pages = 0
    for (;;) {
      const page = await memoryItemRepository.listPageByUpdatedAtCursor({
        ownerId: localProfile.localProfileId,
        cursor,
        limit: 200,
        includeDeleted: true,
        syncableOnly: true
      })
      expect(page.items.length).toBeLessThanOrEqual(200)
      for (const item of page.items) {
        seen.push(item.id)
      }
      pages += 1
      if (!page.hasMore) {
        break
      }
      expect(page.nextCursor).not.toBeNull()
      cursor = page.nextCursor
    }

    expect(pages).toBe(3)
    expect(seen).toHaveLength(total)
    expect(new Set(seen).size).toBe(total)
    expect([...seen].sort()).toEqual([...createdIds].sort())
    for (let i = 1; i < seen.length; i += 1) {
      expect(seen[i - 1]! < seen[i]!).toBe(true)
    }

    // 中途游标计数：跳过前 200 条后剩余应精确为 320
    const midCursor = { updatedAt: sameTs, id: seen[199]! }
    const remaining = await memoryItemRepository.countSyncablePushCandidates({
      ownerId: localProfile.localProfileId,
      cursor: midCursor
    })
    expect(remaining).toBe(total - 200)
  })
})
