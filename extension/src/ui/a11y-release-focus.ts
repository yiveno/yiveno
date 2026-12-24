/**
 * 即将 aria-hidden / inert 隐藏子树前：若焦点仍在子树内，移到 fallback 或 blur。
 * 避免 Chromium「Blocked aria-hidden descendant retained focus」。
 */

/**
 * 若 document.activeElement 在 subtree 内：优先 focus(fallback)，否则 blur。
 * @returns 是否挪走过焦点
 */
export function releaseFocusFromSubtree(
  subtree: Element | null | undefined,
  fallback?: HTMLElement | null
): boolean {
  if (!subtree) {
    return false
  }
  const active = document.activeElement
  if (!(active instanceof HTMLElement) || !subtree.contains(active)) {
    return false
  }
  if (fallback && fallback !== active && typeof fallback.focus === 'function') {
    fallback.focus({ preventScroll: true })
    // fallback 不可聚焦时仍须离开 hidden 子树
    if (!subtree.contains(document.activeElement)) {
      return true
    }
  }
  active.blur()
  return true
}

/**
 * 契约辅助：activeElement 不得落在任一 `[aria-hidden="true"]` 祖先的子树内。
 */
export function isActiveElementInsideAriaHidden(): boolean {
  const active = document.activeElement
  if (!(active instanceof Element)) {
    return false
  }
  return Boolean(active.closest('[aria-hidden="true"]'))
}
