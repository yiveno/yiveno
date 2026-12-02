import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import {
  mergeVaultBrowseStreamsByUpdatedAt,
  resolveVaultBrowseAllTotal
} from '@/core/memory/vault-browse-merge'
import { concatVaultPages, paginateVaultItems } from '@/core/memory/vault-list-pagination'

const baseContext = {
  ownerId: '11111111-1111-4111-8111-111111111111',
  sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
  now: () => '2026-07-22T06:00:00.000Z'
}

describe('vault-browse-merge', () => {
  it('混排按 updatedAt 排序；分页并集等于全集；总数=摘录+书签', () => {
    const olderExcerpt = createTextExcerptMemoryItem({
      ...baseContext,
      now: () => '2026-01-01T00:00:00.000Z',
      payload: {
        selectedText: 'old excerpt',
        sourceUrl: 'https://example.com/old',
        pageTitle: 'Old'
      }
    })
    const newerBookmark = createBookmarkMemoryItem({
      ...baseContext,
      now: () => '2026-06-01T00:00:00.000Z',
      payload: {
        title: 'New bookmark',
        url: 'https://example.com/new'
      }
    })
    const midExcerpt = createTextExcerptMemoryItem({
      ...baseContext,
      now: () => '2026-03-01T00:00:00.000Z',
      payload: {
        selectedText: 'mid excerpt',
        sourceUrl: 'https://example.com/mid',
        pageTitle: 'Mid'
      }
    })

    const mergedNewest = mergeVaultBrowseStreamsByUpdatedAt(
      [olderExcerpt, midExcerpt],
      [newerBookmark],
      'newest'
    )
    expect(mergedNewest.map(item => item.id)).toEqual([
      newerBookmark.id,
      midExcerpt.id,
      olderExcerpt.id
    ])

    const total = resolveVaultBrowseAllTotal(2, 1)
    expect(total).toBe(3)
    expect(mergedNewest).toHaveLength(total)

    const pages = paginateVaultItems(mergedNewest, 2)
    expect(concatVaultPages(pages)).toEqual(mergedNewest)
    expect(new Set(concatVaultPages(pages)).size).toBe(mergedNewest.length)
  })

  it('同 id 不重复', () => {
    const bookmark = createBookmarkMemoryItem({
      ...baseContext,
      payload: { title: 'Same', url: 'https://example.com/same' }
    })
    const merged = mergeVaultBrowseStreamsByUpdatedAt([bookmark], [bookmark], 'newest')
    expect(merged).toHaveLength(1)
  })
})
