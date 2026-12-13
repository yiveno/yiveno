import { describe, expect, it } from 'vitest'

import {
  formatVaultBatchCountBadge,
  resolveVaultHeaderCountMode,
  resolveVaultToolbarBrowseActions,
  resolveVaultToolbarChromeGroup,
  resolveVaultToolbarEditActions
} from '@/pages/vault/vault-toolbar-chrome'
import { isVaultBatchActionEnabled } from '@/pages/vault/vault-batch-selection'

describe('vault-toolbar-chrome（批 V4）', () => {
  describe('三 tab 显示组', () => {
    it('全部 tab 露出编辑（无新增；书签卡另门控不可选）', () => {
      expect(resolveVaultToolbarBrowseActions('all')).toEqual(['edit'])
    })

    it('摘录 tab 露出新增 + 编辑', () => {
      expect(resolveVaultToolbarBrowseActions('text_excerpt')).toEqual(['add', 'edit'])
    })

    it('书签 tab 无编辑入口（树展开另门控）', () => {
      expect(resolveVaultToolbarBrowseActions('bookmark')).toEqual([])
    })
  })

  describe('编辑组替换与导出/复制启用', () => {
    it('浏览 → browse；编辑 → operation', () => {
      expect(resolveVaultToolbarChromeGroup(false)).toBe('browse')
      expect(resolveVaultToolbarChromeGroup(true)).toBe('operation')
    })

    it('编辑组固定序：退出、删除、导出、复制、全选', () => {
      expect(resolveVaultToolbarEditActions()).toEqual([
        'exit',
        'delete',
        'export',
        'copy',
        'select_all'
      ])
    })

    it('删除/导出/复制：选中 0 禁用、≥1 启用', () => {
      expect(isVaultBatchActionEnabled(0)).toBe(false)
      expect(isVaultBatchActionEnabled(1)).toBe(true)
      expect(isVaultBatchActionEnabled(7)).toBe(true)
    })
  })

  describe('对号选中与计数切换', () => {
    it('编辑态页头切已选计数；退出恢复共 N 项', () => {
      expect(resolveVaultHeaderCountMode(false)).toBe('asset_total')
      expect(resolveVaultHeaderCountMode(true)).toBe('selected_count')
    })

    it('已选可见字面为纯数字、无文案', () => {
      expect(formatVaultBatchCountBadge(0)).toBe('0')
      expect(formatVaultBatchCountBadge(3)).toBe('3')
      expect(formatVaultBatchCountBadge(12)).toBe('12')
      expect(formatVaultBatchCountBadge(-1)).toBe('0')
      expect(formatVaultBatchCountBadge(2.9)).toBe('2')
    })
  })
})
