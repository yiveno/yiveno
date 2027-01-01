import { describe, expect, it, vi } from 'vitest'

import type { MemoryItem } from '@/core/memory/memory-item'
import {
  fetchVaultBatchMatchingSelectableIds,
  listVaultBatchSelectableIdsFromMemoryItems,
  resolveVaultBatchMatchingSelectableIdsFromCache,
  shouldDisableVaultBatchSelectAll,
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
    it('缓存未齐时 complete=false；fetch 分页后选中数=全部匹配数且含未加载 id', async () => {
      const page1 = Array.from({ length: 200 }, (_, i) => stubItem(`e-${i}`))
      const page2 = Array.from({ length: 65 }, (_, i) => stubItem(`e-${200 + i}`))
      const all = [...page1, ...page2]

      const cached = resolveVaultBatchMatchingSelectableIdsFromCache({
        activeFilter: 'text_excerpt',
        hasQuery: false,
        browseUnionAssets: [],
        loadedItems: page1,
        listTotal: all.length
      })
      expect(cached.complete).toBe(false)
      expect(cached.ids).toHaveLength(200)

      const listPage = vi.fn(async (offset: number, limit: number) => ({
        items: all.slice(offset, offset + limit),
        total: all.length
      }))
      const matchingIds = await fetchVaultBatchMatchingSelectableIds({
        listPage,
        pageLimit: 200
      })
      expect(matchingIds).toHaveLength(265)
      expect(matchingIds).toContain('e-264')
      expect(matchingIds).not.toContain('e-265')

      const selected = applyVaultBatchSelectAllOrClear(matchingIds, new Set(cached.ids))
      expect(selected.size).toBe(265)
      expect(areAllMatchingVaultItemsSelected(matchingIds, selected)).toBe(true)
      // 未加载批次 id 已在选中集
      expect(selected.has('e-200')).toBe(true)
      expect(selected.has('e-264')).toBe(true)
      expect(listPage).toHaveBeenCalled()
    })

    it('取消全选清空全部匹配 id', () => {
      const matching = ['a', 'b', 'c', 'd']
      const selected = applyVaultBatchSelectAllOrClear(matching, new Set())
      expect(selected.size).toBe(4)
      const cleared = applyVaultBatchSelectAllOrClear(matching, selected)
      expect(cleared.size).toBe(0)
    })
  })

  describe('筛选切换后全选口径跟随', () => {
    it('全部 tab 并集缓存：只收摘录、排除书签', () => {
      const union = [
        stubItem('e1', 'text_excerpt'),
        stubItem('b1', 'bookmark'),
        stubItem('e2', 'text_excerpt')
      ]
      const allTab = resolveVaultBatchMatchingSelectableIdsFromCache({
        activeFilter: 'all',
        hasQuery: false,
        browseUnionAssets: union,
        loadedItems: union.slice(0, 1),
        listTotal: 3
      })
      expect(allTab).toEqual({ ids: ['e1', 'e2'], complete: true })

      const excerptTab = resolveVaultBatchMatchingSelectableIdsFromCache({
        activeFilter: 'text_excerpt',
        hasQuery: false,
        browseUnionAssets: union,
        loadedItems: [],
        listTotal: 2
      })
      expect(excerptTab).toEqual({ ids: ['e1', 'e2'], complete: true })

      const bookmarkTab = resolveVaultBatchMatchingSelectableIdsFromCache({
        activeFilter: 'bookmark',
        hasQuery: false,
        browseUnionAssets: union,
        loadedItems: [],
        listTotal: 1
      })
      expect(bookmarkTab).toEqual({ ids: [], complete: true })
    })

    it('搜索态：已加载覆盖 total 时从命中集抽摘录；筛选 type 由上游 list 保证', () => {
      const hits = [
        stubItem('e1', 'text_excerpt'),
        stubItem('b1', 'bookmark'),
        stubItem('e2', 'text_excerpt')
      ]
      const resolved = resolveVaultBatchMatchingSelectableIdsFromCache({
        activeFilter: 'all',
        hasQuery: true,
        browseUnionAssets: [],
        loadedItems: hits,
        listTotal: 3
      })
      expect(resolved).toEqual({ ids: ['e1', 'e2'], complete: true })
    })
  })

  describe('禁用与分页拉齐', () => {
    it('busy 或确认无匹配时禁用；未齐且有已加载可选时可点', () => {
      expect(
        shouldDisableVaultBatchSelectAll({
          busy: true,
          matchingComplete: false,
          matchingCount: 10,
          loadedSelectableCount: 10,
          loadedCount: 10,
          listTotal: 100
        })
      ).toBe(true)
      expect(
        shouldDisableVaultBatchSelectAll({
          busy: false,
          matchingComplete: true,
          matchingCount: 0,
          loadedSelectableCount: 0,
          loadedCount: 0,
          listTotal: 0
        })
      ).toBe(true)
      expect(
        shouldDisableVaultBatchSelectAll({
          busy: false,
          matchingComplete: false,
          matchingCount: 0,
          loadedSelectableCount: 5,
          loadedCount: 5,
          listTotal: 100
        })
      ).toBe(false)
    })

    it('fetch 默认页宽与 schema max 对齐；空页即停', async () => {
      expect(VAULT_BATCH_SELECT_ALL_PAGE_LIMIT).toBe(500)
      const listPage = vi.fn(async () => ({ items: [] as MemoryItem[], total: 0 }))
      await expect(fetchVaultBatchMatchingSelectableIds({ listPage })).resolves.toEqual([])
      expect(listPage).toHaveBeenCalledWith(0, 500)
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
