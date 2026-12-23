import { describe, expect, it } from 'vitest'

import { buildSyntheticChromeBookmarkTree } from '@/core/memory/bookmark-vault-fixture'
import {
  BOOKMARK_VAULT_ROW_GAP_PX,
  buildBookmarkVaultNodeMap,
  collectAllFolderIdsFromIndex,
  collectDefaultExpandedFolderIdsFromIndex,
  computeBookmarkVaultStructureHash,
  flattenBookmarkVaultVisibleRows,
  getBookmarkVaultRowHeight,
  getBookmarkVaultRowStride,
  isBookmarkVaultTreeFullyCollapsed,
  isBookmarkVaultTreeFullyExpanded,
  mapChromeBookmarkTreeToVaultIndex,
  resolveBookmarkFolderExpanded
} from '@/core/memory/bookmark-vault-index'
import {
  buildBookmarkVaultRowMetrics,
  resolveBookmarkVaultVisibleSlice
} from '@/core/memory/bookmark-vault-virtual-list'

describe('bookmark-vault-index', () => {
  it('扁平索引与嵌套 forest 语义一致', () => {
    const memoryId = '11111111-1111-4111-8111-111111111111'
    const index = mapChromeBookmarkTreeToVaultIndex(
      [
        {
          id: '0',
          title: '',
          children: [
            {
              id: '1',
              title: 'Bookmarks bar',
              children: [
                {
                  id: '100',
                  title: 'Example',
                  url: 'https://example.com/retention'
                }
              ]
            }
          ]
        }
      ],
      new Map([['100', memoryId]]),
      {
        unnamedFolderTitle: 'Unnamed folder',
        noteByMemoryId: new Map([[memoryId, 'plan for review']]),
        savedAtByMemoryId: new Map([[memoryId, '2026-07-20T08:00:00.000Z']])
      }
    )

    expect(index.rootIds).toEqual(['1'])
    expect(index.bookmarkCount).toBe(1)
    const bookmark = index.nodes.find(node => node.kind === 'bookmark')
    expect(bookmark).toMatchObject({
      chromeId: '100',
      memoryItemId: memoryId,
      hasNote: true,
      note: 'plan for review',
      savedAt: '2026-07-20T08:00:00.000Z'
    })
  })

  it('墓碑 chromeId 跳过叶子（隐藏行）', () => {
    const index = mapChromeBookmarkTreeToVaultIndex(
      [
        {
          id: '0',
          title: '',
          children: [
            {
              id: '1',
              title: 'Bar',
              children: [
                { id: '10', title: 'Keep', url: 'https://keep.example' },
                { id: '11', title: 'Tomb', url: 'https://tomb.example' }
              ]
            }
          ]
        }
      ],
      new Map([
        ['10', '11111111-1111-4111-8111-111111111111'],
        ['11', '22222222-2222-4222-8222-222222222222']
      ]),
      {
        unnamedFolderTitle: 'Unnamed',
        tombstonedChromeBookmarkIds: new Set(['11'])
      }
    )
    expect(index.bookmarkCount).toBe(1)
    expect(index.nodes.filter(node => node.kind === 'bookmark').map(node => node.chromeId)).toEqual(
      ['10']
    )
  })

  it('onlyAligned：只保留已对齐叶子并裁空目录', () => {
    const alignedId = '11111111-1111-4111-8111-111111111111'
    const index = mapChromeBookmarkTreeToVaultIndex(
      [
        {
          id: '0',
          title: '',
          children: [
            {
              id: '1',
              title: 'Bar',
              children: [
                { id: '10', title: 'Aligned', url: 'https://aligned.example' },
                { id: '11', title: 'Orphan', url: 'https://orphan.example' },
                {
                  id: '2',
                  title: 'Empty after filter',
                  children: [{ id: '12', title: 'Also orphan', url: 'https://orphan2.example' }]
                }
              ]
            }
          ]
        }
      ],
      new Map([['10', alignedId]]),
      {
        unnamedFolderTitle: 'Unnamed',
        onlyAligned: true
      }
    )
    expect(index.bookmarkCount).toBe(1)
    expect(index.nodes.filter(node => node.kind === 'bookmark').map(node => node.chromeId)).toEqual(
      ['10']
    )
    expect(index.nodes.some(node => node.chromeId === '2')).toBe(false)
    expect(index.nodes.some(node => node.chromeId === '11')).toBe(false)
  })

  it('未同步 Memory 时回退 Chrome dateAdded 作为 savedAt', () => {
    const index = mapChromeBookmarkTreeToVaultIndex(
      [
        {
          id: '10',
          title: 'Example',
          url: 'https://example.com/a',
          dateAdded: Date.parse('2026-01-15T10:00:00.000Z')
        }
      ],
      new Map(),
      { unnamedFolderTitle: 'Unnamed' }
    )
    const bookmark = index.nodes.find(node => node.kind === 'bookmark')
    expect(bookmark?.savedAt).toBe('2026-01-15T10:00:00.000Z')
  })

  it('flatten：默认仅展开顶层文件夹', () => {
    const index = mapChromeBookmarkTreeToVaultIndex(
      [
        {
          id: '0',
          title: '',
          children: [
            {
              id: '1',
              title: 'Bar',
              children: [
                {
                  id: '2',
                  title: 'Nested',
                  children: [{ id: '10', title: 'A', url: 'https://a.test' }]
                }
              ]
            }
          ]
        }
      ],
      new Map(),
      { unnamedFolderTitle: 'Unnamed' }
    )
    const nodeById = buildBookmarkVaultNodeMap(index)
    const rows = flattenBookmarkVaultVisibleRows(index, nodeById, null)
    expect(rows.map(row => row.title)).toEqual(['Bar', 'Nested'])
  })

  it('resolveBookmarkFolderExpanded', () => {
    expect(resolveBookmarkFolderExpanded(null, 'a', 0)).toBe(true)
    expect(resolveBookmarkFolderExpanded(null, 'a', 1)).toBe(false)
    expect(resolveBookmarkFolderExpanded(new Set(['b']), 'b', 2)).toBe(true)
  })

  it('structureHash 随附注变化', () => {
    const index = mapChromeBookmarkTreeToVaultIndex(
      [{ id: '10', title: 'A', url: 'https://example.com/a' }],
      new Map(),
      { unnamedFolderTitle: 'Unnamed' }
    )
    const before = computeBookmarkVaultStructureHash(index)
    const node = index.nodes[0]
    if (!node || node.kind !== 'bookmark') {
      throw new Error('expected bookmark')
    }
    node.hasNote = true
    node.note = 'changed'
    const after = computeBookmarkVaultStructureHash(index)
    expect(after).not.toBe(before)
  })

  it('2 万书签：map + flatten + virtual slice 在预算内', () => {
    const chromeTree = buildSyntheticChromeBookmarkTree(20_000)
    const startedMap = performance.now()
    const index = mapChromeBookmarkTreeToVaultIndex(chromeTree, new Map(), {
      unnamedFolderTitle: 'Unnamed'
    })
    const mapMs = performance.now() - startedMap
    expect(index.bookmarkCount).toBe(20_000)

    const nodeById = buildBookmarkVaultNodeMap(index)
    const allFolderIds = new Set(
      index.nodes.filter(node => node.kind === 'folder').map(node => node.chromeId)
    )
    const startedFlatten = performance.now()
    const rows = flattenBookmarkVaultVisibleRows(index, nodeById, allFolderIds)
    const flattenMs = performance.now() - startedFlatten
    expect(rows.length).toBeGreaterThan(20_000)

    const metrics = buildBookmarkVaultRowMetrics(rows)
    const slice = resolveBookmarkVaultVisibleSlice(metrics, rows.length, 0, 480, 8)
    expect(slice.end - slice.start).toBeLessThan(40)

    expect(mapMs).toBeLessThan(500)
    expect(flattenMs).toBeLessThan(200)
  })

  it('书签 stride 含与摘录列表一致的行间距；有无附注行高相同', () => {
    expect(BOOKMARK_VAULT_ROW_GAP_PX).toBe(8)
    const bookmarkRow = {
      kind: 'bookmark' as const,
      chromeId: 'b1',
      depth: 1,
      title: 'Example',
      url: 'https://example.com',
      hasNote: false
    }
    const withNote = { ...bookmarkRow, hasNote: true, note: 'why' }
    expect(getBookmarkVaultRowHeight(bookmarkRow)).toBe(getBookmarkVaultRowHeight(withNote))
    expect(getBookmarkVaultRowStride(bookmarkRow)).toBe(
      getBookmarkVaultRowHeight(bookmarkRow) + BOOKMARK_VAULT_ROW_GAP_PX
    )
  })

  it('一键展开/收起：全量 folder id 与全开/全收判定', () => {
    const index = mapChromeBookmarkTreeToVaultIndex(
      [
        {
          id: '0',
          title: '',
          children: [
            {
              id: '1',
              title: 'Bar',
              children: [
                {
                  id: '2',
                  title: 'Nested',
                  children: [
                    {
                      id: '3',
                      title: 'Leaf',
                      url: 'https://example.com'
                    }
                  ]
                }
              ]
            }
          ]
        }
      ],
      new Map(),
      { unnamedFolderTitle: 'Unnamed' }
    )
    const nodeById = buildBookmarkVaultNodeMap(index)
    const allFolders = collectAllFolderIdsFromIndex(index)
    const defaults = collectDefaultExpandedFolderIdsFromIndex(index, nodeById)

    expect(allFolders.has('1')).toBe(true)
    expect(allFolders.has('2')).toBe(true)
    expect(allFolders.has('3')).toBe(false)

    expect(isBookmarkVaultTreeFullyExpanded(null, allFolders, defaults)).toBe(false)
    expect(isBookmarkVaultTreeFullyCollapsed(null, allFolders)).toBe(false)
    expect(isBookmarkVaultTreeFullyExpanded(allFolders, allFolders, defaults)).toBe(true)
    expect(isBookmarkVaultTreeFullyCollapsed(new Set(), allFolders)).toBe(true)
    expect(isBookmarkVaultTreeFullyExpanded(defaults, allFolders, defaults)).toBe(false)
  })
})
