/**
 * 新书签入库：抓 og:image → 入媒体队列（历史行不回填；失败静默）。
 * 优先已开标签 DOM（Reddit 等拦 SW fetch）；再回退 HTML 拉取。
 */

import { resolveOgImageUrlFromHtml } from '@/core/html/extract-og-image-url'
import type { BookmarkMemoryItem, MemoryItem } from '@/core/memory/memory-item'
import { buildBookmarkOgMediaPendingRef } from '@/application/memory/build-bookmark-og-media-pending-ref'
import { fetchPageHtmlSnippetForMeta } from '@/application/memory/fetch-page-html-for-meta'
import { kickExcerptMediaQueue } from '@/application/memory/excerpt-media-queue'
import { readOgImageUrlFromOpenTab } from '@/infrastructure/browser/read-tab-og-image-url'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import { buildMemoryMediaRefId } from '@/infrastructure/indexeddb/memory-media-types'
import { BOOKMARK_OG_MEDIA_REF_KEY } from '@/application/memory/build-bookmark-og-media-pending-ref'
import { logger } from '@/infrastructure/logging/logger'

/** 仅新建书签：异步 og 预览入队（不阻塞落库）。 */
export function scheduleBookmarkOgPreviewEnqueue(item: BookmarkMemoryItem): void {
  void enqueueBookmarkOgPreviewIfAbsent(item).catch(error => {
    logger.debug('Memory', '书签 og 预览入队失败（静默）', {
      memoryItemId: item.id,
      error: error instanceof Error ? error.message : String(error)
    })
  })
}

/**
 * 卡片读路径：无 bkog 时补入队（幂等；供虚拟列表 / 单卡在 absent 时触发）。
 * 解决「入库时 fetch 被拦 → 永不入队 → 永远 favicon」。
 */
export function ensureBookmarkOgPreviewEnqueue(ownerId: string, memoryItemId: string): void {
  void (async () => {
    const item = await memoryItemRepository.getById(memoryItemId)
    if (!isLiveBookmarkForOwner(item, ownerId)) {
      return
    }
    await enqueueBookmarkOgPreviewIfAbsent(item)
  })().catch(error => {
    logger.debug('Memory', '书签 og 预览补入队失败（静默）', {
      memoryItemId,
      error: error instanceof Error ? error.message : String(error)
    })
  })
}

function isLiveBookmarkForOwner(
  item: MemoryItem | null | undefined,
  ownerId: string
): item is BookmarkMemoryItem {
  return (
    item != null && item.type === 'bookmark' && item.ownerId === ownerId && item.deletedAt == null
  )
}

async function resolveOgImageUrlForBookmark(pageUrl: string): Promise<string | null> {
  const fromTab = await readOgImageUrlFromOpenTab(pageUrl)
  if (fromTab) {
    logger.info('Memory', '书签 og 取自已开标签', { pageUrl: pageUrl.slice(0, 120) })
    return fromTab
  }
  const html = await fetchPageHtmlSnippetForMeta(pageUrl)
  if (!html) {
    logger.info('Memory', '书签 og：标签未命中且 HTML 拉取空/非 2xx', {
      pageUrl: pageUrl.slice(0, 120)
    })
    return null
  }
  const fromHtml = resolveOgImageUrlFromHtml(html, pageUrl)
  if (!fromHtml) {
    logger.info('Memory', '书签 og：HTML 无 og:image/twitter:image', {
      pageUrl: pageUrl.slice(0, 120),
      htmlBytes: html.length
    })
  }
  return fromHtml
}

async function enqueueBookmarkOgPreviewIfAbsent(item: BookmarkMemoryItem): Promise<void> {
  const refId = buildMemoryMediaRefId(item.ownerId, item.id, BOOKMARK_OG_MEDIA_REF_KEY)
  const existing = await memoryMediaRepository.getRef(refId)
  if (existing) {
    return
  }
  const pageUrl = item.payload.url
  const ogUrl = await resolveOgImageUrlForBookmark(pageUrl)
  if (!ogUrl) {
    return
  }
  const ref = await buildBookmarkOgMediaPendingRef({
    ownerId: item.ownerId,
    memoryItemId: item.id,
    ogImageUrl: ogUrl
  })
  if (!ref) {
    logger.info('Memory', '书签 og：URL 不可入队（非 https 等）', {
      memoryItemId: item.id,
      ogUrl: ogUrl.slice(0, 160)
    })
    return
  }
  await memoryMediaRepository.putRefsMany([ref])
  kickExcerptMediaQueue()
  logger.info('Memory', '书签 og 已入媒体队列', {
    memoryItemId: item.id,
    ogUrl: ogUrl.slice(0, 160)
  })
}
