/**
 * 增量上云：选出需要 push 的条目。
 * 规则：先限云同步面（ADR-017 · 仅摘录）；无 lastPushedAt → 该面全量；
 * 否则 `updatedAt >= 水位`（含等号：幂等 upsert 换不漏同毫秒；含软删翻新）；
 * 再排除仍有效的死信（同 updatedAt；编辑后自动放行）。
 */

import type { PushDeadLetters } from '@/core/identity/sync-push-dead-letter'
import { isPushDeadLetterBlocking } from '@/core/identity/sync-push-dead-letter'
import { filterCloudSyncableMemoryItems } from '@/core/memory/memory-item-type'
import type { MemoryItem } from '@/core/memory/memory-item'

/** updatedAt 升序，同毫秒按 id，保证多片/二分连续前缀水位可判定。 */
function sortByUpdatedAtAsc(items: readonly MemoryItem[]): MemoryItem[] {
  return [...items].sort((a, b) => {
    if (a.updatedAt !== b.updatedAt) {
      return a.updatedAt < b.updatedAt ? -1 : 1
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
}

/** 过滤出相对上次成功 push 水位有变更的云同步面条目（升序）。 */
export function selectMemoryItemsToPush(
  items: readonly MemoryItem[],
  lastPushedAt: string | undefined,
  options?: {
    /** 死信表；同 updatedAt 的条目跳过，避免毒条目堵队 */
    pushDeadLetters?: PushDeadLetters
  }
): MemoryItem[] {
  const syncable = filterCloudSyncableMemoryItems(items)
  const afterWatermark = !lastPushedAt
    ? syncable
    : syncable.filter(item => item.updatedAt >= lastPushedAt)

  const deadLetters = options?.pushDeadLetters
  const filtered = !deadLetters
    ? afterWatermark
    : afterWatermark.filter(item => {
        const entry = deadLetters[item.id]
        return !isPushDeadLetterBlocking(entry, item.updatedAt)
      })

  return sortByUpdatedAtAsc(filtered)
}
