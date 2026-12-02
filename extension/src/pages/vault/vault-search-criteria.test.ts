import { describe, expect, it } from 'vitest'

import { VAULT_TYPE_FILTERS } from '@/core/memory/vault-tabs'
import {
  isVaultToolbarSearchExpanded,
  resolveVaultToolbarSearchExpandedOnBlur
} from '@/pages/vault/vault-search-criteria'

describe('vault 工具栏查找展开态', () => {
  it('点开或有字即展开；空且未点开则收起', () => {
    expect(isVaultToolbarSearchExpanded('', false)).toBe(false)
    expect(isVaultToolbarSearchExpanded('', true)).toBe(true)
    expect(isVaultToolbarSearchExpanded('  note  ', false)).toBe(true)
    expect(isVaultToolbarSearchExpanded('   ', false)).toBe(false)
  })

  it('失焦：有字保持展开；空收回', () => {
    expect(resolveVaultToolbarSearchExpandedOnBlur('clue')).toBe(true)
    expect(resolveVaultToolbarSearchExpandedOnBlur('')).toBe(false)
    expect(resolveVaultToolbarSearchExpandedOnBlur('   ')).toBe(false)
  })
})

describe('vault 类型选项卡与 activeFilter 同源', () => {
  it('AppSectionTabs items.id 与 VAULT_TYPE_FILTERS 顺序一致（绑定 activeFilter）', () => {
    /** 与 Vault.vue vaultTypeTabItems 同源接法（id = filter）。 */
    const tabItemIds = VAULT_TYPE_FILTERS.map(tab => tab.filter)
    expect(tabItemIds).toEqual(['all', 'text_excerpt', 'bookmark'])
  })
})
