/**
 * Recall / 倒排：把全部存活时间轴正文挂到 MemoryItem（WeakMap 覆盖，不改 clues.note 投影）。
 */

import { withAliveNoteBodies, type AliveNoteBody } from '@/core/memory/alive-note-bodies-override'
import type { MemoryItem } from '@/core/memory/memory-item'
import { isNoteEntryAlive } from '@/core/memory/note-entry'
import { normalizeBookmarkNoteUrlKey } from '@/core/memory/bookmark-note-url-key'
import { noteEntryRepository } from '@/infrastructure/indexeddb/note-entry-repository'

export type AliveNoteBodiesMaps = {
  byMemoryItemId: Map<string, AliveNoteBody[]>
  byUrlKey: Map<string, AliveNoteBody[]>
}

/** 一次拉全 owner 存活节点，按锚点分组正文。 */
export async function loadAliveNoteBodiesMaps(ownerId: string): Promise<AliveNoteBodiesMaps> {
  const rows = await noteEntryRepository.listByOwner(ownerId, { includeDeleted: false })
  const byMemoryItemId = new Map<string, AliveNoteBody[]>()
  const byUrlKey = new Map<string, AliveNoteBody[]>()
  for (const row of rows) {
    if (!isNoteEntryAlive(row)) continue
    const body = row.body?.trim()
    if (!body) continue
    const entry: AliveNoteBody = { body, createdAt: row.createdAt }
    if (row.anchorKind === 'memory_item' && row.memoryItemId) {
      const list = byMemoryItemId.get(row.memoryItemId) ?? []
      list.push(entry)
      byMemoryItemId.set(row.memoryItemId, list)
      continue
    }
    if (row.anchorKind === 'bookmark_url' && row.urlKey) {
      const list = byUrlKey.get(row.urlKey) ?? []
      list.push(entry)
      byUrlKey.set(row.urlKey, list)
    }
  }
  return { byMemoryItemId, byUrlKey }
}

/** 解析条目对应的存活附注列表（无则空数组）。 */
export function resolveAliveNoteBodiesForItem(
  item: MemoryItem,
  maps: AliveNoteBodiesMaps
): AliveNoteBody[] {
  if (item.type === 'text_excerpt') {
    return maps.byMemoryItemId.get(item.id) ?? []
  }
  if (item.type === 'bookmark') {
    const { urlKey } = normalizeBookmarkNoteUrlKey(item.payload.url)
    return maps.byUrlKey.get(urlKey) ?? []
  }
  return []
}

/** 批量挂载；无节点时原样返回。 */
export function attachAliveNoteBodiesToItems(
  items: readonly MemoryItem[],
  maps: AliveNoteBodiesMaps
): MemoryItem[] {
  return items.map(item => {
    const bodies = resolveAliveNoteBodiesForItem(item, maps)
    if (bodies.length === 0) {
      return item
    }
    return withAliveNoteBodies(item, bodies)
  })
}
