/**
 * Vault 切 tab 加载策略（纯函数）。
 * ready 态切筛选保持列表可见，不闪首屏骨架；首屏 / 错误重试仍走 loading。
 */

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
 * ready 切到书签树且索引已在时，可同步显示树（不走 loading）。
 */
export function canSyncShowBookmarkTree(input: {
  loadState: VaultPanelLoadState
  showingBookmarkTreeBrowse: boolean
  hasBookmarkIndex: boolean
}): boolean {
  return input.loadState === 'ready' && input.showingBookmarkTreeBrowse && input.hasBookmarkIndex
}
