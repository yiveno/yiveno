/**
 * Vault 摘录 / 首屏加载态守卫（纯函数）。
 * - token：仅当本轮 requestToken 仍是最新时，才清除 excerptListLoading
 * - silent 书签树：不得抢先把首屏 loadState 置 ready
 * - listRefreshing：仅「已 ready + 有内容 + 显式长任务置位 excerptListLoading」才叠模糊遮罩
 * - ready 切 tab / 换筛 / 查询重拉：禁止置 excerptListLoading（保持列表可见，原子替换）
 */

/** 页面级加载态（与 Vault.vue / panel-tab-switch 对齐）。 */
export type VaultExcerptLoadState = 'loading' | 'ready' | 'error'

/** 是否应把 excerptListLoading 置回 false。 */
export function shouldClearExcerptListLoading(requestToken: number, currentToken: number): boolean {
  return requestToken === currentToken
}

/**
 * 书签树拉取完成后是否应把页面 loadState 置 ready。
 * silent（并为平铺首屏服务）时由调用方在摘录/并集算完后再置 ready。
 */
export function shouldSetLoadStateReadyAfterBookmarkTree(silent: boolean): boolean {
  return !silent
}

/**
 * 平铺重拉时是否置 excerptListLoading（进而可能叠模糊遮罩）。
 * 仅非 ready（首屏 / 错误重试骨架路径）才置位；已 ready 保持列表可见、零遮罩。
 */
export function shouldSetExcerptListLoadingOnFlatReload(loadState: VaultExcerptLoadState): boolean {
  return loadState !== 'ready'
}

/**
 * 是否进入列表静默刷新态（非首屏骨架）。
 * 首屏仍用 loading 骨架；遮罩仅留给显式长任务（调用方在 ready 下主动置 excerptListLoading）。
 * ready 切 tab / 查询重拉默认不置位 → 不进本态。
 */
export function shouldShowVaultListRefreshing(input: {
  excerptListLoading: boolean
  loadState: VaultExcerptLoadState
  listRowCount: number
}): boolean {
  return input.excerptListLoading && input.loadState === 'ready' && input.listRowCount > 0
}
