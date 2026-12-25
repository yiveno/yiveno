/**
 * 新书签入库：抓 og:image → 入媒体队列（历史行不回填；失败静默）。
 */

import { resolveOgImageUrlFromHtml } from '@/core/html/extract-og-image-url'
import type { BookmarkMemoryItem } from '@/core/memory/memory-item'
import { buildBookmarkOgMediaPendingRef } from '@/application/memory/build-bookmark-og-media-pending-ref'
import { fetchPageHtmlSnippetForMeta } from '@/application/memory/fetch-page-html-for-meta'
import { kickExcerptMediaQueue } from '@/application/memory/excerpt-media-queue'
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

async function enqueueBookmarkOgPreviewIfAbsent(item: BookmarkMemoryItem): Promise<void> {
  const refId = buildMemoryMediaRefId(item.ownerId, item.id, BOOKMARK_OG_MEDIA_REF_KEY)
  const existing = await memoryMediaRepository.getRef(refId)
  if (existing) {
    return
  }
  const pageUrl = item.payload.url
  const html = await fetchPageHtmlSnippetForMeta(pageUrl)
  if (!html) {
    return
  }
  const ogUrl = resolveOgImageUrlFromHtml(html, pageUrl)
  if (!ogUrl) {
    return
  }
  const ref = await buildBookmarkOgMediaPendingRef({
    ownerId: item.ownerId,
    memoryItemId: item.id,
    ogImageUrl: ogUrl
  })
  if (!ref) {
    return
  }
  await memoryMediaRepository.putRefsMany([ref])
  kickExcerptMediaQueue()
}
