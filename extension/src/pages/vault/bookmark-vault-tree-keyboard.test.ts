import { describe, expect, it } from 'vitest'

import {
  findBookmarkVaultTreeParentChromeId,
  resolveBookmarkVaultTreeArrowKey,
  type BookmarkVaultTreeKeyboardRow
} from '@/pages/vault/bookmark-vault-tree-keyboard'

const SAMPLE_ROWS: BookmarkVaultTreeKeyboardRow[] = [
  { kind: 'folder', chromeId: 'f1', depth: 0, expanded: true },
  { kind: 'bookmark', chromeId: 'b1', depth: 1 },
  { kind: 'folder', chromeId: 'f2', depth: 1, expanded: false },
  { kind: 'bookmark', chromeId: 'b2', depth: 0 }
]

describe('resolveBookmarkVaultTreeArrowKey', () => {
  it('ArrowDown / ArrowUp 在可见行间移动焦点', () => {
    expect(
      resolveBookmarkVaultTreeArrowKey({
        key: 'ArrowDown',
        focusedChromeId: 'f1',
        rows: SAMPLE_ROWS
      })
    ).toEqual({ type: 'focus', chromeId: 'b1' })

    expect(
      resolveBookmarkVaultTreeArrowKey({
        key: 'ArrowUp',
        focusedChromeId: 'b1',
        rows: SAMPLE_ROWS
      })
    ).toEqual({ type: 'focus', chromeId: 'f1' })
  })

  it('ArrowRight：收起文件夹 → expand；已展开 → 焦点落到首子', () => {
    expect(
      resolveBookmarkVaultTreeArrowKey({
        key: 'ArrowRight',
        focusedChromeId: 'f2',
        rows: SAMPLE_ROWS
      })
    ).toEqual({ type: 'expand', chromeId: 'f2', depth: 1 })

    expect(
      resolveBookmarkVaultTreeArrowKey({
        key: 'ArrowRight',
        focusedChromeId: 'f1',
        rows: SAMPLE_ROWS
      })
    ).toEqual({ type: 'focus', chromeId: 'b1' })
  })

  it('ArrowLeft：展开文件夹 → collapse；否则跳父文件夹', () => {
    expect(
      resolveBookmarkVaultTreeArrowKey({
        key: 'ArrowLeft',
        focusedChromeId: 'f1',
        rows: SAMPLE_ROWS
      })
    ).toEqual({ type: 'collapse', chromeId: 'f1', depth: 0 })

    expect(
      resolveBookmarkVaultTreeArrowKey({
        key: 'ArrowLeft',
        focusedChromeId: 'b1',
        rows: SAMPLE_ROWS
      })
    ).toEqual({ type: 'focus', chromeId: 'f1' })
  })

  it('findBookmarkVaultTreeParentChromeId 找更浅层父行', () => {
    expect(findBookmarkVaultTreeParentChromeId(SAMPLE_ROWS, 2)).toBe('f1')
    expect(findBookmarkVaultTreeParentChromeId(SAMPLE_ROWS, 0)).toBeNull()
  })
})
