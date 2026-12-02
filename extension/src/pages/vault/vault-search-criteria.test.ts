import { describe, expect, it } from 'vitest'

import { VAULT_TYPE_FILTERS } from '@/core/memory/vault-tabs'
import {
  collapseVaultCriteriaOnEscape,
  expandVaultCriteriaOnEntryActivate,
  isVaultFilterChipId,
  listVaultFilterChipIds,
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

describe('vault filter chips 与 activeFilter 同源', () => {
  it('chip id 列表与 VAULT_TYPE_FILTERS 顺序一致', () => {
    expect([...listVaultFilterChipIds()]).toEqual(VAULT_TYPE_FILTERS.map(def => def.filter))
    expect(isVaultFilterChipId('all')).toBe(true)
    expect(isVaultFilterChipId('text_excerpt')).toBe(true)
    expect(isVaultFilterChipId('bookmark')).toBe(true)
    expect(isVaultFilterChipId('nope')).toBe(false)
  })
})
