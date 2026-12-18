/**
 * Recall / Vault / 倒排共用：条目上的存活时间轴正文覆盖。
 * 与 clues.note 投影分离；有覆盖时消费方不得再叠投影，避免同一证据双计。
 */

import type { MemoryItem } from '@/core/memory/memory-item'

/** 存活节点正文 + 创建时间（归因用；命中历史节点时带日期）。 */
export type AliveNoteBody = {
  body: string
  createdAt: string
}

const noteBodiesOverrideByItem = new WeakMap<MemoryItem, readonly AliveNoteBody[]>()

/** 为条目挂上全部存活附注正文（浅拷贝；不改持久化投影）。 */
export function withAliveNoteBodies(
  item: MemoryItem,
  noteBodies: readonly AliveNoteBody[]
): MemoryItem {
  const next: MemoryItem = { ...item, clues: { ...item.clues } }
  noteBodiesOverrideByItem.set(next, noteBodies)
  return next
}

/** 读取条目上的时间轴覆盖；无则 null。 */
export function getAliveNoteBodiesOverride(item: MemoryItem): readonly AliveNoteBody[] | null {
  return noteBodiesOverrideByItem.get(item) ?? null
}
