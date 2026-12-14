/**
 * 手动摘录入队：从 Markdown 抽出图片 → pending / blocked_unsafe refs。
 * 纯编排；不写 IDB、不发网络。
 */

import {
  extractMarkdownImages,
  normalizeMarkdownImageUrl
} from '@/core/excerpt-format/extract-markdown-images'
import {
  classifyExcerptMediaUrlForEnqueue,
  urlLooksSigned
} from '@/core/excerpt-format/excerpt-media-url'
import { sha256HexOfString } from '@/core/excerpt-format/sha256-hex'
import {
  MEMORY_MEDIA_MAX_IMAGES_PER_EXCERPT,
  buildMemoryMediaRefId,
  type MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'

export type BuildExcerptMediaPendingRefsInput = {
  ownerId: string
  memoryItemId: string
  selectedText: string
  /** 固定时刻（测试可注入） */
  nowIso?: string
}

/**
 * 为手动摘录正文构建媒体 refs（上限 20；超出写 failed/too_many_images）。
 * refKey = `md` + 规范化地址 SHA-256 前 16 位。
 */
export async function buildExcerptMediaPendingRefs(
  input: BuildExcerptMediaPendingRefsInput
): Promise<MemoryMediaRefRecord[]> {
  const nowIso = input.nowIso ?? new Date().toISOString()
  const images = extractMarkdownImages(input.selectedText)
  if (images.length === 0) {
    return []
  }

  const refs: MemoryMediaRefRecord[] = []
  const capped = images.slice(0, MEMORY_MEDIA_MAX_IMAGES_PER_EXCERPT)
  const overflow = images.slice(MEMORY_MEDIA_MAX_IMAGES_PER_EXCERPT)

  for (const img of capped) {
    const normalized = normalizeMarkdownImageUrl(img.rawUrl)
    const urlHash = await sha256HexOfString(normalized || img.rawUrl.trim())
    const refKey = `md${urlHash.slice(0, 16)}`
    const classified = classifyExcerptMediaUrlForEnqueue(normalized || img.rawUrl)
    const sourceKind = img.wrapperHref != null ? 'markdown_linked_image' : 'markdown_image'
    const signed = urlLooksSigned(classified.href)
    const base = {
      id: buildMemoryMediaRefId(input.ownerId, input.memoryItemId, refKey),
      ownerId: input.ownerId,
      memoryItemId: input.memoryItemId,
      refKey,
      sourceKind,
      sourceUrl: classified.href,
      sourceUrlHash: urlHash,
      urlLooksSigned: signed,
      alt: img.alt,
      blobSha256: null,
      firstFrameOnly: false,
      attemptCount: 0,
      lastAttemptAt: null,
      nextRetryAt: null,
      createdAt: nowIso,
      updatedAt: nowIso
    } as const

    if (classified.kind === 'https') {
      refs.push({
        ...base,
        status: 'pending',
        failureCode: null
      })
      continue
    }
    if (classified.kind === 'http') {
      refs.push({
        ...base,
        status: 'blocked_unsafe',
        failureCode: 'http_not_auto_fetched'
      })
      continue
    }
    refs.push({
      ...base,
      status: 'blocked_unsafe',
      failureCode: 'unsupported_protocol'
    })
  }

  for (const img of overflow) {
    const normalized = normalizeMarkdownImageUrl(img.rawUrl)
    const urlHash = await sha256HexOfString(normalized || img.rawUrl.trim())
    const refKey = `md${urlHash.slice(0, 16)}`
    const classified = classifyExcerptMediaUrlForEnqueue(normalized || img.rawUrl)
    const sourceKind = img.wrapperHref != null ? 'markdown_linked_image' : 'markdown_image'
    refs.push({
      id: buildMemoryMediaRefId(input.ownerId, input.memoryItemId, refKey),
      ownerId: input.ownerId,
      memoryItemId: input.memoryItemId,
      refKey,
      sourceKind,
      sourceUrl: classified.href,
      sourceUrlHash: urlHash,
      urlLooksSigned: urlLooksSigned(classified.href),
      alt: img.alt,
      status: 'failed',
      blobSha256: null,
      failureCode: 'too_many_images',
      firstFrameOnly: false,
      attemptCount: 0,
      lastAttemptAt: null,
      nextRetryAt: null,
      createdAt: nowIso,
      updatedAt: nowIso
    })
  }

  return refs
}
