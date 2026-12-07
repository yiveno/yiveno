import type { VaultTypeFilter } from '@/core/memory/vault-tabs'

/** 平铺列表 role=list 的 aria-label 文案 key（随当前 Tab）。 */
export type VaultListAriaLabelKey =
  'vault_filter_all' | 'vault_tab_excerpts' | 'vault_tab_bookmarks'

/** 全部 / 摘录 / 书签三态各有对应 list 标签。 */
export function resolveVaultListAriaLabelKey(filter: VaultTypeFilter): VaultListAriaLabelKey {
  if (filter === 'text_excerpt') {
    return 'vault_tab_excerpts'
  }
  if (filter === 'bookmark') {
    return 'vault_tab_bookmarks'
  }
  return 'vault_filter_all'
}
