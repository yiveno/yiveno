/**
 * 由本轮 push 结果计算下一 lastPushedAt：只认 toPush 升序上的连续成功前缀。
 * 零成功且无旧水位 → undefined（禁止墙钟兜底）；死信隔离不挡前缀、亦不把毒条目写入水位。
 */

export type WatermarkOrderedRow = { id: string; updatedAt: string }

/** (updatedAt, id) 复合游标：用于同 updatedAt 集群跨批续推与不漏推。 */
export type PushWatermarkCursor = { updatedAt: string; id: string }

export type ComputeNextPushedAtInput = {
  toPushOrdered: readonly WatermarkOrderedRow[]
  pushedItems: readonly WatermarkOrderedRow[]
  /** 本轮确定性隔离进死信的 id */
  isolatedIds: ReadonlySet<string>
  /** 旧水位；可缺失 */
  previous: string | undefined
  /** 墙钟上限（防远端超前时钟） */
  nowIso: string
}

export type ComputeNextPushCursorInput = {
  toPushOrdered: readonly WatermarkOrderedRow[]
  pushedItems: readonly WatermarkOrderedRow[]
  /** 本轮确定性隔离进死信的 id */
  isolatedIds: ReadonlySet<string>
  /** 旧复合游标；可缺失 */
  previous: PushWatermarkCursor | undefined
}

function comparePushWatermarkCursor(a: PushWatermarkCursor, b: PushWatermarkCursor): number {
  if (a.updatedAt !== b.updatedAt) {
    return a.updatedAt < b.updatedAt ? -1 : 1
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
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

/**
 * 按连续前缀计算下一 (updatedAt, id) 复合推游标：
 * - 成功或确定性死信隔离条目均推进游标（死信不挡后续批次）；
 * - 遇未成功未隔离条目即停；
 * - 单调不回退：不得低于 previous。
 */
export function computeNextPushCursorFromContinuousPrefix(
  input: ComputeNextPushCursorInput
): PushWatermarkCursor | undefined {
  const pushedIds = new Set(input.pushedItems.map(item => item.id))
  let prefixLast: PushWatermarkCursor | undefined

  for (const item of input.toPushOrdered) {
    if (pushedIds.has(item.id) || input.isolatedIds.has(item.id)) {
      prefixLast = { updatedAt: item.updatedAt, id: item.id }
      continue
    }
    break
  }

  if (prefixLast == null) {
    return input.previous
  }
  if (input.previous && comparePushWatermarkCursor(prefixLast, input.previous) < 0) {
    return input.previous
  }
  return prefixLast
}
