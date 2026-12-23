/**
 * 云端媒体同步 Zod 契约（ADR-035 · E1）。
 * refs 与字节账本分离；字节经 R2 预签名，不经 Worker body。
 */

import { z } from 'zod'

/** 落库编码形态闭集（对齐 extension memory-media-types）。 */
export const MediaEncodedKindSchema = z.enum([
  'original', // 原文未转码
  'webp',
  'jpeg',
  'png',
  'gif',
  'avif'
])

export type MediaEncodedKind = z.infer<typeof MediaEncodedKindSchema>

/** R2 对象变体。 */
export const MediaBlobVariantSchema = z.enum([
  'orig', // 原图
  'web' // 压缩版
])

export type MediaBlobVariant = z.infer<typeof MediaBlobVariantSchema>

/** blob 账本状态。 */
export const MediaBlobStateSchema = z.enum([
  'pending_upload', // 预签名预占
  'committed', // head 验盘完成
  'tombstoned' // 无 live ref · 待 GC
])

export const MediaSha256Schema = z.string().regex(/^[a-f0-9]{64}$/, 'sha256 须为 64 位小写 hex')

export const UserMediaRefAssetSchema = z.object({
  ownerId: z.string().uuid(),
  memoryItemId: z.string().uuid(),
  sha256: MediaSha256Schema,
  sourceUrl: z.string().min(1).nullable(),
  alt: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  mimeType: z.string().min(1),
  byteSize: z.number().int().nonnegative(),
  encodedKind: MediaEncodedKindSchema,
  isAnimated: z.boolean(),
  hasAlpha: z.boolean(),
  originalByteSize: z.number().int().nonnegative(),
  originalMimeType: z.string().min(1),
  updatedAt: z.string().datetime(),
  deletedAt: z.string().datetime().optional()
})

export type UserMediaRefAsset = z.infer<typeof UserMediaRefAssetSchema>

/** Pro 云端媒体硬配额（字节）。 */
export const MEDIA_CLOUD_QUOTA_BYTES = 2 * 1024 * 1024 * 1024

/** 压缩版单对象上限（对齐本机 MEMORY_MEDIA_ENCODED_MAX_BYTES）。 */
export const MEDIA_WEB_MAX_BYTES = 2 * 1024 * 1024

/** 原图单对象上限（对齐抓取流 15MB）。 */
export const MEDIA_ORIG_MAX_BYTES = 15 * 1024 * 1024

/** pending_upload 预占 TTL（毫秒）。 */
export const MEDIA_PENDING_UPLOAD_TTL_MS = 15 * 60 * 1000

/** GET 预签名有效期（秒）。 */
export const MEDIA_PRESIGN_GET_EXPIRES_SEC = 10 * 60

/** PUT 预签名有效期（秒）。 */
export const MEDIA_PRESIGN_PUT_EXPIRES_SEC = 15 * 60

export const MEDIA_REFS_PULL_MAX = 5000 as const

export function mediaObjectKey(ownerId: string, sha256: string, variant: MediaBlobVariant): string {
  return `${ownerId}/${sha256}/${variant}`
}
