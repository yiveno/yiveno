/**
 * Library 摘录重拉 loading 的 token 守卫（纯函数）。
 * 仅当本轮 requestToken 仍是最新时，才清除 loading。
 */

/** 是否应把 excerptListLoading 置回 false。 */
export function shouldClearExcerptListLoading(requestToken: number, currentToken: number): boolean {
  return requestToken === currentToken
}
