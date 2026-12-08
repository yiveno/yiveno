import type { SupportedMemoryItemType } from '@/core/memory/memory-item-type'

/** 金库类型筛选（含「全部」混排）。 */
export type VaultTypeFilter = 'all' | SupportedMemoryItemType

/** 金库筛选 / 空态文案 key（由 UI `t()` 解析；core 不依赖 chrome）。 */
export interface VaultTypeFilterDef {
  filter: VaultTypeFilter
  labelKey: 'vault_filter_all' | 'vault_tab_bookmarks' | 'vault_tab_excerpts'
  emptyTitleKey:
    'vault_empty_all_title' | 'vault_empty_bookmarks_title' | 'vault_empty_excerpts_title'
  emptyBodyKey: 'vault_empty_all_body' | 'vault_empty_bookmarks_body' | 'vault_empty_excerpts_body'
}

/** 默认「全部」混排资产流。 */
export const DEFAULT_VAULT_FILTER: VaultTypeFilter = 'all'

/** URL 查询参数：金库类型筛选（刷新后恢复；全部时不写）。 */
export const VAULT_TYPE_QUERY_KEY = 'type'

/** URL 查询参数：金库查找词（Omnibox 无 Top Pick 回车预填等）。 */
export const VAULT_QUERY_KEY = 'q'

/** 金库 URL 查找词长度上限（与工具栏 input maxlength 对齐）。 */
export const VAULT_QUERY_MAX_LENGTH = 200 as const

/** 金库类型筛选定义（顺序：全部 → 摘录 → 书签）。 */
export const VAULT_TYPE_FILTERS: readonly VaultTypeFilterDef[] = [
  {
    filter: 'all',
    labelKey: 'vault_filter_all',
    emptyTitleKey: 'vault_empty_all_title',
    emptyBodyKey: 'vault_empty_all_body'
  },
  {
    filter: 'text_excerpt',
    labelKey: 'vault_tab_excerpts',
    emptyTitleKey: 'vault_empty_excerpts_title',
    emptyBodyKey: 'vault_empty_excerpts_body'
  },
  {
    filter: 'bookmark',
    labelKey: 'vault_tab_bookmarks',
    emptyTitleKey: 'vault_empty_bookmarks_title',
    emptyBodyKey: 'vault_empty_bookmarks_body'
  }
] as const

/** 解析筛选定义；非法值回退「全部」。 */
export function resolveVaultTypeFilter(filter: string | null | undefined): VaultTypeFilterDef {
  const found = VAULT_TYPE_FILTERS.find(tab => tab.filter === filter)
  return found ?? VAULT_TYPE_FILTERS[0]!
}

/** 从 location.search 解析类型筛选（旧 type=bookmark / text_excerpt 兼容）。 */
export function parseVaultTypeFromLocationSearch(search: string): VaultTypeFilter {
  const normalized = search.startsWith('?') ? search.slice(1) : search
  const value = new URLSearchParams(normalized).get(VAULT_TYPE_QUERY_KEY)
  if (value === null || value === '') {
    return DEFAULT_VAULT_FILTER
  }
  return resolveVaultTypeFilter(value).filter
}

/**
 * 将类型筛选写入 search 字符串。
 * 「全部」时去掉 type，避免多余 `?type=all`；兼容旧链接 type=bookmark / text_excerpt。
 */
export function buildVaultTypeLocationSearch(filter: VaultTypeFilter, currentSearch = ''): string {
  const normalized = currentSearch.startsWith('?') ? currentSearch.slice(1) : currentSearch
  const params = new URLSearchParams(normalized)
  if (filter === DEFAULT_VAULT_FILTER) {
    params.delete(VAULT_TYPE_QUERY_KEY)
  } else {
    params.set(VAULT_TYPE_QUERY_KEY, filter)
  }
  const query = params.toString()
  return query ? `?${query}` : ''
}

/** 从 location.search 解析金库查找词（非法/空 → ''）。 */
export function parseVaultQueryFromLocationSearch(search: string): string {
  const normalized = search.startsWith('?') ? search.slice(1) : search
  const value = new URLSearchParams(normalized).get(VAULT_QUERY_KEY)
  if (value === null) {
    return ''
  }
  return value.trim().slice(0, VAULT_QUERY_MAX_LENGTH)
}

/**
 * 写入 / 清除金库查找词，保留既有 type 等参数。
 * 空查询删除 `q`，避免残留 `?q=`。
 */
export function buildVaultQueryLocationSearch(query: string, currentSearch = ''): string {
  const normalized = currentSearch.startsWith('?') ? currentSearch.slice(1) : currentSearch
  const params = new URLSearchParams(normalized)
  const trimmed = query.trim().slice(0, VAULT_QUERY_MAX_LENGTH)
  if (!trimmed) {
    params.delete(VAULT_QUERY_KEY)
  } else {
    params.set(VAULT_QUERY_KEY, trimmed)
  }
  const next = params.toString()
  return next ? `?${next}` : ''
}

/** 单次列表拉取上限。 */
export const VAULT_LIST_LIMIT = 200

/** 仅当库内总数大于已加载条数时显示截断说明（与 Side Panel 可见上限语义一致）。 */
export function shouldShowVaultListCapNote(total: number, loaded: number): boolean {
  return total > loaded
}

/** 筛选是否为书签树浏览态（无 query 时）。 */
export function isVaultBookmarkTreeBrowse(filter: VaultTypeFilter): boolean {
  return filter === 'bookmark'
}

/** LIST / 检索 payload 的 type：全部时不传。 */
export function vaultFilterToListType(
  filter: VaultTypeFilter
): SupportedMemoryItemType | undefined {
  return filter === 'all' ? undefined : filter
}
