/**
 * 金库平铺列表无缝加载：IntersectionObserver 哨兵几何判定（纯函数）。
 */

/** 滚动容器外扩预取距离（px）；与 IO rootMargin 一致。 */
export const VAULT_FLAT_LIST_LOAD_ROOT_MARGIN_PX = 600

/**
 * 哨兵是否仍落在 root 可视区（含 rootMargin 外扩）。
 * 用于加载完成后若仍相交则再次触发 loadMore（IO 不会对持续相交重复回调）。
 */
export function isVaultLoadSentinelInRange(
  sentinel: Pick<DOMRectReadOnly, 'top' | 'bottom'>,
  root: Pick<DOMRectReadOnly, 'top' | 'bottom'>,
  rootMarginPx: number = VAULT_FLAT_LIST_LOAD_ROOT_MARGIN_PX
): boolean {
  return sentinel.top < root.bottom + rootMarginPx && sentinel.bottom > root.top - rootMarginPx
}
