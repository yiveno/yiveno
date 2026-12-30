import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  putRefsMany,
  getRef,
  getById,
  kickExcerptMediaQueue,
  readOgImageUrlFromOpenTab,
  fetchPageHtmlSnippetForMeta
} = vi.hoisted(() => ({
  putRefsMany: vi.fn(async (_refs: unknown) => 1),
  getRef: vi.fn(async () => null),
  getById: vi.fn(),
  kickExcerptMediaQueue: vi.fn(),
  readOgImageUrlFromOpenTab: vi.fn(),
  fetchPageHtmlSnippetForMeta: vi.fn()
}))

vi.mock('@/infrastructure/indexeddb/memory-media-repository', () => ({
  memoryMediaRepository: {
    getRef,
    putRefsMany
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: { getById }
}))

vi.mock('@/application/memory/excerpt-media-queue', () => ({
  kickExcerptMediaQueue
}))

vi.mock('@/infrastructure/browser/read-tab-og-image-url', () => ({
  readOgImageUrlFromOpenTab
}))

vi.mock('@/application/memory/fetch-page-html-for-meta', () => ({
  fetchPageHtmlSnippetForMeta
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import {
  ensureBookmarkOgPreviewEnqueue,
  scheduleBookmarkOgPreviewEnqueue
} from '@/application/memory/bookmark-og-preview-enqueue-service'
import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'

const OWNER = '11111111-1111-4111-8111-111111111111'
const ITEM_ID = '22222222-2222-4222-8222-222222222222'

describe('bookmark-og-preview-enqueue-service', () => {
  beforeEach(() => {
    getRef.mockReset().mockResolvedValue(null)
    putRefsMany.mockReset().mockResolvedValue(1)
    getById.mockReset()
    kickExcerptMediaQueue.mockReset()
    readOgImageUrlFromOpenTab.mockReset()
    fetchPageHtmlSnippetForMeta.mockReset()
  })

  it('优先已开标签 og，不拉 HTML', async () => {
    readOgImageUrlFromOpenTab.mockResolvedValue('https://cdn.example.com/from-tab.jpg')
    const item = {
      ...createBookmarkMemoryItem({
        ownerId: OWNER,
        sourceLocalProfileId: OWNER,
        payload: {
          title: 't',
          url: 'https://www.reddit.com/r/worldnews/comments/x/y/'
        }
      }),
      id: ITEM_ID
    }
    scheduleBookmarkOgPreviewEnqueue(item)
    await vi.waitFor(() => expect(putRefsMany).toHaveBeenCalled())
    expect(fetchPageHtmlSnippetForMeta).not.toHaveBeenCalled()
    expect(kickExcerptMediaQueue).toHaveBeenCalled()
    const refs = putRefsMany.mock.calls[0]?.[0] as unknown as Array<{
      sourceUrl: string
      refKey: string
    }>
    expect(refs[0]?.refKey).toBe('bkog')
    expect(refs[0]?.sourceUrl).toBe('https://cdn.example.com/from-tab.jpg')
  })

  it('标签未命中时回退 HTML 解析', async () => {
    readOgImageUrlFromOpenTab.mockResolvedValue(null)
    fetchPageHtmlSnippetForMeta.mockResolvedValue(
      '<head><meta property="og:image" content="https://cdn.example.com/from-html.png" /></head>'
    )
    const item = {
      ...createBookmarkMemoryItem({
        ownerId: OWNER,
        sourceLocalProfileId: OWNER,
        payload: { title: 't', url: 'https://example.com/a' }
      }),
      id: ITEM_ID
    }
    scheduleBookmarkOgPreviewEnqueue(item)
    await vi.waitFor(() => expect(putRefsMany).toHaveBeenCalled())
    const refs = putRefsMany.mock.calls[0]?.[0] as unknown as Array<{ sourceUrl: string }>
    expect(refs[0]?.sourceUrl).toBe('https://cdn.example.com/from-html.png')
  })

  it('ensure：按 id 读书签后补入队', async () => {
    readOgImageUrlFromOpenTab.mockResolvedValue('https://cdn.example.com/ensure.jpg')
    const item = {
      ...createBookmarkMemoryItem({
        ownerId: OWNER,
        sourceLocalProfileId: OWNER,
        payload: { title: 't', url: 'https://example.com/b' }
      }),
      id: ITEM_ID
    }
    getById.mockResolvedValue(item)
    ensureBookmarkOgPreviewEnqueue(OWNER, ITEM_ID)
    await vi.waitFor(() => expect(putRefsMany).toHaveBeenCalled())
    expect(getById).toHaveBeenCalledWith(ITEM_ID)
  })
})
