import { describe, expect, it } from 'vitest'

import type { BookmarkVaultVisibleRow } from '@/core/memory/bookmark-vault-index'
import {
  buildBookmarkVaultRowMemoDeps,
  type BookmarkVaultRowMemoContext
} from '@/pages/vault/bookmark-vault-tree-row-memo'

function baseBookmarkRow(
  overrides: Partial<BookmarkVaultVisibleRow> = {}
): BookmarkVaultVisibleRow {
  return {
    kind: 'bookmark',
    chromeId: 'bm-1',
    depth: 1,
    title: 'Title',
    url: 'https://example.com',
    memoryItemId: '11111111-1111-4111-8111-111111111111',
    hasNote: false,
    note: 'note',
    savedAt: '2026-07-22T06:00:00.000Z',
    ...overrides
  }
}

const baseCtx: BookmarkVaultRowMemoContext = {
  showDetailExportSelection: false,
  detailExportSelectionRevision: 0,
  exportSelected: false,
  showUnsyncedFlags: true
}

describe('buildBookmarkVaultRowMemoDeps', () => {
  it('note 变化 → 依赖数组变化', () => {
    const a = buildBookmarkVaultRowMemoDeps(baseBookmarkRow({ note: 'a' }), baseCtx)
    const b = buildBookmarkVaultRowMemoDeps(baseBookmarkRow({ note: 'b' }), baseCtx)
    expect(a).not.toEqual(b)
  })

  it('expanded 变化 → 依赖数组变化', () => {
    const folder: BookmarkVaultVisibleRow = {
      kind: 'folder',
      chromeId: 'f-1',
      depth: 0,
      title: 'Folder',
      hasNote: false,
      expanded: false
    }
    const a = buildBookmarkVaultRowMemoDeps(folder, baseCtx)
    const b = buildBookmarkVaultRowMemoDeps({ ...folder, expanded: true }, baseCtx)
    expect(a).not.toEqual(b)
  })

  it('title 变化 → 依赖数组变化', () => {
    const a = buildBookmarkVaultRowMemoDeps(baseBookmarkRow({ title: 'A' }), baseCtx)
    const b = buildBookmarkVaultRowMemoDeps(baseBookmarkRow({ title: 'B' }), baseCtx)
    expect(a).not.toEqual(b)
  })

  it('exportSelected 变化 → 依赖数组变化', () => {
    const row = baseBookmarkRow()
    const a = buildBookmarkVaultRowMemoDeps(row, { ...baseCtx, exportSelected: false })
    const b = buildBookmarkVaultRowMemoDeps(row, { ...baseCtx, exportSelected: true })
    expect(a).not.toEqual(b)
  })

  it('hoverFocusActive 变化 → 依赖数组变化', () => {
    const row = baseBookmarkRow()
    const a = buildBookmarkVaultRowMemoDeps(row, { ...baseCtx, hoverFocusActive: false })
    const b = buildBookmarkVaultRowMemoDeps(row, { ...baseCtx, hoverFocusActive: true })
    expect(a).not.toEqual(b)
  })

  it('highlightTermsKey 变化 → 依赖数组变化', () => {
    const row = baseBookmarkRow()
    const a = buildBookmarkVaultRowMemoDeps(row, { ...baseCtx, highlightTermsKey: '' })
    const b = buildBookmarkVaultRowMemoDeps(row, { ...baseCtx, highlightTermsKey: 'retention' })
    expect(a).not.toEqual(b)
  })

  it('输入完全相同 → 数组逐项相等', () => {
    const row = baseBookmarkRow()
    const a = buildBookmarkVaultRowMemoDeps(row, baseCtx)
    const b = buildBookmarkVaultRowMemoDeps(row, baseCtx)
    expect(a).toHaveLength(17)
    expect(a).toEqual(b)
  })

  it('treeTabIndex 变化 → 依赖数组变化', () => {
    const row = baseBookmarkRow()
    const a = buildBookmarkVaultRowMemoDeps(row, { ...baseCtx, treeTabIndex: -1 })
    const b = buildBookmarkVaultRowMemoDeps(row, { ...baseCtx, treeTabIndex: 0 })
    expect(a).not.toEqual(b)
  })
})
