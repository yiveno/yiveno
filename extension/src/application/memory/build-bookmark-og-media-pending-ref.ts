/**
 * 书签 og:image → 单条媒体 ref（固定 refKey；与摘录队列共用抓取管线）。
 */

import { classifyExcerptMediaUrlForEnqueue } from '@/core/excerpt-format/excerpt-media-url'
import { sha256HexOfString } from '@/core/excerpt-format/sha256-hex'
import {
  buildMemoryMediaRefId,
  type MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'

export const BOOKMARK_OG_MEDIA_REF_KEY = 'bkog' as const

export type BuildBookmarkOgMediaPendingRefInput = {
  ownerId: string
  memoryItemId: string
  ogImageUrl: string
  nowIso?: string
}

export async function buildBookmarkOgMediaPendingRef(
  input: BuildBookmarkOgMediaPendingRefInput
): Promise<MemoryMediaRefRecord | null> {
  const trimmed = input.ogImageUrl.trim()
  if (!trimmed) {
    return null
  }
  const nowIso = input.nowIso ?? new Date().toISOString()
  const classified = classifyExcerptMediaUrlForEnqueue(trimmed)
  if (classified.kind !== 'https') {
    return null
  }
  const urlHash = await sha256HexOfString(classified.href)
  return {
    id: buildMemoryMediaRefId(input.ownerId, input.memoryItemId, BOOKMARK_OG_MEDIA_REF_KEY),
    ownerId: input.ownerId,
    memoryItemId: input.memoryItemId,
    refKey: BOOKMARK_OG_MEDIA_REF_KEY,
    sourceKind: 'bookmark_og_image',
    sourceUrl: classified.href,
    sourceUrlHash: urlHash,
    urlLooksSigned: false,
    alt: null,
    blobSha256: null,
    firstFrameOnly: false,
    status: 'pending',
    failureCode: null,
    attemptCount: 0,
    lastAttemptAt: null,
    nextRetryAt: null,
    createdAt: nowIso,
    updatedAt: nowIso
  }
}
