/**
 * 防复活账本（purged_tombstones）数据访问。
 * 墓碑物理回收时写入 (owner_id, item_id, deleted_at) 长期保留；
 * push/replace/merge 入口查账本：
 * - 命中且 updatedAt <= deleted_at → 拒绝写入并明示计数（防离线久设备复活）
 * - 命中且 updatedAt > deleted_at → 合法重建，放行并清账本行
 */

import type { SupabaseClient } from '@supabase/supabase-js'

import { MEMORY_SYNC_IN_FILTER_BATCH_SIZE } from '../schemas/memory-item'
import { error as logErrorMessage } from '../utils/logger'

export interface PurgedTombstoneRow {
  owner_id: string
  item_id: string
  deleted_at: string
}

type PurgedTombstoneClient = Pick<SupabaseClient, 'from'>

/** 各类同步资源在 purged_tombstones 中的 item_id 命名空间（避免跨表键碰撞）。 */
export function purgedKeyForMemoryItem(itemId: string): string {
  return itemId
}

export function purgedKeyForPreference(ownerId: string): string {
  return `pref:${ownerId}`
}

export function purgedKeyForBookmarkNote(urlKey: string): string {
  return `bookmark_note:${urlKey}`
}

export function purgedKeyForNoteEntry(entryId: string): string {
  return `note_entry:${entryId}`
}

export function purgedKeyForMediaRef(memoryItemId: string, sha256: string): string {
  return `media_ref:${memoryItemId}:${sha256}`
}

function toIsoMs(value: string): number {
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : Number.NaN
}

/** 分批（≤200）写入防复活账本。 */
export async function recordPurgedTombstones(
  client: PurgedTombstoneClient,
  entries: readonly PurgedTombstoneRow[]
): Promise<number> {
  if (entries.length === 0) {
    return 0
  }

  // 同批去重：同 (owner_id, item_id) 取较新 deleted_at
  const deduped = new Map<string, PurgedTombstoneRow>()
  for (const entry of entries) {
    const key = `${entry.owner_id}\u0000${entry.item_id}`
    const prev = deduped.get(key)
    if (!prev || toIsoMs(entry.deleted_at) > toIsoMs(prev.deleted_at)) {
      deduped.set(key, entry)
    }
  }
  const list = [...deduped.values()]

  let recorded = 0
  for (let i = 0; i < list.length; i += MEMORY_SYNC_IN_FILTER_BATCH_SIZE) {
    const batch = list.slice(i, i + MEMORY_SYNC_IN_FILTER_BATCH_SIZE)
    const { error } = await client
      .from('purged_tombstones')
      .upsert(batch, { onConflict: 'owner_id,item_id' })
    if (error) {
      logErrorMessage('[PurgedTombstones] 写入防复活账本失败', {
        detail: error.message,
        batchSize: batch.length,
        offset: i
      })
      throw new Error('purged_tombstones_write_failed')
    }
    recorded += batch.length
  }

  return recorded
}

export interface PurgedTombstoneCheckResult {
  /** 命中账本且 updatedAt <= deleted_at：必须拒绝写入的 item_id 集合 */
  rejectedIds: Set<string>
  /** 命中账本且 updatedAt > deleted_at：合法重建，写入成功后应清账本行 */
  recreatedIds: string[]
}

/**
 * 批量校验待写入条目是否命中防复活账本（分批 ≤200 查询）。
 */
export async function checkPurgedTombstones(
  client: PurgedTombstoneClient,
  ownerId: string,
  items: readonly { itemId: string; updatedAt: string }[]
): Promise<PurgedTombstoneCheckResult> {
  const rejectedIds = new Set<string>()
  const recreatedSet = new Set<string>()

  if (items.length === 0) {
    return { rejectedIds, recreatedIds: [] }
  }

  const uniqueItemIds = [...new Set(items.map(item => item.itemId))]
  const purgedById = new Map<string, string>()

  for (let i = 0; i < uniqueItemIds.length; i += MEMORY_SYNC_IN_FILTER_BATCH_SIZE) {
    const batch = uniqueItemIds.slice(i, i + MEMORY_SYNC_IN_FILTER_BATCH_SIZE)
    const { data, error } = await client
      .from('purged_tombstones')
      .select('item_id, deleted_at')
      .eq('owner_id', ownerId)
      .in('item_id', batch)

    if (error) {
      logErrorMessage('[PurgedTombstones] 查询防复活账本失败', {
        detail: error.message,
        ownerId,
        batchSize: batch.length,
        offset: i
      })
      throw new Error('purged_tombstones_read_failed')
    }

    for (const row of (data as Array<{ item_id: string; deleted_at: string }> | null) ?? []) {
      if (row && typeof row.item_id === 'string' && typeof row.deleted_at === 'string') {
        purgedById.set(row.item_id, row.deleted_at)
      }
    }
  }

  for (const item of items) {
    const deletedAt = purgedById.get(item.itemId)
    if (!deletedAt) {
      continue
    }
    const incomingMs = toIsoMs(item.updatedAt)
    const deletedMs = toIsoMs(deletedAt)
    if (!Number.isFinite(incomingMs) || !Number.isFinite(deletedMs)) {
      rejectedIds.add(item.itemId)
      continue
    }
    if (incomingMs <= deletedMs) {
      rejectedIds.add(item.itemId)
    } else {
      recreatedSet.add(item.itemId)
    }
  }

  return {
    rejectedIds,
    recreatedIds: [...recreatedSet]
  }
}

/** 分批（≤200）删除合法重建对应的防复活账本行。 */
export async function deletePurgedTombstones(
  client: PurgedTombstoneClient,
  ownerId: string,
  itemIds: readonly string[]
): Promise<number> {
  const uniqueIds = [...new Set(itemIds)]
  if (uniqueIds.length === 0) {
    return 0
  }

  let deleted = 0
  for (let i = 0; i < uniqueIds.length; i += MEMORY_SYNC_IN_FILTER_BATCH_SIZE) {
    const batch = uniqueIds.slice(i, i + MEMORY_SYNC_IN_FILTER_BATCH_SIZE)
    const { error } = await client
      .from('purged_tombstones')
      .delete()
      .eq('owner_id', ownerId)
      .in('item_id', batch)

    if (error) {
      logErrorMessage('[PurgedTombstones] 清理合法重建账本行失败', {
        detail: error.message,
        ownerId,
        batchSize: batch.length,
        offset: i
      })
      throw new Error('purged_tombstones_delete_failed')
    }
    deleted += batch.length
  }

  return deleted
}
