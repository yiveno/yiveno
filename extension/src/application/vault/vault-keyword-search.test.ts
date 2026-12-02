import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import { parseOmniboxLocalKeywordClue } from '@/core/recall/omnibox-local-keyword-rank'

const listForKeywordRecallMock = vi.hoisted(() => vi.fn())
const loadChromeBookmarkLeavesMock = vi.hoisted(() => vi.fn())

vi.mock('@/application/memory/memory-item-service', () => ({
  memoryItemService: {
    listForKeywordRecall: listForKeywordRecallMock
  }
}))

vi.mock('@/application/vault/load-chrome-bookmark-leaves-for-vault', () => ({
  loadChromeBookmarkLeavesForVault: (...args: unknown[]) => loadChromeBookmarkLeavesMock(...args)
}))

import { searchVaultByOmniboxKeyword } from '@/application/vault/vault-keyword-search'
import { isVaultSyntheticBookmarkItem } from '@/core/memory/vault-asset-union'

const baseContext = {
  ownerId: '11111111-1111-4111-8111-111111111111',
  sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
  now: () => '2026-07-22T06:00:00.000Z'
}

describe('searchVaultByOmniboxKeyword', () => {
  const excerpt = createTextExcerptMemoryItem({
    ...baseContext,
    payload: {
      selectedText: 'retention analysis notes',
      sourceUrl: 'https://example.com/retention',
      pageTitle: 'Notes'
    }
  })
  const bookmark = createBookmarkMemoryItem({
    ...baseContext,
    payload: {
      title: 'Retention playbook',
      url: 'https://docs.example.com/retention'
    }
  })

  beforeEach(() => {
    listForKeywordRecallMock.mockReset()
    loadChromeBookmarkLeavesMock.mockReset()
    listForKeywordRecallMock.mockResolvedValue({
      items: [excerpt, bookmark],
      source: 'scan' as const
    })
    loadChromeBookmarkLeavesMock.mockResolvedValue([])
  })

  it('同一 query 同时命中摘录与书签且总数正确', async () => {
    const result = await searchVaultByOmniboxKeyword({
      query: 'retention',
      limit: 200,
      offset: 0
    })
    expect(result.total).toBe(2)
    expect(result.items.map(item => item.id).sort()).toEqual([excerpt.id, bookmark.id].sort())
  })

  it('类型筛选为命中集子集且总数随之正确', async () => {
    const all = await searchVaultByOmniboxKeyword({
      query: 'retention',
      limit: 200,
      offset: 0
    })
    const excerptsOnly = await searchVaultByOmniboxKeyword({
      query: 'retention',
      type: 'text_excerpt',
      limit: 200,
      offset: 0
    })
    const bookmarksOnly = await searchVaultByOmniboxKeyword({
      query: 'retention',
      type: 'bookmark',
      limit: 200,
      offset: 0
    })
    expect(excerptsOnly.total).toBe(1)
    expect(excerptsOnly.items[0]?.id).toBe(excerpt.id)
    expect(bookmarksOnly.total).toBe(1)
    expect(bookmarksOnly.items[0]?.id).toBe(bookmark.id)
    expect(excerptsOnly.total + bookmarksOnly.total).toBe(all.total)
  })

  it('搜索结果按分数降序', async () => {
    const titled = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'react docs',
        url: 'https://react.dev'
      }
    })
    const bodyOnly = createTextExcerptMemoryItem({
      ...baseContext,
      payload: {
        selectedText: `filler ${'x'.repeat(200)} react ${'y'.repeat(200)}`,
        sourceUrl: 'https://example.com/long',
        pageTitle: 'Other'
      }
    })
    listForKeywordRecallMock.mockResolvedValue({
      items: [bodyOnly, titled],
      source: 'scan' as const
    })
    const result = await searchVaultByOmniboxKeyword({
      query: 'react',
      limit: 10,
      offset: 0
    })
    expect(result.items[0]?.id).toBe(titled.id)
  })

  it('分页切片：已加载并集等于全集前缀且不重不漏', async () => {
    const many = Array.from({ length: 5 }, (_, i) =>
      createBookmarkMemoryItem({
        ...baseContext,
        payload: {
          title: `retention item ${i}`,
          url: `https://example.com/r/${i}`
        }
      })
    )
    listForKeywordRecallMock.mockResolvedValue({
      items: many,
      source: 'scan' as const
    })
    const page1 = await searchVaultByOmniboxKeyword({
      query: 'retention',
      limit: 2,
      offset: 0
    })
    const page2 = await searchVaultByOmniboxKeyword({
      query: 'retention',
      limit: 2,
      offset: 2
    })
    const page3 = await searchVaultByOmniboxKeyword({
      query: 'retention',
      limit: 2,
      offset: 4
    })
    expect(page1.total).toBe(5)
    expect(page2.total).toBe(5)
    const merged = [...page1.items, ...page2.items, ...page3.items]
    expect(merged).toHaveLength(5)
    expect(new Set(merged.map(item => item.id)).size).toBe(5)
  })

  it('搜索路径不触发 LLM：仅规则 parse + listForKeywordRecall', async () => {
    const parsed = parseOmniboxLocalKeywordClue('retention')
    await searchVaultByOmniboxKeyword({
      query: 'retention',
      limit: 10,
      offset: 0
    })
    expect(listForKeywordRecallMock).toHaveBeenCalledTimes(1)
    const call = listForKeywordRecallMock.mock.calls[0]?.[0] as {
      rawClue: string
      parsed: unknown
    }
    expect(call.rawClue).toBe('retention')
    // 与规则 parse 同形（无 complete / 无 LLM 字段）
    expect(call.parsed).toEqual(parsed)
  })

  it('仅书签树条目可被标题词搜到；书签筛选为并集命中的书签子集', async () => {
    listForKeywordRecallMock.mockResolvedValue({
      items: [excerpt],
      source: 'scan' as const
    })
    loadChromeBookmarkLeavesMock.mockResolvedValue([
      {
        chromeId: '42',
        title: 'Attention Economy Is a Lie',
        url: 'https://example.com/attention',
        domain: 'example.com',
        savedAt: '2026-05-01T00:00:00.000Z'
      }
    ])
    const all = await searchVaultByOmniboxKeyword({
      query: 'Attention',
      limit: 20,
      offset: 0
    })
    expect(all.total).toBeGreaterThanOrEqual(1)
    expect(all.items.some(item => isVaultSyntheticBookmarkItem(item))).toBe(true)

    const bookmarksOnly = await searchVaultByOmniboxKeyword({
      query: 'Attention',
      type: 'bookmark',
      limit: 20,
      offset: 0
    })
    expect(bookmarksOnly.items.every(item => item.type === 'bookmark')).toBe(true)
    expect(bookmarksOnly.total).toBeLessThanOrEqual(all.total)
    expect(bookmarksOnly.items.every(item => all.items.some(hit => hit.id === item.id))).toBe(true)
  })
})
