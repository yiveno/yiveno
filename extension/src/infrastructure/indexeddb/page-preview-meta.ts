/**
 * `memory_page_preview_meta`：每 owner 持久化预览总字节（LRU 字节上限；可自愈）。
 */

import { z } from 'zod'

/** 页预览字节聚合 meta。 */
export const PagePreviewMetaRowSchema = z.object({
  ownerId: z.string().uuid(),
  /** 该 owner 下全部预览 byteSize 之和 */
  totalBytes: z.number().int().nonnegative()
})

export type PagePreviewMetaRow = z.infer<typeof PagePreviewMetaRowSchema>
