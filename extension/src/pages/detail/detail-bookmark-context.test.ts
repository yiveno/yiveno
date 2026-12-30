import { describe, expect, it } from 'vitest'

import {
  BOOKMARK_VAULT_INDEX_VERSION,
  type BookmarkVaultIndex
} from '@/core/memory/bookmark-vault-index'
import type { BookmarkMemoryItem, TextExcerptMemoryItem } from '@/core/memory/memory-item'
import {
  formatBookmarkDisplayUrl,
  resolveBookmarkFolderPath,
  resolveBookmarkSummaryDisplay,
  selectSameSiteBookmarks
} from '@/pages/detail/detail-bookmark-context'

function makeBookmark(overrides: {
  id: string
  title?: string
  url?: string
  domain?: string
  chromeBookmarkId?: string
  chromeCreatedAt?: string
  createdAt?: string
  summary?: string
  deletedAt?: string | null
}): BookmarkMemoryItem {
  return {
    id: overrides.id,
    ownerId: '00000000-0000-4000-8000-000000000001',
    sourceLocalProfileId: '00000000-0000-4000-8000-000000000002',
    type: 'bookmark',
    payload: {
      title: overrides.title ?? 'Zero Layout Shift Guide',
      url: overrides.url ?? 'https://web.dev/articles/cls',
      domain: overrides.domain ?? 'web.dev',
      ...(overrides.chromeBookmarkId ? { chromeBookmarkId: overrides.chromeBookmarkId } : {}),
      ...(overrides.chromeCreatedAt ? { chromeCreatedAt: overrides.chromeCreatedAt } : {})
    },
    clues: {
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0,
      ...(overrides.summary !== undefined ? { summary: overrides.summary } : {})
    },
    createdAt: overrides.createdAt ?? '2026-11-18T14:22:00.000Z',
    updatedAt: overrides.createdAt ?? '2026-11-18T14:22:00.000Z',
    ...(overrides.deletedAt !== undefined ? { deletedAt: overrides.deletedAt } : {})
  }
}

function makeExcerpt(overrides: {
  id: string
  selectedText: string
  summary?: string
}): TextExcerptMemoryItem {
  return {
    id: overrides.id,
    ownerId: '00000000-0000-4000-8000-000000000001',
    sourceLocalProfileId: '00000000-0000-4000-8000-000000000002',
    type: 'text_excerpt',
    payload: {
      selectedText: overrides.selectedText,
      pageTitle: 'Zero Layout Shift Guide',
      sourceUrl: 'https://web.dev/articles/cls',
      domain: 'web.dev',
      origin: 'auto_extract'
    },
    clues: {
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0,
      ...(overrides.summary !== undefined ? { summary: overrides.summary } : {})
    },
    createdAt: '2026-11-18T14:22:00.000Z',
    updatedAt: '2026-11-18T14:22:00.000Z'
  }
}

