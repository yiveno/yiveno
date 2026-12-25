/**
 * 存量摘录媒体盘点（只读、零网络）：
 * 统计含 https 图且本机无 ready ref 的摘录数 / 图片数。
 * http 不计入可修复；ready 不计；pending / fetching 由源站自动队列处理，不计入手动缺口；
 * failed / 无 ref 计入。
 */

import {
  extractMarkdownImages,
  normalizeMarkdownImageUrl
} from '@/core/excerpt-format/extract-markdown-images'
import { classifyExcerptMediaUrlForEnqueue } from '@/core/excerpt-format/excerpt-media-url'
import { sha256HexOfString } from '@/core/excerpt-format/sha256-hex'
import {
  MEMORY_MEDIA_MAX_IMAGES_PER_EXCERPT,
  isCloudMediaPullRefStatus,
  type MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'

/** 单条摘录上待修复的 https 图。 */
export type ExcerptMediaRepairImageNeed = {
  refKey: string
  sourceUrl: string
  /** 已有非 ready ref 时带上，便于重入队 / 取消 */
  existingRefId: string | null
  existingStatus: MemoryMediaRefRecord['status'] | null
}

/** 单条摘录的修复需求。 */
export type ExcerptMediaRepairItemNeed = {
  memoryItemId: string
  selectedText: string
  images: readonly ExcerptMediaRepairImageNeed[]
}

/** 盘点结果。 */
export type ExcerptMediaRepairInventory = {
  excerptCount: number
  imageCount: number
  items: readonly ExcerptMediaRepairItemNeed[]
}

/** 是否算「可修复缺口」（非 ready；blocked_unsafe 永久拦也不计，避免条永不消失）。 */
export function isExcerptMediaRefRepairableGap(
  status: MemoryMediaRefRecord['status'] | null | undefined
): boolean {
  if (status == null) {
    return true
  }
  if (status === 'ready' || status === 'blocked_unsafe') {
    return false
  }
  if (status != null && isCloudMediaPullRefStatus(status)) {
    return false
  }
  if (status === 'pending' || status === 'fetching') {
    return false
  }
  return status === 'failed'
}

/**
 * 由正文 + 已有 refs 算出该摘录待修复 https 图（纯函数；async 仅因 sha256）。
 */
export async function listRepairableHttpsImagesForExcerpt(input: {
  selectedText: string
  refs: readonly MemoryMediaRefRecord[]
}): Promise<ExcerptMediaRepairImageNeed[]> {
  const refsByKey = new Map(input.refs.map(ref => [ref.refKey, ref]))
  const images = extractMarkdownImages(input.selectedText)
  const needs: ExcerptMediaRepairImageNeed[] = []

  // P2-05：与入队路径同口径 — 仅前 MEMORY_MEDIA_MAX_IMAGES_PER_EXCERPT 张可修复
  for (const img of images.slice(0, MEMORY_MEDIA_MAX_IMAGES_PER_EXCERPT)) {
    const normalized = normalizeMarkdownImageUrl(img.rawUrl)
    const classified = classifyExcerptMediaUrlForEnqueue(normalized || img.rawUrl)
    if (classified.kind !== 'https') {
      continue
    }
    const urlHash = await sha256HexOfString(normalized || img.rawUrl.trim())
    const refKey = `md${urlHash.slice(0, 16)}`
    const existing = refsByKey.get(refKey) ?? null
    if (!isExcerptMediaRefRepairableGap(existing?.status)) {
      continue
    }
    needs.push({
      refKey,
      sourceUrl: classified.href,
      existingRefId: existing?.id ?? null,
      existingStatus: existing?.status ?? null
    })
  }

  return needs
}

/**
 * 批量盘点：仅统计有缺口的摘录；items 顺序与输入一致（跳过无缺口）。
 */
export async function inventoryExcerptMediaRepairNeeds(
  excerpts: readonly {
    memoryItemId: string
    selectedText: string
    refs: readonly MemoryMediaRefRecord[]
  }[]
): Promise<ExcerptMediaRepairInventory> {
  const items: ExcerptMediaRepairItemNeed[] = []
  let imageCount = 0

  for (const excerpt of excerpts) {
    const images = await listRepairableHttpsImagesForExcerpt({
      selectedText: excerpt.selectedText,
      refs: excerpt.refs
    })
    if (images.length === 0) {
      continue
    }
    imageCount += images.length
    items.push({
      memoryItemId: excerpt.memoryItemId,
      selectedText: excerpt.selectedText,
      images
    })
  }

  return {
    excerptCount: items.length,
    imageCount,
    items
  }
}
