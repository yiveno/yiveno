import { describe, expect, it } from 'vitest'

import {
  resolveVaultTreeExpandToggleState,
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

  describe('显示条件', () => {
    it('仅书签 tab + 树浏览显示；摘录 tab 不显示', () => {
      expect(
        shouldShowVaultTreeExpandToggle({
          activeFilter: 'bookmark',
          showingBookmarkTreeBrowse: true
        })
      ).toBe(true)
      expect(
        shouldShowVaultTreeExpandToggle({
          activeFilter: 'text_excerpt',
          showingBookmarkTreeBrowse: false
        })
      ).toBe(false)
      expect(
        shouldShowVaultTreeExpandToggle({
          activeFilter: 'bookmark',
          showingBookmarkTreeBrowse: false
        })
      ).toBe(false)
    })
  })
})
