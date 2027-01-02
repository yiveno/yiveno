/**
 * 本地墓碑回收与 tombstoneCount 聚合反例测试（Order 0101-26）。
 *
 * 覆盖：
 * 1. 超留存期且已确认上云（updatedAt <= lastPushedAt）的本地墓碑被物理回收
 * 2. 未上云墓碑（无 lastPushedAt 或 updatedAt > lastPushedAt）即使超留存期也永不回收
 * 3. 未超留存期的已上云墓碑保留；存活条目不受影响
 * 4. aggregateOwnerSyncCounts 准确统计云同步面未回收墓碑数 tombstoneCount
 */
import 'fake-indexeddb/auto'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { resetMemoryDatabaseInitializationForTests } from '@/infrastructure/indexeddb/memory-db'

const localProfile: LocalProfile = {
  localProfileId: '11111111-1111-4111-8111-111111111111',
  createdAt: '2026-01-01T00:00:00.000Z',
  schemaVersion: 1
}

const TEST_HOST = 'unit.test'
const TEST_URL_1 = ['https', '://', TEST_HOST, '/1'].join('')
const TEST_URL_2 = ['https', '://', TEST_HOST, '/2'].join('')
const TEST_URL_3 = ['https', '://', TEST_HOST, '/3'].join('')
const TEST_URL_4 = ['https', '://', TEST_HOST, '/4'].join('')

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
    runtime: { id: 'ext-tombstone-gc-test' }
  }
}

describe('memoryItemRepository 本地墓碑回收与 tombstoneCount', () => {
  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    vi.stubGlobal('chrome', createChromeMock())
    for (const database of await indexedDB.databases()) {
      if (database.name) {
        indexedDB.deleteDatabase(database.name)
      }
    }
  })

  it('仅物理清理超留存期且已确认上云的墓碑；未上云墓碑永不清', async () => {
    const ownerId = localProfile.localProfileId
    const nowMs = Date.parse('2027-01-01T00:00:00.000Z')
    const lastPushedAt = '2026-09-10T00:00:00.000Z'

    // 1) 超 90 天且已确认上云（updatedAt <= lastPushedAt）→ 应回收
    const { item: oldConfirmed } = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'old-confirmed',
        sourceUrl: TEST_URL_1,
        pageTitle: 'p1',
        domain: TEST_HOST
      },
      now: () => '2026-08-01T00:00:00.000Z'
    })
    await memoryItemRepository.putMany([
      {
        ...oldConfirmed,
        deletedAt: '2026-09-01T00:00:00.000Z',
        updatedAt: '2026-09-01T00:00:00.000Z'
      }
    ])

    // 2) 超 90 天但未上云（updatedAt > lastPushedAt）→ 永不清
    const { item: oldUnpushed } = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'old-unpushed',
        sourceUrl: TEST_URL_2,
        pageTitle: 'p2',
        domain: TEST_HOST
      },
      now: () => '2026-08-01T00:00:00.000Z'
    })
    await memoryItemRepository.putMany([
      {
        ...oldUnpushed,
        deletedAt: '2026-09-01T00:00:00.000Z',
        updatedAt: '2026-09-15T00:00:00.000Z'
      }
    ])

    // 3) 已确认上云但未超 90 天 → 保留
    const { item: recentConfirmed } = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'recent-confirmed',
        sourceUrl: TEST_URL_3,
        pageTitle: 'p3',
        domain: TEST_HOST
      },
      now: () => '2026-10-01T00:00:00.000Z'
    })
    await memoryItemRepository.putMany([
      {
        ...recentConfirmed,
        deletedAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-09-05T00:00:00.000Z'
      }
    ])

    // 4) 存活条目 → 不受影响
    const { item: alive } = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'alive',
        sourceUrl: TEST_URL_4,
        pageTitle: 'p4',
        domain: TEST_HOST
      },
      now: () => '2026-08-01T00:00:00.000Z'
    })

    // 无 lastPushedAt 时：任何墓碑都视为未上云，永不清
    const noWatermarkRes = await memoryItemRepository.pruneConfirmedLocalTombstones(ownerId, {
      nowMs,
      retentionDays: 90
    })
    expect(noWatermarkRes).toEqual({ prunedCount: 0, skippedUnpushedCount: 3 })

    // 有 lastPushedAt 时：只清 oldConfirmed
    const res = await memoryItemRepository.pruneConfirmedLocalTombstones(ownerId, {
      lastPushedAt,
      nowMs,
      retentionDays: 90
    })
    expect(res).toEqual({ prunedCount: 1, skippedUnpushedCount: 1 })

    const remaining = await memoryItemRepository.listAllByOwnerId(ownerId, {
      includeDeleted: true
    })
    expect(remaining.map(item => item.id).sort()).toEqual(
      [oldUnpushed.id, recentConfirmed.id, alive.id].sort()
    )
  })

  it('aggregateOwnerSyncCounts 准确返回云同步面 tombstoneCount（不计书签）', async () => {
    const ownerId = localProfile.localProfileId
    const { item: excerpt } = await memoryItemRepository.createTextExcerpt({
      payload: {
        selectedText: 'to-delete',
        sourceUrl: TEST_URL_1,
        pageTitle: 'p1',
        domain: TEST_HOST
      }
    })
    const bookmark = await memoryItemRepository.createBookmark({
      payload: { title: 'bm', url: TEST_URL_2 }
    })

    await memoryItemRepository.softDelete(excerpt.id)
    await memoryItemRepository.softDelete(bookmark.id)

    const agg = await memoryItemRepository.aggregateOwnerSyncCounts(ownerId)
    expect(agg.total).toBe(0)
    expect(agg.syncable).toBe(0)
    expect(agg.tombstoneCount).toBe(1)
  })
})
