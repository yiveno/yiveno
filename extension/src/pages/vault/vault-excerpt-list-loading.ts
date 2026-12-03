/**
 * Vault 摘录 / 首屏加载态守卫（纯函数）。
 * - token：仅当本轮 requestToken 仍是最新时，才清除 excerptListLoading
 * - silent 书签树：不得抢先把首屏 loadState 置 ready
 * - listRefreshing：仅 ready 且列表已有内容时叠刷新遮罩（模糊 + loading 图标）
 */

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
 * 是否进入列表静默刷新态（非首屏骨架）。
 * 首屏 / 空列表时仍用 loading 骨架；有内容时由内容区叠模糊遮罩 + loading 图标。
 */
export function shouldShowVaultListRefreshing(input: {
  excerptListLoading: boolean
  loadState: 'loading' | 'ready' | 'error'
  listRowCount: number
}): boolean {
  return input.excerptListLoading && input.loadState === 'ready' && input.listRowCount > 0
}
