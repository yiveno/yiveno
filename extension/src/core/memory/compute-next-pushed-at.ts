/**
 * 由本轮 push 结果计算下一 lastPushedAt：只认 toPush 升序上的连续成功前缀。
 * 零成功且无旧水位 → undefined（禁止墙钟兜底）；死信隔离不挡前缀、亦不把毒条目写入水位。
 */

import type { MemoryItem } from '@/core/memory/memory-item'

export type ComputeNextPushedAtInput = {
  /** 已按 updatedAt 升序（再按 id）排好的本轮待推列表 */
  toPushOrdered: readonly MemoryItem[]
  /** 本轮 HTTP 成功上云的条目 */
  pushedItems: readonly MemoryItem[]
  /** 本轮确定性隔离进死信的 id */
  isolatedIds: ReadonlySet<string>
  /** 旧水位；可缺失 */
  previous: string | undefined
  /** 墙钟上限（防远端超前时钟） */
  nowIso: string
}

/**
 * 连续前缀：从 toPush 头起，成功则推进；死信跳过继续；遇未成功未隔离则停。
 * 返回值不高于 nowIso；不得低于 previous。
 */
export function computeNextPushedAtFromContinuousPrefix(
  input: ComputeNextPushedAtInput
): string | undefined {
  const pushedIds = new Set(input.pushedItems.map(item => item.id))
  let prefixMax: string | undefined

  for (const item of input.toPushOrdered) {
    if (pushedIds.has(item.id)) {
      prefixMax = item.updatedAt
      continue
    }
    if (input.isolatedIds.has(item.id)) {
      continue
    }
    break
  }

  if (prefixMax == null) {
    return input.previous
  }

  const capped = prefixMax > input.nowIso ? input.nowIso : prefixMax
  if (input.previous && capped < input.previous) {
    return input.previous
  }
  return capped
}
