import { describe, expect, it } from 'vitest'

import type { BookmarkVaultIndex } from '@/core/memory/bookmark-vault-index'
import type { ExcerptVaultListRow } from '@/pages/vault/vault-excerpt-list-rows'
import {
  deriveVaultResultView,
  isBookmarkTreeHostVisible,
  isBookmarkTreeRowsRevealable,
  resolveTreeBrowseSessionEntered,
  shouldKeepBookmarkTreeMounted,
  type DeriveVaultResultViewInput
} from '@/pages/vault/vault-result-view'

function baseInput(
  overrides: Partial<DeriveVaultResultViewInput> = {}
): DeriveVaultResultViewInput {
  return {
    loadState: 'ready',
    errorMessage: '',
    showingBookmarkTreeBrowse: false,
    listRows: [],
    listTotal: 0,
    hasActiveVaultQuery: false,
    emptyTitle: 'Empty title',
    emptyBody: 'Empty body',
    emptyShowBookmarkSyncCta: false,
    emptyReserveBookmarkActionSlot: false,
    listRefreshing: false,
    bookmarkIndex: null,
    showBookmarkImportWaiting: false,
    showBookmarkImportFailedEmpty: false,
    showBookmarkImportProgress: false,
    showBookmarkImportFailedBanner: false,
    bookmarkImportDetailLine: 'importing…',
    bookmarkImportPercent: undefined,
    bookmarkImportFailedReason: 'failed',
    bookmarkSyncReady: false,
    bookmarkImportStatusSettled: true,
    ...overrides
  }
}

