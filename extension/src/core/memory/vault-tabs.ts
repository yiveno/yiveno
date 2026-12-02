import type { SupportedMemoryItemType } from '@/core/memory/memory-item-type'

/** 金库 Tab 文案 key（由 UI `t()` 解析；core 不依赖 chrome）。 */
export interface VaultTypeTabDef {
  type: SupportedMemoryItemType
  labelKey: 'vault_tab_bookmarks' | 'vault_tab_excerpts'
  emptyTitleKey: 'vault_empty_bookmarks_title' | 'vault_empty_excerpts_title'
  emptyBodyKey: 'vault_empty_bookmarks_body' | 'vault_empty_excerpts_body'
}

/** 默认选中摘录（核心资产主角；书签为配角）。 */
export const DEFAULT_VAULT_TYPE: SupportedMemoryItemType = 'text_excerpt'

/** URL 查询参数：金库类型 Tab（刷新后恢复）。 */
export const VAULT_TYPE_QUERY_KEY = 'type'

/** 金库类型 Tab 定义（顺序即侧栏顺序：摘录优先）。 */
export const VAULT_TYPE_TABS: readonly VaultTypeTabDef[] = [
  {
    type: 'text_excerpt',
    labelKey: 'vault_tab_excerpts',
    emptyTitleKey: 'vault_empty_excerpts_title',
    emptyBodyKey: 'vault_empty_excerpts_body'
  },
  {
    type: 'bookmark',
    labelKey: 'vault_tab_bookmarks',
    emptyTitleKey: 'vault_empty_bookmarks_title',
    emptyBodyKey: 'vault_empty_bookmarks_body'
  }
] as const

/** 解析 Tab 定义；非法值回退默认摘录。 */
export function resolveVaultTypeTab(type: string | null | undefined): VaultTypeTabDef {
  const found = VAULT_TYPE_TABS.find(tab => tab.type === type)
  return found ?? VAULT_TYPE_TABS[0]!
}

/** 从 location.search 解析类型 Tab。 */
export function parseVaultTypeFromLocationSearch(search: string): SupportedMemoryItemType {
  const normalized = search.startsWith('?') ? search.slice(1) : search
  const value = new URLSearchParams(normalized).get(VAULT_TYPE_QUERY_KEY)
  return resolveVaultTypeTab(value).type
}

/**
 * 将类型 Tab 写入 search 字符串。
 * 默认摘录时去掉 type，避免多余 `?type=text_excerpt`。
 */
export function buildVaultTypeLocationSearch(
  type: SupportedMemoryItemType,
  currentSearch = ''
): string {
  const normalized = currentSearch.startsWith('?') ? currentSearch.slice(1) : currentSearch
  const params = new URLSearchParams(normalized)
  if (type === DEFAULT_VAULT_TYPE) {
    params.delete(VAULT_TYPE_QUERY_KEY)
  } else {
    params.set(VAULT_TYPE_QUERY_KEY, type)
  }
  const query = params.toString()
  return query ? `?${query}` : ''
}

/** 单次列表拉取上限。 */
export const VAULT_LIST_LIMIT = 200

/** 仅当库内总数大于已加载条数时显示截断说明（与 Side Panel 可见上限语义一致）。 */
export function shouldShowVaultListCapNote(total: number, loaded: number): boolean {
  return total > loaded
}
