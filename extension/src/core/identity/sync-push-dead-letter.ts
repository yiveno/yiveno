/**
 * 增量 push 死信：确定性整批拒绝隔离后的本机标记（条目本体仍在 IDB）。
 * 存 syncPrefs.pushDeadLetters；选批时跳过同 updatedAt 的死信，编辑后自动解除。
 */

import { z } from 'zod'

/** 可进死信的确定性拒绝原因（与 Worker 错误码对齐）。 */
export const PushDeadLetterReasonSchema = z.enum([
  'invalid_payload', // 400 载荷非法
  'owner_mismatch' // 403 跨 owner
])

export type PushDeadLetterReason = z.infer<typeof PushDeadLetterReasonSchema>

/** 单条死信记录。 */
export const PushDeadLetterEntrySchema = z.object({
  /** 隔离原因 */
  reason: PushDeadLetterReasonSchema,
  /** 首次隔离时间（ISO） */
  firstFailedAt: z.string().datetime(),
  /** 最近隔离时间（ISO） */
  lastFailedAt: z.string().datetime(),
  /** 累计隔离次数 */
  failCount: z.number().int().positive(),
  /** 隔离时的条目 updatedAt；用户编辑后变化则解除死信 */
  updatedAtAtFailure: z.string().datetime()
})

export type PushDeadLetterEntry = z.infer<typeof PushDeadLetterEntrySchema>

/** syncPrefs 上的死信表：key = MemoryItem.id */
export const PushDeadLettersSchema = z.record(z.string().uuid(), PushDeadLetterEntrySchema)

export type PushDeadLetters = z.infer<typeof PushDeadLettersSchema>

/**
 * 条目是否仍被死信挡住：有记录且 updatedAt 未变。
 * updatedAt 变了 → 视为用户编辑，自动解除（调用方应清表）。
 */
export function isPushDeadLetterBlocking(
  entry: PushDeadLetterEntry | undefined,
  itemUpdatedAt: string
): boolean {
  if (!entry) {
    return false
  }
  return entry.updatedAtAtFailure === itemUpdatedAt
}

/** 统计仍有效（未因编辑失效）的死信条数；itemsById 缺省时按表长度计。 */
export function countActivePushDeadLetters(
  deadLetters: PushDeadLetters | undefined,
  itemsById?: ReadonlyMap<string, { updatedAt: string }>
): number {
  if (!deadLetters) {
    return 0
  }
  const entries = Object.entries(deadLetters)
  if (!itemsById) {
    return entries.length
  }
  let count = 0
  for (const [id, entry] of entries) {
    const item = itemsById.get(id)
    if (!item || isPushDeadLetterBlocking(entry, item.updatedAt)) {
      count += 1
    }
  }
  return count
}

/**
 * 合并新隔离：已有则累加计数并刷新 lastFailedAt / updatedAtAtFailure。
 */
export function mergePushDeadLetterEntry(
  existing: PushDeadLetterEntry | undefined,
  input: {
    reason: PushDeadLetterReason
    updatedAtAtFailure: string
    nowIso: string
  }
): PushDeadLetterEntry {
  if (!existing) {
    return {
      reason: input.reason,
      firstFailedAt: input.nowIso,
      lastFailedAt: input.nowIso,
      failCount: 1,
      updatedAtAtFailure: input.updatedAtAtFailure
    }
  }
  return {
    reason: input.reason,
    firstFailedAt: existing.firstFailedAt,
    lastFailedAt: input.nowIso,
    failCount: existing.failCount + 1,
    updatedAtAtFailure: input.updatedAtAtFailure
  }
}

/**
 * 按当前条目 updatedAt 清理已编辑死信；返回下一版表（空则 undefined）。
 */
export function reconcilePushDeadLetters(
  deadLetters: PushDeadLetters | undefined,
  items: ReadonlyArray<{ id: string; updatedAt: string }>
): PushDeadLetters | undefined {
  if (!deadLetters) {
    return undefined
  }
  const byId = new Map(items.map(item => [item.id, item.updatedAt]))
  const next: PushDeadLetters = {}
  for (const [id, entry] of Object.entries(deadLetters)) {
    const updatedAt = byId.get(id)
    // 本轮工作集未载入该 id：保留（可能仍在库外水位窗）
    if (updatedAt == null) {
      next[id] = entry
      continue
    }
    if (isPushDeadLetterBlocking(entry, updatedAt)) {
      next[id] = entry
    }
  }
  return Object.keys(next).length > 0 ? next : undefined
}

/**
 * pending 诚实扣减：水位之上且仍挡住的死信条数（无需再扫 IDB）。
 */
export function countPendingBlockedByDeadLetters(
  deadLetters: PushDeadLetters | undefined,
  lastPushedAt: string | undefined
): number {
  if (!deadLetters) {
    return 0
  }
  let count = 0
  for (const entry of Object.values(deadLetters)) {
    if (!lastPushedAt || entry.updatedAtAtFailure > lastPushedAt) {
      count += 1
    }
  }
  return count
}
