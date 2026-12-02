import { describe, expect, it } from 'vitest'

import { VAULT_TYPE_FILTERS } from '@/core/memory/vault-tabs'
import {
  collapseVaultCriteriaOnEscape,
  expandVaultCriteriaOnEntryActivate,
  resolveVaultCriteriaExpandedOnPointerDown
} from '@/pages/vault/vault-search-criteria'

describe('vault-search-criteria 面板展开收起', () => {
  it('聚焦/点击入口展开；Esc 收起', () => {
    expect(expandVaultCriteriaOnEntryActivate()).toBe(true)
    expect(collapseVaultCriteriaOnEscape()).toBe(false)
  })

  it('点击面板外收起；点入口/面板内保持展开', () => {
    expect(resolveVaultCriteriaExpandedOnPointerDown(true, false)).toBe(false)
    expect(resolveVaultCriteriaExpandedOnPointerDown(true, true)).toBe(true)
    expect(resolveVaultCriteriaExpandedOnPointerDown(false, false)).toBe(false)
  })
})

describe('vault 类型选项卡与 activeFilter 同源', () => {
  it('AppSectionTabs items.id 与 VAULT_TYPE_FILTERS 顺序一致（绑定 activeFilter）', () => {
    /** 与 Vault.vue vaultTypeTabItems 同源接法（id = filter）。 */
    const tabItemIds = VAULT_TYPE_FILTERS.map(tab => tab.filter)
    expect(tabItemIds).toEqual(['all', 'text_excerpt', 'bookmark'])
  })
})
