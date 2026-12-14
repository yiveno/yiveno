/**
 * 摘录媒体旁路三表 Zod 形状与主键工具。
 * 不进 MemoryItem payload / 云同步 / Backup；引用计数真相 = refs 索引计数。
 */

import { z } from 'zod'

/** 媒体来源形态闭集。 */
export const MemoryMediaSourceKindSchema = z.enum([
  'markdown_image', // Markdown `![alt](url)`
  'markdown_linked_image', // 外层链接包裹图片
  'html_img' // HTML <img>（预留）
])

/** 引用抓取状态闭集。 */
export const MemoryMediaRefStatusSchema = z.enum([
  'pending', // 待抓
  'fetching', // 抓取中
  'ready', // 已落 blob
  'failed', // 抓取失败（可重试）
  'blocked_unsafe' // 协议/安全拦截，不重试
])

/** 落库编码形态闭集。 */
export const MemoryMediaEncodedKindSchema = z.enum([
  'original', // 原文未转码
  'webp', // WebP
  'jpeg', // JPEG
  'png', // PNG
  'gif', // GIF
  'avif' // AVIF
])

/** sha256 hex（小写 64）。 */
export const MemoryMediaSha256Schema = z
  .string()
  .regex(/^[a-f0-9]{64}$/, 'blobSha256 须为 64 位小写 hex')

/** 主键：`` `${ownerId}\0${sha256}` `` */
export function buildMemoryMediaBlobId(ownerId: string, sha256: string): string {
  return `${ownerId}\0${sha256}`
}

/** 主键：`` `${ownerId}\0${memoryItemId}\0${refKey}` `` */
export function buildMemoryMediaRefId(
  ownerId: string,
  memoryItemId: string,
  refKey: string
): string {
  return `${ownerId}\0${memoryItemId}\0${refKey}`
}

/** `memory_media_blobs` 行（含 ArrayBuffer；Zod 只校验元数据）。 */
export const MemoryMediaBlobMetaSchema = z.object({
  id: z.string().min(1),
  ownerId: z.string().uuid(),
  sha256: MemoryMediaSha256Schema,
  mimeType: z.string().min(1),
  byteSize: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  originalByteSize: z.number().int().nonnegative(),
  originalMimeType: z.string().min(1),
  encodedKind: MemoryMediaEncodedKindSchema,
  isAnimated: z.boolean(),
  hasAlpha: z.boolean(),
  /** 缩略图字节；无则 0 */
  thumbByteSize: z.number().int().nonnegative(),
  thumbWidth: z.number().int().nonnegative(),
  thumbHeight: z.number().int().nonnegative(),
  thumbMimeType: z.string().nullable(),
  createdAt: z.string().datetime(),
  lastAccessedAt: z.string().datetime()
})

export type MemoryMediaBlobMeta = z.infer<typeof MemoryMediaBlobMetaSchema>

export type MemoryMediaBlobRecord = MemoryMediaBlobMeta & {
  bytes: ArrayBuffer
  /** 无缩略图时为 null */
  thumbBytes: ArrayBuffer | null
}

/** `memory_item_media_refs` 行。 */
export const MemoryMediaRefRecordSchema = z.object({
  id: z.string().min(1),
  ownerId: z.string().uuid(),
  memoryItemId: z.string().uuid(),
  refKey: z.string().min(1),
  sourceKind: MemoryMediaSourceKindSchema,
  sourceUrl: z.string().min(1),
  sourceUrlHash: z.string().min(1),
  urlLooksSigned: z.boolean(),
  alt: z.string(),
  status: MemoryMediaRefStatusSchema,
  /** ready 时必填；其余可空 */
  blobSha256: MemoryMediaSha256Schema.nullable(),
  failureCode: z.string().nullable(),
  attemptCount: z.number().int().nonnegative(),
  lastAttemptAt: z.string().datetime().nullable(),
  nextRetryAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime()
})

export type MemoryMediaRefRecord = z.infer<typeof MemoryMediaRefRecordSchema>

/** `memory_media_meta` 每 owner 一行。 */
export const MemoryMediaMetaRowSchema = z.object({
  ownerId: z.string().uuid(),
  totalBytes: z.number().int().nonnegative(),
  blobCount: z.number().int().nonnegative(),
  updatedAt: z.string().datetime()
})

export type MemoryMediaMetaRow = z.infer<typeof MemoryMediaMetaRowSchema>

/** 孤儿清扫单次上限（防长事务）。 */
export const MEMORY_MEDIA_ORPHAN_SWEEP_LIMIT = 200 as const
