/**
 * `memory_region_previews`：框选裁剪 JPEG（本地-only；不进 Backup / 云同步）。
 * 按 memoryItemId 存；与 `memory_page_previews`（整页预览）分离。
 */

import { z } from 'zod'

/** 条数上限（put 时超限按 capturedAt 升序淘汰最旧）。 */
export const REGION_PREVIEW_MAX_ENTRIES = 2000

/** 裁剪输出最大宽（px）；超出等比缩到此宽。 */
export const REGION_PREVIEW_MAX_WIDTH_PX = 960

/** 框选裁剪 JPEG 质量（0–1）。 */
export const REGION_PREVIEW_JPEG_QUALITY = 0.8

const cssRectSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  height: z.number().positive()
})

const viewportSchema = z.object({
  width: z.number().positive(),
  height: z.number().positive()
})

/** 元数据 schema（bytes 单独校验）。 */
export const RegionPreviewMetaSchema = z.object({
  /** 与 memoryItemId 同值（keyPath） */
  id: z.string().uuid(),
  ownerId: z.string().uuid(),
  memoryItemId: z.string().uuid(),
  mimeType: z.string().min(1),
  byteSize: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  capturedAt: z.string().datetime(),
  rectCss: cssRectSchema,
  viewport: viewportSchema,
  devicePixelRatio: z.number().positive()
})

export type RegionPreviewMeta = z.infer<typeof RegionPreviewMetaSchema>

/** IDB 落盘行。 */
export type RegionPreviewStoredRow = RegionPreviewMeta & {
  bytes: ArrayBuffer
}

/** 淘汰候选（不含刚写入的 keepId）。 */
export type RegionPreviewEvictionCandidate = {
  id: string
  capturedAt: string
}

/**
 * 选出应淘汰的 id：按 capturedAt 升序，直到条数 ≤ maxEntries。
 * keepId 永不进候选（刚写入条）。
 */
export function pickRegionPreviewEvictionVictims(
  rows: readonly RegionPreviewEvictionCandidate[],
  keepId: string,
  maxEntries: number = REGION_PREVIEW_MAX_ENTRIES
): string[] {
  let liveCount = rows.length
  if (liveCount <= maxEntries) {
    return []
  }
  const candidates = rows
    .filter(row => row.id !== keepId)
    .slice()
    .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt))
  const victims: string[] = []
  while (liveCount > maxEntries && candidates.length > 0) {
    const victim = candidates.shift()
    if (!victim) {
      break
    }
    victims.push(victim.id)
    liveCount -= 1
  }
  return victims
}
