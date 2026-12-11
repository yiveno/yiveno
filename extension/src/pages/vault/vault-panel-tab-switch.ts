/**
 * Vault 切 tab 加载策略（纯函数）。
 * ready 态切筛选保持列表可见，不闪首屏骨架；首屏 / 错误重试仍走 loading。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import { paginateVaultUnionAssets } from '@/core/memory/vault-asset-union'
import { VAULT_LIST_LIMIT, type VaultTypeFilter } from '@/core/memory/vault-tabs'

/** 页面级加载态（与 Vault.vue LoadState 对齐）。 */
export type VaultPanelLoadState = 'loading' | 'ready' | 'error'

/**
 * 切 tab / 重载时是否应把页面置为 loading 骨架。
 * 仅非 ready（首屏或错误重试）才闪骨架；已 ready 保持列表可见。
 */
export function shouldSetLoadStateLoadingOnPanelLoad(loadState: VaultPanelLoadState): boolean {
  return loadState !== 'ready'
}

/**
 * ready 切 tab 的加载策略：骨架与刷新遮罩均不得进入。
 * 与 shouldSetLoadStateLoadingOnPanelLoad / shouldSetExcerptListLoadingOnFlatReload 对齐。
 */
export function resolveReadyTabSwitchLoadingFlags(loadState: VaultPanelLoadState): {
  setLoadStateLoading: boolean
  setExcerptListLoading: boolean
} {
  const enterLoading = shouldSetLoadStateLoadingOnPanelLoad(loadState)
  return {
    setLoadStateLoading: enterLoading,
    setExcerptListLoading: enterLoading
  }
}

/**
 * 浏览态能否从并集缓存同步派生平铺列表（全部 / 摘录）。
 * 有 query 或并集未加载时走异步重查。
 */
export function canSyncApplyBrowseFlatFromUnionCache(input: {
  hasActiveVaultQuery: boolean
  activeFilter: VaultTypeFilter
  browseUnionAssetsLength: number
}): boolean {
  if (input.hasActiveVaultQuery) {
    return false
  }
  if (input.browseUnionAssetsLength <= 0) {
    return false
  }
  return input.activeFilter === 'all' || input.activeFilter === 'text_excerpt'
}

/** 从并集派生摘录子集（仅 `text_excerpt`；书签合成项排除）。 */
export function filterBrowseUnionToExcerptAssets(assets: readonly MemoryItem[]): MemoryItem[] {
  return assets.filter(item => item.type === 'text_excerpt')
}

/**
 * 从并集缓存同步得到平铺首屏切片与总数。
 * 摘录 tab：过滤后再按既有 `VAULT_LIST_LIMIT` 分页。
 */
export function buildBrowseFlatSliceFromUnionCache(input: {
  activeFilter: 'all' | 'text_excerpt'
  browseUnionAssets: readonly MemoryItem[]
  limit?: number
}): {
  items: MemoryItem[]
  total: number
} {
  const limit = input.limit ?? VAULT_LIST_LIMIT
  const source =
    input.activeFilter === 'text_excerpt'
      ? filterBrowseUnionToExcerptAssets(input.browseUnionAssets)
      : input.browseUnionAssets
  return {
    items: paginateVaultUnionAssets(source, 0, limit),
    total: source.length
  }
}

/**
 * ready 切到书签树且索引已在时，可同步显示树（不走 loading）。
 */
export function canSyncShowBookmarkTree(input: {
  loadState: VaultPanelLoadState
  showingBookmarkTreeBrowse: boolean
  hasBookmarkIndex: boolean
}): boolean {
  return input.loadState === 'ready' && input.showingBookmarkTreeBrowse && input.hasBookmarkIndex
}