function stubRow(id: string): ExcerptVaultListRow {
  return {
    id,
    kind: 'text_excerpt',
    title: 't',
    subtitle: 's',
    excerpt: null,
    note: null,
    href: 'https://example.com',
    savedAt: '2026-01-01T00:00:00.000Z',
    savedAtLabel: 'saved',
    savedAtTitle: 'saved',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
}

function stubIndex(bookmarkCount: number): BookmarkVaultIndex {
  return {
    version: 2,
    rootIds: [],
    nodes: [],
    bookmarkCount
  }
}

describe('deriveVaultResultView', () => {
  it('loading → 状态面 loading（默认平铺形态）', () => {
    expect(deriveVaultResultView(baseInput({ loadState: 'loading' }))).toEqual({
      kind: 'loading',
      listShape: 'flat'
    })
  })

  it('loading + 书签树浏览 → listShape tree', () => {
    expect(
      deriveVaultResultView(baseInput({ loadState: 'loading', showingBookmarkTreeBrowse: true }))
    ).toEqual({
      kind: 'loading',
      listShape: 'tree'
    })
  })

  it('error → 状态面 error', () => {
    expect(deriveVaultResultView(baseInput({ loadState: 'error', errorMessage: 'boom' }))).toEqual({
      kind: 'error',
      message: 'boom'
    })
  })

  it('ready + 非树 → 平铺（含分页提示与搜索无结果）', () => {
    const rows = [stubRow('a'), stubRow('b')]
    const flat = deriveVaultResultView(
      baseInput({
        listRows: rows,
        listTotal: 5,
        hasActiveVaultQuery: false,
        listRefreshing: true
      })
    )
    expect(flat.kind).toBe('flat')
    if (flat.kind !== 'flat') {
      return
    }
    expect(flat.rows).toBe(rows)
    expect(flat.total).toBe(5)
    expect(flat.hasMore).toBe(true)
    expect(flat.showEndNote).toBe(false)
    expect(flat.showSearchNoResults).toBe(false)
    expect(flat.listRefreshing).toBe(true)

    const allLoaded = deriveVaultResultView(
      baseInput({
        listRows: rows,
        listTotal: 2,
        hasActiveVaultQuery: false
      })
    )
    expect(allLoaded.kind).toBe('flat')
    if (allLoaded.kind === 'flat') {
      expect(allLoaded.hasMore).toBe(false)
      expect(allLoaded.showEndNote).toBe(true)
    }

    const noHits = deriveVaultResultView(
      baseInput({
        listRows: [],
        listTotal: 0,
        hasActiveVaultQuery: true
      })
    )
    expect(noHits.kind).toBe('flat')
    if (noHits.kind !== 'flat') {
      return
    }
    expect(noHits.showSearchNoResults).toBe(true)
  })

  it('ready + 书签树浏览 → 树形态（waiting / empty / content）', () => {
    const waiting = deriveVaultResultView(
      baseInput({
        showingBookmarkTreeBrowse: true,
        showBookmarkImportWaiting: true,
        bookmarkImportDetailLine: '0/10',
        bookmarkImportPercent: 0.1
      })
    )
    expect(waiting.kind).toBe('tree')
    if (waiting.kind !== 'tree') {
      return
    }
    expect(waiting.importSurface).toEqual({
      type: 'waiting',
      detailLine: '0/10',
      percent: 0.1
    })

    const empty = deriveVaultResultView(
      baseInput({
        showingBookmarkTreeBrowse: true,
        bookmarkIndex: stubIndex(0)
      })
    )
    expect(empty.kind).toBe('tree')
    if (empty.kind !== 'tree') {
      return
    }
    expect(empty.importSurface).toEqual({ type: 'empty' })

    const index = stubIndex(3)
    const content = deriveVaultResultView(
      baseInput({
        showingBookmarkTreeBrowse: true,
        bookmarkIndex: index,
        listTotal: 3,
        bookmarkSyncReady: true
      })
    )
    expect(content.kind).toBe('tree')
    if (content.kind !== 'tree') {
      return
    }
    expect(content.index).toBe(index)
    expect(content.total).toBe(3)
    expect(content.syncReady).toBe(true)
    expect(content.importSurface).toEqual({ type: 'content', banner: { kind: 'none' } })
    expect(isBookmarkTreeRowsRevealable(content)).toBe(true)

    const unknown = deriveVaultResultView(
      baseInput({
        showingBookmarkTreeBrowse: true,
        bookmarkIndex: index,
        listTotal: 3,
        bookmarkImportStatusSettled: false
      })
    )
    expect(unknown.kind).toBe('tree')
    if (unknown.kind !== 'tree') {
      return
    }
    expect(unknown.importSurface).toEqual({ type: 'content', banner: { kind: 'unknown' } })
    expect(isBookmarkTreeRowsRevealable(unknown)).toBe(false)
  })
})

describe('书签树保活判定', () => {
  it('须会话进过树 + 有书签索引才挂载；仅 tree content 时可见；标志只升不降', () => {
    expect(shouldKeepBookmarkTreeMounted(stubIndex(2), false)).toBe(false)
    expect(shouldKeepBookmarkTreeMounted(null, true)).toBe(false)
    expect(shouldKeepBookmarkTreeMounted(stubIndex(0), true)).toBe(false)
    expect(shouldKeepBookmarkTreeMounted(stubIndex(2), true)).toBe(true)

    expect(resolveTreeBrowseSessionEntered(false, false)).toBe(false)
    expect(resolveTreeBrowseSessionEntered(false, true)).toBe(true)
    expect(resolveTreeBrowseSessionEntered(true, false)).toBe(true)

    const flat = deriveVaultResultView(baseInput({ listRows: [stubRow('a')], listTotal: 1 }))
    expect(isBookmarkTreeHostVisible(flat)).toBe(false)

    const tree = deriveVaultResultView(
      baseInput({
        showingBookmarkTreeBrowse: true,
        bookmarkIndex: stubIndex(2)
      })
    )
    expect(isBookmarkTreeHostVisible(tree)).toBe(true)
  })

  it('首屏已在树浏览：session 须立即置位，否则宿主可见却不挂树（空白共 N 项）', () => {
    // 模拟 URL ?type=bookmark 落地：showing 初始即为 true（对应 watch immediate）
    const sessionEntered = resolveTreeBrowseSessionEntered(false, true)
    const index = stubIndex(2)
    expect(sessionEntered).toBe(true)
    expect(shouldKeepBookmarkTreeMounted(index, sessionEntered)).toBe(true)
    expect(shouldKeepBookmarkTreeMounted(index, false)).toBe(false)

    const tree = deriveVaultResultView(
      baseInput({
        showingBookmarkTreeBrowse: true,
        bookmarkIndex: index,
        listTotal: 16
      })
    )
    expect(isBookmarkTreeHostVisible(tree)).toBe(true)
  })
})
