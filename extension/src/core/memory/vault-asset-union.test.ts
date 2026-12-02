import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import {
  chromeBookmarkLeafToSyntheticMemoryItem,
  collectChromeBookmarkLeavesFromIndex,
  countVaultUnionAfterUrlDedup,
  isVaultSyntheticBookmarkItem,
  paginateVaultUnionAssets,
  sortVaultAssetsBySavedAt,
  unionMemoryItemsWithChromeBookmarkLeaves,
  type VaultChromeBookmarkLeaf
} from '@/core/memory/vault-asset-union'
import {
  BOOKMARK_VAULT_INDEX_VERSION,
  type BookmarkVaultIndex
} from '@/core/memory/bookmark-vault-index'
import { concatVaultPages, paginateVaultItems } from '@/core/memory/vault-list-pagination'

const baseContext = {
  ownerId: '11111111-1111-4111-8111-111111111111',
  sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
  now: () => '2026-07-22T06:00:00.000Z'
}

function leaf(
  partial: Partial<VaultChromeBookmarkLeaf> &
    Pick<VaultChromeBookmarkLeaf, 'chromeId' | 'title' | 'url'>
): VaultChromeBookmarkLeaf {
  return {
    domain: 'example.com',
    savedAt: '2026-03-01T00:00:00.000Z',
    ...partial
  }
}

describe('vault-asset-union', () => {
  it('仅存在于书签树的条目进入并集，且可合成可打分 Memory 形态', () => {
    const excerpt = createTextExcerptMemoryItem({
      ...baseContext,
      payload: {
        selectedText: 'hello',
        sourceUrl: 'https://example.com/excerpt',
        pageTitle: 'E'
      }
    })
    const treeOnly = leaf({
      chromeId: '99',
      title: 'Attention Economy Is a Lie',
      url: 'https://example.com/attention',
      savedAt: '2026-05-01T00:00:00.000Z'
    })
    const unioned = unionMemoryItemsWithChromeBookmarkLeaves([excerpt], [treeOnly])
    expect(unioned).toHaveLength(2)
    const synthetic = unioned.find(item => isVaultSyntheticBookmarkItem(item))
    expect(synthetic?.type).toBe('bookmark')
    if (synthetic?.type !== 'bookmark') {
      throw new Error('expected synthetic bookmark')
    }
    expect(synthetic.payload.title).toBe('Attention Economy Is a Lie')
    expect(synthetic.payload.url).toBe('https://example.com/attention')
    const fromLeaf = chromeBookmarkLeafToSyntheticMemoryItem(treeOnly)
    expect(fromLeaf.type).toBe('bookmark')
    if (fromLeaf.type !== 'bookmark') {
      throw new Error('expected bookmark from leaf')
    }
    expect(fromLeaf.payload.title).toBe('Attention Economy Is a Lie')
  })

  it('全部总数 = 摘录数 + 书签数 − 同 URL 重叠', () => {
    const excerpt = createTextExcerptMemoryItem({
      ...baseContext,
      payload: {
        selectedText: 'same page',
        sourceUrl: 'https://example.com/same',
        pageTitle: 'Same'
      }
    })
    const memoryBookmark = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'Synced',
        url: 'https://example.com/synced'
      }
    })
    const leaves: VaultChromeBookmarkLeaf[] = [
      leaf({
        chromeId: '1',
        title: 'Same as excerpt',
        url: 'https://example.com/same'
      }),
      leaf({
        chromeId: '2',
        title: 'Tree only',
        url: 'https://example.com/tree-only'
      }),
      leaf({
        chromeId: '3',
        title: 'Synced leaf',
        url: 'https://example.com/synced',
        memoryItemId: memoryBookmark.id
      })
    ]
    const memoryItems = [excerpt, memoryBookmark]
    const total = countVaultUnionAfterUrlDedup(memoryItems, leaves)
    // 摘录1 + 书签记忆1 + 树独有1；同 URL 与已对齐叶子不重复
    expect(total).toBe(3)
    expect(total).toBe(unionMemoryItemsWithChromeBookmarkLeaves(memoryItems, leaves).length)
  })

  it('同 URL 双存在时只出现一次且为 memory item 形态', () => {
    const excerpt = createTextExcerptMemoryItem({
      ...baseContext,
      payload: {
        selectedText: 'body',
        sourceUrl: 'https://example.com/dup',
        pageTitle: 'Dup'
      }
    })
    const leaves = [
      leaf({
        chromeId: '7',
        title: 'Chrome title',
        url: 'https://example.com/dup'
      })
    ]
    const unioned = unionMemoryItemsWithChromeBookmarkLeaves([excerpt], leaves)
    expect(unioned).toHaveLength(1)
    expect(unioned[0]?.id).toBe(excerpt.id)
    expect(isVaultSyntheticBookmarkItem(unioned[0]!)).toBe(false)
  })

  it('按保存时间排序；分页并集不重不漏', () => {
    const older = createTextExcerptMemoryItem({
      ...baseContext,
      now: () => '2026-01-01T00:00:00.000Z',
      payload: {
        selectedText: 'old',
        sourceUrl: 'https://example.com/old',
        pageTitle: 'Old'
      }
    })
    const newerLeaf = leaf({
      chromeId: '8',
      title: 'New bookmark',
      url: 'https://example.com/new',
      savedAt: '2026-06-01T00:00:00.000Z'
    })
    const mid = createTextExcerptMemoryItem({
      ...baseContext,
      now: () => '2026-03-01T00:00:00.000Z',
      payload: {
        selectedText: 'mid',
        sourceUrl: 'https://example.com/mid',
        pageTitle: 'Mid'
      }
    })
    const unioned = sortVaultAssetsBySavedAt(
      unionMemoryItemsWithChromeBookmarkLeaves([older, mid], [newerLeaf]),
      'newest'
    )
    expect(
      unioned.map(item => (item.type === 'bookmark' ? 'bookmark' : item.payload.sourceUrl))
    ).toEqual(['bookmark', 'https://example.com/mid', 'https://example.com/old'])
    const pages = paginateVaultItems(unioned, 2)
    expect(concatVaultPages(pages)).toEqual(unioned)
    expect(paginateVaultUnionAssets(unioned, 0, 2)).toEqual(unioned.slice(0, 2))
  })

  it('collectChromeBookmarkLeavesFromIndex 只收 bookmark 叶子', () => {
    const index: BookmarkVaultIndex = {
      version: BOOKMARK_VAULT_INDEX_VERSION,
      rootIds: ['f1'],
      bookmarkCount: 1,
      nodes: [
        {
          chromeId: 'f1',
          parentId: null,
          kind: 'folder',
          title: 'Bar',
          childIds: ['b1'],
          hasNote: false
        },
        {
          chromeId: 'b1',
          parentId: 'f1',
          kind: 'bookmark',
          title: 'Leaf',
          url: 'https://example.com/leaf',
          childIds: [],
          hasNote: false,
          savedAt: '2026-02-01T00:00:00.000Z'
        }
      ]
    }
    const leaves = collectChromeBookmarkLeavesFromIndex(index)
    expect(leaves).toHaveLength(1)
    expect(leaves[0]?.chromeId).toBe('b1')
  })
})
