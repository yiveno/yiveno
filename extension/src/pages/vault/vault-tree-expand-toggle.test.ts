import { describe, expect, it } from 'vitest'

import {
  isVaultToolbarBrowseActionDisabled,
  isVaultTreeExpandToggleDisabled,
  resolveVaultTreeExpandToggleState,
  shouldClearQueryBeforeTreeExpandToggle,
  shouldShowVaultTreeExpandToggle
} from '@/pages/vault/vault-tree-expand-toggle'

describe('vault-tree-expand-toggle（批 V3）', () => {
  const all = new Set(['a', 'b', 'c'])
  const defaults = new Set(['a'])

  describe('单 icon 状态切换', () => {
    it('全开 → 收起 icon；全收 → 展开 icon', () => {
      expect(
        resolveVaultTreeExpandToggleState({
          expandedFolderIds: new Set(['a', 'b', 'c']),
          allFolderIds: all,
          defaultExpandedFolderIds: defaults
        })
      ).toEqual({ action: 'collapse', icon: 'fold_vertical', disabled: false })

      expect(
        resolveVaultTreeExpandToggleState({
          expandedFolderIds: new Set(),
          allFolderIds: all,
          defaultExpandedFolderIds: defaults
        })
      ).toEqual({ action: 'expand', icon: 'unfold_vertical', disabled: false })
    })

    it('混合态显示展开 icon（点击补全展开）', () => {
      expect(
        resolveVaultTreeExpandToggleState({
          expandedFolderIds: new Set(['a', 'b']),
          allFolderIds: all,
          defaultExpandedFolderIds: defaults
        })
      ).toEqual({ action: 'expand', icon: 'unfold_vertical', disabled: false })
    })

    it('null 默认态（仅顶层）未全开 → 展开', () => {
      expect(
        resolveVaultTreeExpandToggleState({
          expandedFolderIds: null,
          allFolderIds: all,
          defaultExpandedFolderIds: defaults
        })
      ).toEqual({ action: 'expand', icon: 'unfold_vertical', disabled: false })
    })

    it('无文件夹 → disabled', () => {
      expect(
        resolveVaultTreeExpandToggleState({
          expandedFolderIds: null,
          allFolderIds: new Set(),
          defaultExpandedFolderIds: new Set()
        })
      ).toEqual({ action: 'expand', icon: 'unfold_vertical', disabled: true })
    })
  })

  describe('挂载条件', () => {
    it('书签 tab 恒 true；其它 tab false', () => {
      expect(shouldShowVaultTreeExpandToggle({ activeFilter: 'bookmark' })).toBe(true)
      expect(shouldShowVaultTreeExpandToggle({ activeFilter: 'text_excerpt' })).toBe(false)
      expect(shouldShowVaultTreeExpandToggle({ activeFilter: 'all' })).toBe(false)
    })
  })

  describe('禁用条件（纠错轮七：当前展示条数）', () => {
    it('有匹配可用、无匹配禁用、库空禁用、无查询有数据可用', () => {
      // 有匹配（搜索命中 >0）
      expect(isVaultTreeExpandToggleDisabled({ displayedItemCount: 3 })).toBe(false)
      // 无匹配（搜索 0 命中）
      expect(isVaultTreeExpandToggleDisabled({ displayedItemCount: 0 })).toBe(true)
      // 库空
      expect(isVaultTreeExpandToggleDisabled({ displayedItemCount: 0 })).toBe(true)
      // 无查询有数据（树浏览 listTotal=库量）
      expect(isVaultTreeExpandToggleDisabled({ displayedItemCount: 12 })).toBe(false)
    })
  })

  describe('搜索态点击先清查询', () => {
    it('有查询且有匹配 → 须清；无匹配或无查询 → 不必清', () => {
      expect(
        shouldClearQueryBeforeTreeExpandToggle({
          hasQuery: true,
          debouncedQueryActive: false,
          displayedItemCount: 2
        })
      ).toBe(true)
      expect(
        shouldClearQueryBeforeTreeExpandToggle({
          hasQuery: false,
          debouncedQueryActive: true,
          displayedItemCount: 1
        })
      ).toBe(true)
      expect(
        shouldClearQueryBeforeTreeExpandToggle({
          hasQuery: true,
          debouncedQueryActive: true,
          displayedItemCount: 0
        })
      ).toBe(false)
      expect(
        shouldClearQueryBeforeTreeExpandToggle({
          hasQuery: false,
          debouncedQueryActive: false,
          displayedItemCount: 5
        })
      ).toBe(false)
    })
  })

  describe('新增/编辑禁用', () => {
    it('加载中禁用；编辑在当前列表 0 项禁用；新增空库可用', () => {
      expect(
        isVaultToolbarBrowseActionDisabled({
          loadStateReady: false,
          itemCount: 10,
          requireItems: false
        })
      ).toBe(true)
      expect(
        isVaultToolbarBrowseActionDisabled({
          loadStateReady: true,
          itemCount: 0,
          requireItems: false
        })
      ).toBe(false)
      expect(
        isVaultToolbarBrowseActionDisabled({
          loadStateReady: true,
          itemCount: 0,
          requireItems: true
        })
      ).toBe(true)
      expect(
        isVaultToolbarBrowseActionDisabled({
          loadStateReady: true,
          itemCount: 3,
          requireItems: true
        })
      ).toBe(false)
    })
  })
})