describe('detail-bookmark-context', () => {
  it('resolveBookmarkFolderPath：沿 parentId 从顶层到父目录返回完整文件夹路径', () => {
    const index: BookmarkVaultIndex = {
      version: BOOKMARK_VAULT_INDEX_VERSION,
      rootIds: ['1'],
      bookmarkCount: 1,
      nodes: [
        {
          chromeId: '1',
          parentId: null,
          kind: 'folder',
          title: '书签栏',
          hasNote: false,
          childIds: ['2']
        },
        {
          chromeId: '2',
          parentId: '1',
          kind: 'folder',
          title: '前端工程',
          hasNote: false,
          childIds: ['3']
        },
        {
          chromeId: '3',
          parentId: '2',
          kind: 'folder',
          title: '视觉与性能',
          hasNote: false,
          childIds: ['4']
        },
        {
          chromeId: '4',
          parentId: '3',
          kind: 'bookmark',
          title: 'Zero Layout Shift',
          url: 'https://web.dev/articles/cls',
          memoryItemId: 'bm-1',
          hasNote: false,
          childIds: []
        }
      ]
    }

    expect(
      resolveBookmarkFolderPath(index, {
        id: 'bm-1',
        url: 'https://web.dev/articles/cls'
      })
    ).toEqual(['书签栏', '前端工程', '视觉与性能'])

    // 按 URL 回退匹配（去掉 hash）
    expect(
      resolveBookmarkFolderPath(index, {
        id: 'other-id',
        url: 'https://web.dev/articles/cls#section'
      })
    ).toEqual(['书签栏', '前端工程', '视觉与性能'])

    // 未命中返回空数组
    expect(
      resolveBookmarkFolderPath(index, {
        id: 'missing',
        url: 'https://example.com/none'
      })
    ).toEqual([])

    // 存在 Chrome 隐藏根节点（未进 rootIds）时，停在可见 rootIds，不拼出「未命名文件夹」
    const indexWithHiddenRoot: BookmarkVaultIndex = {
      version: BOOKMARK_VAULT_INDEX_VERSION,
      rootIds: ['1'],
      bookmarkCount: 1,
      nodes: [
        {
          chromeId: '0',
          parentId: null,
          kind: 'folder',
          title: '未命名文件夹',
          hasNote: false,
          childIds: ['1']
        },
        {
          chromeId: '1',
          parentId: '0',
          kind: 'folder',
          title: '书签栏',
          hasNote: false,
          childIds: ['4']
        },
        {
          chromeId: '4',
          parentId: '1',
          kind: 'bookmark',
          title: 'Zero Layout Shift',
          url: 'https://web.dev/articles/cls',
          memoryItemId: 'bm-1',
          hasNote: false,
          childIds: []
        }
      ]
    }
    expect(
      resolveBookmarkFolderPath(indexWithHiddenRoot, {
        id: 'bm-1',
        url: 'https://web.dev/articles/cls'
      })
    ).toEqual(['书签栏'])
  })

  it('selectSameSiteBookmarks：排除自身与软删、归一化 www、按收藏时间倒序并截断上限', () => {
    const current = makeBookmark({
      id: 'bm-current',
      domain: 'www.web.dev',
      url: 'https://www.web.dev/articles/cls'
    })
    const items = [
      current,
      makeBookmark({
        id: 'bm-old',
        title: 'Old Article',
        domain: 'web.dev',
        chromeCreatedAt: '2026-09-01T00:00:00.000Z'
      }),
      makeBookmark({
        id: 'bm-new',
        title: 'New Article',
        domain: 'WEB.DEV',
        chromeCreatedAt: '2026-11-10T00:00:00.000Z'
      }),
      makeBookmark({
        id: 'bm-deleted',
        title: 'Deleted',
        domain: 'web.dev',
        deletedAt: '2026-11-12T00:00:00.000Z'
      }),
      makeBookmark({
        id: 'bm-other-site',
        title: 'Other Site',
        domain: 'developer.mozilla.org'
      }),
      makeExcerpt({ id: 'ex-1', selectedText: 'Not a bookmark' })
    ]

    const result = selectSameSiteBookmarks(
      items,
      current,
      'chrome-extension://test-ext/detail.html',
      2
    )
    expect(result).toHaveLength(2)
    expect(result.map(item => item.id)).toEqual(['bm-new', 'bm-old'])
    expect(result[0]?.href).toBe('chrome-extension://test-ext/detail.html?id=bm-new&type=bookmark')
  })

  it('resolveBookmarkSummaryDisplay：书签自身 summary 优先，其次同 URL 自动提炼摘录', () => {
    const withOwn = makeBookmark({ id: 'bm-1', summary: '书签自带提炼摘要' })
    const extract = makeExcerpt({
      id: 'ex-1',
      selectedText: '自动提炼正文内容',
      summary: '自动提炼摘要'
    })
    expect(resolveBookmarkSummaryDisplay(withOwn, extract)).toEqual({
      text: '书签自带提炼摘要',
      source: 'bookmark'
    })

    const withoutOwn = makeBookmark({ id: 'bm-2' })
    expect(resolveBookmarkSummaryDisplay(withoutOwn, extract)).toEqual({
      text: '自动提炼摘要',
      source: 'auto_extract'
    })

    const extractBodyOnly = makeExcerpt({ id: 'ex-2', selectedText: '仅正文提炼段落' })
    expect(resolveBookmarkSummaryDisplay(withoutOwn, extractBodyOnly)).toEqual({
      text: '仅正文提炼段落',
      source: 'auto_extract'
    })

    expect(resolveBookmarkSummaryDisplay(withoutOwn, null)).toBeNull()
  })

  it('formatBookmarkDisplayUrl：去掉协议与孤立尾斜杠', () => {
    expect(formatBookmarkDisplayUrl('https://web.dev/articles/cls/')).toBe('web.dev/articles/cls')
    expect(formatBookmarkDisplayUrl('https://web.dev/')).toBe('web.dev')
  })
})
