/**
 * 书签树方向键（AUD-14）：纯函数，供 BookmarkVaultTree 与单测共用。
 * 取舍：扁平虚拟列表 + aria-level，不用 role=group 嵌套（与虚拟窗兼容）。
 */

export type BookmarkVaultTreeKeyboardRow = {
  kind: 'folder' | 'bookmark'
  chromeId: string
  depth: number
  /** 仅 folder */
  expanded?: boolean
}

export type BookmarkVaultTreeKeyboardAction =
  | { type: 'focus'; chromeId: string }
  | { type: 'expand'; chromeId: string; depth: number }
  | { type: 'collapse'; chromeId: string; depth: number }
  | { type: 'none' }

function findRowIndex(
  rows: readonly BookmarkVaultTreeKeyboardRow[],
  chromeId: string | null
): number {
  if (!chromeId) {
    return -1
  }
  return rows.findIndex(row => row.chromeId === chromeId)
}

/** 向上找最近的更浅层行（父文件夹）。 */
export function findBookmarkVaultTreeParentChromeId(
  rows: readonly BookmarkVaultTreeKeyboardRow[],
  index: number
): string | null {
  const current = rows[index]
  if (!current || index <= 0) {
    return null
  }
  for (let i = index - 1; i >= 0; i -= 1) {
    const candidate = rows[i]
    if (candidate && candidate.depth < current.depth) {
      return candidate.chromeId
    }
  }
  return null
}

/**
 * 解析树容器 keydown（仅方向键；Enter/Space 由各行自身处理，保持鼠标路径不变）。
 */
export function resolveBookmarkVaultTreeArrowKey(input: {
  key: string
  focusedChromeId: string | null
  rows: readonly BookmarkVaultTreeKeyboardRow[]
}): BookmarkVaultTreeKeyboardAction {
  const { key, focusedChromeId, rows } = input
  if (rows.length === 0) {
    return { type: 'none' }
  }

  let index = findRowIndex(rows, focusedChromeId)
  if (index < 0) {
    index = 0
  }
  const current = rows[index]
  if (!current) {
    return { type: 'none' }
  }

  if (key === 'ArrowDown') {
    const next = rows[index + 1]
    return next ? { type: 'focus', chromeId: next.chromeId } : { type: 'none' }
  }

  if (key === 'ArrowUp') {
    const prev = rows[index - 1]
    return prev ? { type: 'focus', chromeId: prev.chromeId } : { type: 'none' }
  }

  if (key === 'ArrowRight') {
    if (current.kind !== 'folder') {
      return { type: 'none' }
    }
    if (current.expanded !== true) {
      return { type: 'expand', chromeId: current.chromeId, depth: current.depth }
    }
    const child = rows[index + 1]
    if (child && child.depth === current.depth + 1) {
      return { type: 'focus', chromeId: child.chromeId }
    }
    return { type: 'none' }
  }

  if (key === 'ArrowLeft') {
    if (current.kind === 'folder' && current.expanded === true) {
      return { type: 'collapse', chromeId: current.chromeId, depth: current.depth }
    }
    const parentId = findBookmarkVaultTreeParentChromeId(rows, index)
    return parentId ? { type: 'focus', chromeId: parentId } : { type: 'none' }
  }

  return { type: 'none' }
}
