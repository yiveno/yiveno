/**
 * 云端 R2 对象变体（对齐 Worker MediaBlobVariantSchema）。
 */

export const MEDIA_BLOB_VARIANTS = ['web', 'orig'] as const
export type MediaBlobVariant = (typeof MEDIA_BLOB_VARIANTS)[number]

export function isMediaBlobVariant(value: string): value is MediaBlobVariant {
  return value === 'web' || value === 'orig'
}
