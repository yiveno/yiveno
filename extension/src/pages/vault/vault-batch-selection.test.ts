import { describe, expect, it } from 'vitest'

import {
  applyVaultBatchSelectAllOrClear,
  areAllMatchingVaultItemsSelected,
  countVaultBatchSelectionByKind,
  isVaultBatchActionEnabled,
  isVaultBatchSelectableItem,
  listVaultBatchSelectableIds,
  resolveVaultExportScopeMode,
  shouldClearVaultBatchSelectionOnViewChange,
  shouldExitVaultBatchModeForTab,
  vaultBatchDeleteConfirmPlaceholders,
  type VaultBatchItemKind
} from '@/pages/vault/vault-batch-selection'

describe('vault-batch-selection', () => {
  describe('模式切换（browse ↔ operation / 全选）', () => {
    it('浏览模式导出范围为 all_in_view；操作模式为 selected', () => {
      expect(resolveVaultExportScopeMode('browse')).toBe('all_in_view')
      expect(resolveVaultExportScopeMode('operation')).toBe('selected')
    })

    it('全选覆盖匹配全集 id（含未加载）；再点变为取消全选', () => {
      const matching = ['a', 'b', 'c', 'unloaded']
      const selected = applyVaultBatchSelectAllOrClear(matching, new Set(['a']))
      expect([...selected]).toEqual(['a', 'b', 'c', 'unloaded'])
      expect(areAllMatchingVaultItemsSelected(matching, selected)).toBe(true)
      // 仅已加载子集已勾 ≠ 全选完成
      expect(areAllMatchingVaultItemsSelected(matching, new Set(['a', 'b', 'c']))).toBe(false)
      const cleared = applyVaultBatchSelectAllOrClear(matching, selected)
      expect(cleared.size).toBe(0)
    })
  })

  describe('书签只读与摘录可选', () => {
    it('切到书签 tab 须退出编辑态', () => {
      expect(shouldExitVaultBatchModeForTab('bookmark')).toBe(true)
      expect(shouldExitVaultBatchModeForTab('all')).toBe(false)
      expect(shouldExitVaultBatchModeForTab('text_excerpt')).toBe(false)
    })

    it('全部 tab 书签不可选；仅摘录可进选中/全选', () => {
      expect(isVaultBatchSelectableItem({ kind: 'bookmark' })).toBe(false)
      expect(isVaultBatchSelectableItem({ kind: 'bookmark', chromeOnly: true })).toBe(false)
      expect(isVaultBatchSelectableItem({ kind: 'text_excerpt' })).toBe(true)
      expect(isVaultBatchSelectableItem({ kind: 'text_excerpt', chromeOnly: true })).toBe(false)
      expect(
        listVaultBatchSelectableIds([
          { id: 'e1', kind: 'text_excerpt' },
          { id: 'b1', kind: 'bookmark' },
          { id: 'b2', kind: 'bookmark', chromeOnly: true }
        ])
      ).toEqual(['e1'])
    })
  })

  describe('范围清空（切 tab / 改搜索词）', () => {
    it('filter 或 query 变化时清空；仅草稿级不变不触发', () => {
      expect(
        shouldClearVaultBatchSelectionOnViewChange(
          { filter: 'all', query: '' },
          { filter: 'bookmark', query: '' }
        )
      ).toBe(true)
      expect(
        shouldClearVaultBatchSelectionOnViewChange(
          { filter: 'all', query: '' },
          { filter: 'all', query: 'react' }
        )
      ).toBe(true)
      expect(
        shouldClearVaultBatchSelectionOnViewChange(
          { filter: 'all', query: 'react' },
          { filter: 'all', query: 'react' }
        )
      ).toBe(false)
    })
  })

  describe('启用条件（选中 ≥1）', () => {
    it('0 禁用；≥1 可用', () => {
      expect(isVaultBatchActionEnabled(0)).toBe(false)
      expect(isVaultBatchActionEnabled(1)).toBe(true)
      expect(isVaultBatchActionEnabled(12)).toBe(true)
    })
  })

  describe('删除构成文案占位', () => {
    it('按 id→类型统计摘录/书签；缺映射不计；占位三元组可插值', () => {
      const idToKind = new Map<string, VaultBatchItemKind>([
        ['e1', 'text_excerpt'],
        ['e2', 'text_excerpt'],
        ['b1', 'bookmark']
      ])
      const composition = countVaultBatchSelectionByKind(
        new Set(['e1', 'e2', 'b1', 'ghost']),
        idToKind
      )
      expect(composition).toEqual({ total: 3, excerpts: 2, bookmarks: 1 })
      expect(vaultBatchDeleteConfirmPlaceholders(composition)).toEqual(['3'])
    })
  })
})
