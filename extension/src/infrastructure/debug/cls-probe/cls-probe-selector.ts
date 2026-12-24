/**
 * DEV CLS 探针：为偏移源节点拼尽力选择器（短、可读、可日志）。
 */

const MAX_SELECTOR_LEN = 120

function escapeIdent(raw: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(raw)
  }
  return raw.replace(/[^a-zA-Z0-9_-]/g, '\\$&')
}

/** 单节点 → 短选择器；无 id/class 时退回 tag */
export function describeClsSourceNode(node: Node | null | undefined): string | null {
  if (!node || !(node instanceof Element)) {
    return null
  }
  const el = node
  if (el.id) {
    const sel = `#${escapeIdent(el.id)}`
    return sel.length <= MAX_SELECTOR_LEN ? sel : sel.slice(0, MAX_SELECTOR_LEN)
  }
  const tag = el.tagName.toLowerCase()
  const className = typeof el.className === 'string' ? el.className.trim() : ''
  if (className) {
    const parts = className
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 3)
      .map(c => `.${escapeIdent(c)}`)
    const sel = `${tag}${parts.join('')}`
    return sel.length <= MAX_SELECTOR_LEN ? sel : sel.slice(0, MAX_SELECTOR_LEN)
  }
  const testId = el.getAttribute('data-testid')
  if (testId) {
    const sel = `${tag}[data-testid="${testId}"]`
    return sel.length <= MAX_SELECTOR_LEN ? sel : sel.slice(0, MAX_SELECTOR_LEN)
  }
  return tag
}
