/**
 * 金库书签读路径 × chromeBookmarkSyncEnabled 门控（ADR-031）。
 * 三读入口：GET_BOOKMARK_VAULT_TREE / loadChromeBookmarkLeaves（全部并集叶子）/ 搜索同叶子加载。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const isChromeBookmarkSyncEnabledMock = vi.hoisted(() => vi.fn())
const getBookmarkSyncAlignmentCachedMock = vi.hoisted(() => vi.fn())
const getChromeBookmarkImportStatusMock = vi.hoisted(() => vi.fn())
const readChromeBookmarkDeleteTombstoneIdsMock = vi.hoisted(() => vi.fn())
const readChromeBookmarkTreeMock = vi.hoisted(() => vi.fn())
const getTreeMock = vi.hoisted(() => vi.fn())
const tMock = vi.hoisted(() => vi.fn((key: string) => key))

vi.mock('@/application/capture/chrome-bookmark-sync-service', () => ({
  isChromeBookmarkSyncEnabled: isChromeBookmarkSyncEnabledMock
}))
vi.mock('@/application/memory/bookmark-sync-alignment-cache', () => ({
  getBookmarkSyncAlignmentCached: getBookmarkSyncAlignmentCachedMock
}))
vi.mock('@/application/capture/import-chrome-bookmarks-service', () => ({
  getChromeBookmarkImportStatus: getChromeBookmarkImportStatusMock,
  ensureChromeBookmarksImported: vi.fn(),
  scheduleEnsureChromeBookmarksImportedIfNeeded: vi.fn()
}))
vi.mock('@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage', () => ({
  readChromeBookmarkDeleteTombstoneIds: readChromeBookmarkDeleteTombstoneIdsMock
}))
vi.mock('@/infrastructure/browser/chrome-bookmark-reader', () => ({
  readChromeBookmarkTree: readChromeBookmarkTreeMock
}))
vi.mock('@/infrastructure/i18n/t', () => ({
  t: tMock
}))
vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))
vi.mock('@/application/memory/bookmark-vault-tree-cache', () => ({
  getLastBuiltBookmarkVaultTree: vi.fn(() => null),
  rememberBookmarkVaultTreeBuild: vi.fn(),
  invalidateBookmarkVaultTreeCache: vi.fn()
}))

import { handleGetBookmarkVaultTree } from '@/background/handlers/import-handler'
import { loadChromeBookmarkLeavesForVault } from '@/application/vault/load-chrome-bookmark-leaves-for-vault'
import { collectChromeBookmarkLeavesFromIndex } from '@/core/memory/vault-asset-union'
import type { BookmarkVaultIndex } from '@/core/memory/bookmark-vault-index'

const emptyAlignment = {
  byChromeBookmarkId: new Map<string, string>(),
  byUrl: new Map<string, string>(),
  noteByMemoryId: new Map<string, string>(),
  savedAtByMemoryId: new Map<string, string>()
}

const chromeTreeFixture = [
  {
    id: '0',
    title: '',
    children: [
      {
        id: '1',
        title: 'Bar',
        children: [
          { id: '10', title: 'Aligned', url: 'https://aligned.example' },
          { id: '11', title: 'Orphan', url: 'https://orphan.example' }
        ]
      }
    ]
  }
]

describe('vault bookmark read gate by sync switch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getChromeBookmarkImportStatusMock.mockResolvedValue({ status: 'completed' })
    readChromeBookmarkDeleteTombstoneIdsMock.mockResolvedValue(new Set())
    readChromeBookmarkTreeMock.mockResolvedValue(chromeTreeFixture)
    getTreeMock.mockResolvedValue(chromeTreeFixture)
    ;(globalThis as { chrome?: unknown }).chrome = {
      bookmarks: { getTree: getTreeMock }
    }
  })

  it('同步关且无已入库：三读入口计数为 0 且不调 getTree', async () => {
    isChromeBookmarkSyncEnabledMock.mockResolvedValue(false)
    getBookmarkSyncAlignmentCachedMock.mockResolvedValue(emptyAlignment)

    const tree = await handleGetBookmarkVaultTree({})
    expect(tree.ok).toBe(true)
    if (!tree.ok || !('index' in tree) || !tree.index) {
      throw new Error('expected tree index')
    }
    expect(tree.bookmarkCount).toBe(0)
    expect(tree.index.bookmarkCount).toBe(0)

    const leaves = await loadChromeBookmarkLeavesForVault()
    expect(leaves).toEqual([])

    // 全部 Tab 并集叶子：同源空树 → 0（第三读面）
    const unionLeaves = collectChromeBookmarkLeavesFromIndex(tree.index)
    expect(unionLeaves).toHaveLength(0)

    expect(getTreeMock).not.toHaveBeenCalled()
    expect(readChromeBookmarkTreeMock).not.toHaveBeenCalled()
  })

  it('同步关且有已入库：只保留已对齐叶子', async () => {
    const memoryId = '11111111-1111-4111-8111-111111111111'
    isChromeBookmarkSyncEnabledMock.mockResolvedValue(false)
    getBookmarkSyncAlignmentCachedMock.mockResolvedValue({
      ...emptyAlignment,
      byChromeBookmarkId: new Map([['10', memoryId]]),
      savedAtByMemoryId: new Map([[memoryId, '2026-07-20T08:00:00.000Z']])
    })

    const tree = await handleGetBookmarkVaultTree({})
    expect(tree.ok).toBe(true)
    if (!tree.ok || !('index' in tree) || !tree.index) {
      throw new Error('expected tree index')
    }
    expect(tree.bookmarkCount).toBe(1)
    expect(
      (tree.index as BookmarkVaultIndex).nodes
        .filter(node => node.kind === 'bookmark')
        .map(node => node.chromeId)
    ).toEqual(['10'])

    const leaves = await loadChromeBookmarkLeavesForVault()
    expect(leaves).toHaveLength(1)
    expect(leaves[0]?.chromeId).toBe('10')
    expect(leaves[0]?.memoryItemId).toBe(memoryId)

    expect(getTreeMock).toHaveBeenCalled()
    expect(readChromeBookmarkTreeMock).toHaveBeenCalled()
  })

  it('同步开：行为不变（含未入库叶子）', async () => {
    isChromeBookmarkSyncEnabledMock.mockResolvedValue(true)
    getBookmarkSyncAlignmentCachedMock.mockResolvedValue({
      ...emptyAlignment,
      byChromeBookmarkId: new Map([['10', '11111111-1111-4111-8111-111111111111']])
    })

    const tree = await handleGetBookmarkVaultTree({})
    expect(tree.ok).toBe(true)
    if (!tree.ok || !('index' in tree) || !tree.index) {
      throw new Error('expected tree index')
    }
    expect(tree.bookmarkCount).toBe(2)

    const leaves = await loadChromeBookmarkLeavesForVault()
    expect(leaves).toHaveLength(2)
    expect(leaves.map(leaf => leaf.chromeId).sort()).toEqual(['10', '11'])
  })
})
