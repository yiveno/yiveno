import { z } from 'zod'

const OwnerBucketUuidSchema = z.string().uuid()

/**
 * 将 IDB 主键/游标键规范为 owner 桶 UUID。
 * 复合主键（`` `${ownerId}\0…` ``）只取首段；非 UUID 返回 null。
 */
export function normalizeOwnerBucketId(candidate: string): string | null {
  const trimmed = candidate.trim()
  if (!trimmed) {
    return null
  }
  const head = trimmed.includes('\0') ? trimmed.slice(0, trimmed.indexOf('\0')) : trimmed
  const parsed = OwnerBucketUuidSchema.safeParse(head)
  return parsed.success ? parsed.data : null
}
