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
  'blocked_unsafe', // 协议/安全拦截，不重试
  'cloud_pending', // 云端 refs 已到、本机字节待拉
  'cloud_fetching', // R2 下拉中
  'cloud_failed' // 云字节拉取失败（可重试）
])

export type MemoryMediaRefStatus = z.infer<typeof MemoryMediaRefStatusSchema>

/** 落库编码形态闭集。 */
export const MemoryMediaEncodedKindSchema = z.enum([
  'original', // 原文未转码（仅容器剥 EXIF）
  'webp', // WebP
  'jpeg', // JPEG
  'png', // PNG
  'gif', // GIF
  'avif' // AVIF
])

export type MemoryMediaEncodedKind = z.infer<typeof MemoryMediaEncodedKindSchema>

/**
 * 媒体失败码闭集（诚实归因；禁止静默丢失）。
 * `blocked_unsafe` 状态亦写本枚举；`failed` 可重试项主要用 network_retryable / auth_required 等。
 */
export const MemoryMediaFailureCodeSchema = z.enum([
  'too_many_images', // 单摘录超过入队上限
  'http_not_auto_fetched', // http 不自动抓存
  'unsupported_protocol', // 非 http/https
  'private_host', // loopback / 私网 / link-local / .local
  'size_exceeded', // 下载流超 15MB
  'auth_required', // 401 / 403
  'gone', // 404 / 410
  'network_retryable', // 5xx / 网络错误 / 超时（短重试后停）
  'unsupported_type', // SVG / HTML / 文本 / 非图魔数
  'dimension_exceeded', // 容器尺寸超限（未进解码器）
  'encoded_too_large', // 重编码后仍超 2MB
  'quota_exceeded', // IDB 配额写失败（清 page preview 重试仍失败）
  'redirect_limit', // 重定向超 5 跳或目标非法
  'decode_failed' // 解码 / 转码失败
])

export type MemoryMediaFailureCode = z.infer<typeof MemoryMediaFailureCodeSchema>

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
  lastAccessedAt: z.string().datetime(),
  /** R2 web 变体已 confirm 的时刻；换号 / 删云须清。 */
  cloudUploadedWebAt: z.string().datetime().nullable().optional(),
  /** R2 orig 变体已 confirm 的时刻。 */
  cloudUploadedOrigAt: z.string().datetime().nullable().optional(),
  /**
   * 仅元数据占位：bytes 为空缓冲，不计入 memory_media_meta.totalBytes（G 批云拉）。
   */
  bytesLocalPending: z.boolean().optional()
})

export type MemoryMediaBlobMeta = z.infer<typeof MemoryMediaBlobMetaSchema>

export type MemoryMediaBlobRecord = MemoryMediaBlobMeta & {
  bytes: ArrayBuffer
  /** 无缩略图时为 null */
  thumbBytes: ArrayBuffer | null
  /**
   * 剥容器后的原图字节（上传 orig 变体用）；缺省时与 `bytes` 同内容（encodedKind=original）。
   */
  originalBytes?: ArrayBuffer | null
}

/** 媒体字节云上传并发（独立队列；不进 memorySyncLifecycleTail）。 */
export const MEMORY_MEDIA_UPLOAD_CONCURRENCY = 2 as const

/** 上传瞬时失败短重试（额外次数）。 */
export const MEMORY_MEDIA_UPLOAD_RETRY_MAX_EXTRA = 2 as const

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
  failureCode: MemoryMediaFailureCodeSchema.nullable(),
  /** 超 2MB 动图只存首帧时为 true；Batch 4 UI 明示 */
  firstFrameOnly: z.boolean(),
  attemptCount: z.number().int().nonnegative(),
  lastAttemptAt: z.string().datetime().nullable(),
  nextRetryAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  /** 墓碑：待 refs push 上行；确认后本机收割。 */
  deletedAt: z.string().datetime().nullable().optional()
})

export type MemoryMediaRefRecord = z.infer<typeof MemoryMediaRefRecordSchema>

/** `memory_media_meta` 每 owner 一行。 */
export const MemoryMediaMetaRowSchema = z.object({
  ownerId: z.string().uuid(),
  totalBytes: z.number().int().nonnegative(),
  blobCount: z.number().int().nonnegative(),
  updatedAt: z.string().datetime(),
  /**
   * 软警告：totalBytes 曾超过 500MB 时写入 ISO 时刻（Batch 5 展示）。
   * 不挡抓取。
   */
  softQuotaWarnedAt: z.string().datetime().nullable()
})

export type MemoryMediaMetaRow = z.infer<typeof MemoryMediaMetaRowSchema>

/** 孤儿清扫单次上限（防长事务）。 */
export const MEMORY_MEDIA_ORPHAN_SWEEP_LIMIT = 200 as const

/** 单摘录入队图片上限。 */
export const MEMORY_MEDIA_MAX_IMAGES_PER_EXCERPT = 20 as const

/** 下载流硬上限（字节）。 */
export const MEMORY_MEDIA_FETCH_MAX_BYTES = 15 * 1024 * 1024

/** 落库编码后硬上限（字节）。 */
export const MEMORY_MEDIA_ENCODED_MAX_BYTES = 2 * 1024 * 1024

/** 软配额警告阈值（字节）；超限只记警告不挡抓。 */
export const MEMORY_MEDIA_SOFT_QUOTA_BYTES = 500 * 1024 * 1024

/** 容器宽/高单边上限（进解码器前拒绝）。 */
export const MEMORY_MEDIA_MAX_DIMENSION = 16384 as const

/** 容器像素上限（宽×高）。 */
export const MEMORY_MEDIA_MAX_PIXELS = 33_554_432 as const

/** 缩略图长边上限。 */
export const MEMORY_MEDIA_THUMB_MAX_EDGE = 320 as const

/** 抓取并发。 */
export const MEMORY_MEDIA_FETCH_CONCURRENCY = 2 as const

/** 云字节下拉并发（独立于源站抓取队列）。 */
export const MEMORY_MEDIA_CLOUD_DOWNLOAD_CONCURRENCY = 2 as const

/** 是否云拉取态（与源站 pending/fetching 隔离）。 */
export function isCloudMediaPullRefStatus(status: MemoryMediaRefStatus): boolean {
  return status === 'cloud_pending' || status === 'cloud_fetching' || status === 'cloud_failed'
}

/** 单请求超时（毫秒）。 */
export const MEMORY_MEDIA_FETCH_TIMEOUT_MS = 15_000 as const

/** 可重试失败短重试次数（含首次后的额外次数）。 */
export const MEMORY_MEDIA_RETRY_MAX_EXTRA = 2 as const
