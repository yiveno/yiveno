/**
 * 金库搜索条件面板：展开/收起纯逻辑（不重置 query / 筛选 / 排序，不触发加载）。
 */

import { VAULT_TYPE_FILTERS, type VaultTypeFilter } from '@/core/memory/vault-tabs'

/** Esc 收起条件面板（始终折叠；调用方负责焦点回入口）。 */
export function collapseVaultCriteriaOnEscape(): false {
  return false
}

/**
 * 点击面板外时的展开态。
 * @param clickInsideEntryOrPanel 点击是否落在入口或面板内
 */
export function resolveVaultCriteriaExpandedOnPointerDown(
  currentlyExpanded: boolean,
  clickInsideEntryOrPanel: boolean
): boolean {
  if (!currentlyExpanded) {
    return false
  }
  if (clickInsideEntryOrPanel) {
    return true
  }
  return false
}

/** 聚焦或点击入口 → 展开。 */
export function expandVaultCriteriaOnEntryActivate(): true {
  return true
}

/** 类型 chips 与 activeFilter 同源 id 列表（顺序与 VAULT_TYPE_FILTERS 一致）。 */
export function listVaultFilterChipIds(): readonly VaultTypeFilter[] {
  return VAULT_TYPE_FILTERS.map(def => def.filter)
}

/** 校验 chip id 是否为合法筛选（与 resolveVaultTypeFilter 同源闭集）。 */
export function isVaultFilterChipId(value: string): value is VaultTypeFilter {
  return VAULT_TYPE_FILTERS.some(def => def.filter === value)
}
