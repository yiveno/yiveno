import { describe, expect, it, vi } from 'vitest'

import type { MemoryItem } from '@/core/memory/memory-item'
import type { VaultUnionKey } from '@/core/memory/vault-union-cursor-merge'
import {
  fetchVaultBatchMatchingSelectableIds,
  fetchVaultBatchSelectableExcerptIdsByCursor,
  listVaultBatchSelectableIdsFromMemoryItems,
  resolveVaultBatchMatchingSelectableIdsFromCache,
  shouldDisableVaultBatchSelectAll,
  VAULT_BATCH_SELECT_ALL_CURSOR_LIMIT,
  VAULT_BATCH_SELECT_ALL_PAGE_LIMIT
} from '@/pages/vault/vault-batch-select-all-query'
import {
  applyVaultBatchSelectAllOrClear,
  areAllMatchingVaultItemsSelected
} from '@/pages/vault/vault-batch-selection'

function stubItem(id: string, type: 'text_excerpt' | 'bookmark' = 'text_excerpt'): MemoryItem {
  return { id, type } as unknown as MemoryItem
}

describe('vault-batch-select-all-query', () => {
  describe('超过一页：全选覆盖未加载匹配 id', () => {
    it('缓存未齐时 complete=false；游标分页后选中数=全部匹配数且含未加载 id', async () => {
      const page1 = Array.from({ length: 200 }, (_, i) => stubItem(`e-${i}`))
      const allIds = Array.from({ length: 265 }, (_, i) => `e-${i}`)

      const cached = resolveVaultBatchMatchingSelectableIdsFromCache({
        activeFilter: 'all',
        hasQuery: false,
        loadedItems: page1,
        listTotal: 500,
        selectableExcerptCount: allIds.length
      })
      expect(cached.complete).toBe(false)
      expect(cached.ids).toHaveLength(200)

      const listPage = vi.fn(async (cursor: VaultUnionKey | null, limit: number) => {
        const start = cursor ? Number(cursor.id.slice(2)) + 1 : 0
        const slice = allIds.slice(start, start + limit)
        const lastId = slice[slice.length - 1]
        const hasMore = start + slice.length < allIds.length
        return {
          ids: slice,
          nextCursor:
            hasMore && lastId ? { savedAt: '2026-01-01T00:00:00.000Z', id: lastId } : null,
          hasMore
        }
      })

      const matchingIds = await fetchVaultBatchSelectableExcerptIdsByCursor({
        listPage,
        pageLimit: 100
      })
      expect(matchingIds).toHaveLength(265)
      expect(matchingIds).toContain('e-264')
      expect(matchingIds).not.toContain('e-265')
      expect(listPage).toHaveBeenCalledTimes(3)

      const selected = applyVaultBatchSelectAllOrClear(matchingIds, new Set(cached.ids))
      expect(selected.size).toBe(265)
      expect(areAllMatchingVaultItemsSelected(matchingIds, selected)).toBe(true)
      expect(selected.has('e-200')).toBe(true)
      expect(selected.has('e-264')).toBe(true)
    })

    it('取消全选清空全部匹配 id', () => {
      const matching = ['a', 'b', 'c', 'd']
      const selected = applyVaultBatchSelectAllOrClear(matching, new Set())
      expect(selected.size).toBe(4)
      const cleared = applyVaultBatchSelectAllOrClear(matching, selected)
      expect(cleared.size).toBe(0)
    })
  })

  describe('筛选切换与 selectableExcerptCount 口径', () => {
    it('全部 tab：首屏已覆盖总数时只收摘录；无可选摘录时同步返回 complete=true 空集', () => {
      const loaded = [
        stubItem('e1', 'text_excerpt'),
        stubItem('b1', 'bookmark'),
        stubItem('e2', 'text_excerpt')
      ]
      const smallVault = resolveVaultBatchMatchingSelectableIdsFromCache({
        activeFilter: 'all',
        hasQuery: false,
        loadedItems: loaded,
        listTotal: 3,
        selectableExcerptCount: 2
      })
      expect(smallVault).toEqual({ ids: ['e1', 'e2'], complete: true })

      const bookmarkOnlyVault = resolveVaultBatchMatchingSelectableIdsFromCache({
        activeFilter: 'all',
        hasQuery: false,
        loadedItems: [stubItem('b1', 'bookmark')],
        listTotal: 50_000,
        selectableExcerptCount: 0
      })
      expect(bookmarkOnlyVault).toEqual({ ids: [], complete: true })

      const bookmarkTab = resolveVaultBatchMatchingSelectableIdsFromCache({
        activeFilter: 'bookmark',
        hasQuery: false,
        loadedItems: [],
        listTotal: 1
      })
      expect(bookmarkTab).toEqual({ ids: [], complete: true })
    })

    it('搜索态：已加载覆盖 total 时从命中集抽摘录；超一页走 offset 分页', async () => {
      const hits = [
        stubItem('e1', 'text_excerpt'),
        stubItem('b1', 'bookmark'),
        stubItem('e2', 'text_excerpt')
      ]
      const resolved = resolveVaultBatchMatchingSelectableIdsFromCache({
        activeFilter: 'all',
        hasQuery: true,
        loadedItems: hits,
        listTotal: 3
      })
      expect(resolved).toEqual({ ids: ['e1', 'e2'], complete: true })

      const listPage = vi.fn(async (offset: number, limit: number) => ({
        items: hits.slice(offset, offset + limit),
        total: hits.length
      }))
      const ids = await fetchVaultBatchMatchingSelectableIds({ listPage, pageLimit: 2 })
      expect(ids).toEqual(['e1', 'e2'])
    })
  })

  describe('禁用与游标安全守卫', () => {
    it('全部 tab 优先以 selectableExcerptCount 判定禁用：首屏全书签但库内有摘录仍可点；0 摘录禁用', () => {
      expect(
        shouldDisableVaultBatchSelectAll({
          busy: false,
          matchingComplete: false,
          matchingCount: 0,
          loadedSelectableCount: 0,
          loadedCount: 200,
          listTotal: 50_000,
          selectableExcerptCount: 15_000
        })
      ).toBe(false)

      expect(
        shouldDisableVaultBatchSelectAll({
          busy: false,
          matchingComplete: true,
          matchingCount: 0,
          loadedSelectableCount: 0,
          loadedCount: 200,
          listTotal: 50_000,
          selectableExcerptCount: 0
        })
      ).toBe(true)

      expect(
        shouldDisableVaultBatchSelectAll({
          busy: true,
          matchingComplete: false,
          matchingCount: 10,
          loadedSelectableCount: 10,
          loadedCount: 10,
          listTotal: 100,
          selectableExcerptCount: 50
        })
      ).toBe(true)
    })

    it('默认页宽常量与 schema 对齐；游标不前进时自动止步并去重', async () => {
      expect(VAULT_BATCH_SELECT_ALL_PAGE_LIMIT).toBe(500)
      expect(VAULT_BATCH_SELECT_ALL_CURSOR_LIMIT).toBe(2000)

      const stuckCursor: VaultUnionKey = { savedAt: '2026-01-01T00:00:00.000Z', id: 'e1' }
      const listPage = vi.fn(async () => ({
        ids: ['e1', 'e1'],
        nextCursor: stuckCursor,
        hasMore: true
      }))
      const ids = await fetchVaultBatchSelectableExcerptIdsByCursor({ listPage })
      expect(ids).toEqual(['e1'])
      expect(listPage).toHaveBeenCalledTimes(2)
    })

    it('listVaultBatchSelectableIdsFromMemoryItems 只收摘录', () => {
      expect(
        listVaultBatchSelectableIdsFromMemoryItems([
          stubItem('e1'),
          stubItem('b1', 'bookmark'),
          stubItem('e2')
        ])
      ).toEqual(['e1', 'e2'])
    })
  })
})
