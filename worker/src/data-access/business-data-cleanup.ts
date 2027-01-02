import type { SupabaseClient } from '@supabase/supabase-js'

import {
  purgedKeyForBookmarkNote,
  purgedKeyForMediaRef,
  purgedKeyForMemoryItem,
  purgedKeyForNoteEntry,
  purgedKeyForPreference,
  recordPurgedTombstones,
  type PurgedTombstoneRow
} from './purged-tombstones'
import {
  isOwnerTombstoneConfirmedByDevices,
  listSyncDevicesForOwner,
  type SyncDeviceRow
} from './sync-devices'
import { createSupabaseClient } from './supabase'
import type { Env } from '../types/env'
import { error as logErrorMessage, info } from '../utils/logger'

type CleanupClient = Pick<SupabaseClient, 'from'>

export type CleanupRetentionConfig = {
  backupKeepPerOwner: number
  softDeleteRetentionDays: number
  tombstoneRetentionDays: number
}

export type CleanupRunResult = {
  deletedBackupRows: number
  deletedPaymentRecordRows: number
  deletedSubscriptionRows: number
  deletedMemoryTombstones: number
  deletedAssetTombstones: number
  deletedMediaTombstones: number
  recordedPurgedTombstones: number
}

type BackupRowMeta = {
  id: string
  owner_id: string
  created_at: string
}

const DEFAULT_BACKUP_KEEP_PER_OWNER = 5
const DEFAULT_SOFT_DELETE_RETENTION_DAYS = 180
const DEFAULT_TOMBSTONE_RETENTION_DAYS = 90
const BACKUP_PAGE_SIZE = 1000
/** 与 MEMORY_SYNC_IN_FILTER_BATCH_SIZE 对齐：避 PostgREST `.in` header 上限。 */
export const DELETE_BATCH_SIZE = 200

function requireClient(env: Env): CleanupClient {
  const client = createSupabaseClient(env)
  if (!client) {
    throw new Error('supabase_not_configured')
  }
  return client
}

function parsePositiveInteger(
  rawValue: string | undefined,
  fallback: number,
  fieldName: string
): number {
  if (!rawValue) {
    return fallback
  }
  const parsed = Number.parseInt(rawValue, 10)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`invalid_cleanup_config:${fieldName}`)
  }
  return parsed
}

/** 从环境变量读取清理保留策略。 */
export function resolveCleanupRetentionConfig(env: Env): CleanupRetentionConfig {
  return {
    backupKeepPerOwner: parsePositiveInteger(
      env.CLEANUP_MEMORY_SYNC_BACKUPS_KEEP,
      DEFAULT_BACKUP_KEEP_PER_OWNER,
      'CLEANUP_MEMORY_SYNC_BACKUPS_KEEP'
    ),
    softDeleteRetentionDays: parsePositiveInteger(
      env.CLEANUP_SOFT_DELETE_RETENTION_DAYS,
      DEFAULT_SOFT_DELETE_RETENTION_DAYS,
      'CLEANUP_SOFT_DELETE_RETENTION_DAYS'
    ),
    tombstoneRetentionDays: parsePositiveInteger(
      env.CLEANUP_TOMBSTONE_RETENTION_DAYS,
      DEFAULT_TOMBSTONE_RETENTION_DAYS,
      'CLEANUP_TOMBSTONE_RETENTION_DAYS'
    )
  }
}

async function deleteIdsInBatches(
  table: string,
  ids: string[],
  client: CleanupClient,
  idColumn = 'id'
): Promise<number> {
  let deleted = 0
  for (let index = 0; index < ids.length; index += DELETE_BATCH_SIZE) {
    const batch = ids.slice(index, index + DELETE_BATCH_SIZE)
    const { error } = await client.from(table).delete().in(idColumn, batch)
    if (error) {
      logErrorMessage('[Cleanup] 批量删除失败', {
        table,
        detail: error.message,
        batchSize: batch.length,
        offset: index
      })
      throw new Error('business_cleanup_failed')
    }
    deleted += batch.length
  }
  return deleted
}

async function deleteOwnerScopedColumnInBatches(
  table: string,
  ownerId: string,
  column: string,
  values: string[],
  client: CleanupClient
): Promise<number> {
  let deleted = 0
  for (let index = 0; index < values.length; index += DELETE_BATCH_SIZE) {
    const batch = values.slice(index, index + DELETE_BATCH_SIZE)
    const { error } = await client.from(table).delete().eq('owner_id', ownerId).in(column, batch)
    if (error) {
      logErrorMessage('[Cleanup] 按 owner 批量删除失败', {
        table,
        ownerId,
        detail: error.message,
        batchSize: batch.length,
        offset: index
      })
      throw new Error('business_cleanup_failed')
    }
    deleted += batch.length
  }
  return deleted
}

/** 备份表按 owner 仅保留最近 N 条。 */
export async function pruneMemorySyncBackups(
  client: CleanupClient,
  keepPerOwner: number
): Promise<number> {
  const deleteIds: string[] = []
  const seenPerOwner = new Map<string, number>()
  let page = 0

  while (true) {
    const from = page * BACKUP_PAGE_SIZE
    const to = from + BACKUP_PAGE_SIZE - 1
    const { data, error } = await client
      .from('memory_sync_backups')
      .select('id, owner_id, created_at')
      .order('owner_id', { ascending: true })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to)

    if (error) {
      logErrorMessage('[Cleanup] 读取备份元数据失败', {
        detail: error.message,
        from,
        to
      })
      throw new Error('business_cleanup_failed')
    }

    const rows = (data ?? []) as BackupRowMeta[]
    if (rows.length === 0) {
      break
    }

    for (const row of rows) {
      const seen = seenPerOwner.get(row.owner_id) ?? 0
      if (seen >= keepPerOwner) {
        deleteIds.push(row.id)
        continue
      }
      seenPerOwner.set(row.owner_id, seen + 1)
    }

    if (rows.length < BACKUP_PAGE_SIZE) {
      break
    }
    page += 1
  }

  if (deleteIds.length === 0) {
    return 0
  }
  return deleteIdsInBatches('memory_sync_backups', deleteIds, client)
}

/** 清理 payment_records 软删历史。 */
export async function pruneSoftDeletedPaymentRecords(
  client: CleanupClient,
  retentionDays: number
): Promise<number> {
  const threshold = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString()
  const { data, error } = await client
    .from('payment_records')
    .delete()
    .not('deleted_at', 'is', null)
    .lt('deleted_at', threshold)
    .select('id')

  if (error) {
    logErrorMessage('[Cleanup] 清理 payment_records 失败', {
      detail: error.message,
      threshold
    })
    throw new Error('business_cleanup_failed')
  }

  return Array.isArray(data) ? data.length : 0
}

/** 清理 subscriptions 软删历史。 */
export async function pruneSoftDeletedSubscriptions(
  client: CleanupClient,
  retentionDays: number
): Promise<number> {
  const threshold = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString()
  const { data, error } = await client
    .from('subscriptions')
    .delete()
    .not('deleted_at', 'is', null)
    .lt('deleted_at', threshold)
    .select('id')

  if (error) {
    logErrorMessage('[Cleanup] 清理 subscriptions 失败', {
      detail: error.message,
      threshold
    })
    throw new Error('business_cleanup_failed')
  }

  return Array.isArray(data) ? data.length : 0
}

type OwnerDevicesCache = Map<string, SyncDeviceRow[]>

async function getOwnerDevicesCached(
  client: CleanupClient,
  ownerId: string,
  cache: OwnerDevicesCache
): Promise<SyncDeviceRow[]> {
  const hit = cache.get(ownerId)
  if (hit) return hit
  const devices = await listSyncDevicesForOwner(client, ownerId)
  cache.set(ownerId, devices)
  return devices
}

export type TombstonePruneStats = {
  deletedRows: number
  recordedPurged: number
}

/**
 * 回收 memory_items 超期且全部活跃设备已确认的墓碑。
 * 先写 purged_tombstones 防复活账本，再按 ≤200 分批物理删。
 */
export async function pruneSoftDeletedMemoryItems(
  client: CleanupClient,
  retentionDays: number,
  options: { nowMs?: number; deviceCache?: OwnerDevicesCache } = {}
): Promise<TombstonePruneStats> {
  const nowMs = options.nowMs ?? Date.now()
  const thresholdIso = new Date(nowMs - retentionDays * 24 * 60 * 60 * 1000).toISOString()
  const deviceCache = options.deviceCache ?? new Map<string, SyncDeviceRow[]>()

  const { data, error } = await client
    .from('memory_items')
    .select('id, owner_id, deleted_at')
    .not('deleted_at', 'is', null)
    .lt('deleted_at', thresholdIso)

  if (error) {
    logErrorMessage('[Cleanup] 扫描 memory_items 墓碑失败', {
      detail: error.message,
      thresholdIso
    })
    throw new Error('business_cleanup_failed')
  }

  const candidates = (data ?? []) as Array<{ id: string; owner_id: string; deleted_at: string }>
  const confirmedIds: string[] = []
  const ledgerRows: PurgedTombstoneRow[] = []

  for (const row of candidates) {
    if (!row.deleted_at) continue
    const devices = await getOwnerDevicesCached(client, row.owner_id, deviceCache)
    if (!isOwnerTombstoneConfirmedByDevices(devices, row.deleted_at, thresholdIso)) {
      continue
    }
    confirmedIds.push(row.id)
    ledgerRows.push({
      owner_id: row.owner_id,
      item_id: purgedKeyForMemoryItem(row.id),
      deleted_at: row.deleted_at
    })
  }

  if (confirmedIds.length === 0) {
    return { deletedRows: 0, recordedPurged: 0 }
  }

  const recordedPurged = await recordPurgedTombstones(client, ledgerRows)
  const deletedRows = await deleteIdsInBatches('memory_items', confirmedIds, client, 'id')
  return { deletedRows, recordedPurged }
}

/**
 * 回收 sync-assets 三表（user_preferences / bookmark_notes / user_note_entries）超期且已确认墓碑。
 */
export async function pruneSoftDeletedSyncAssets(
  client: CleanupClient,
  retentionDays: number,
  options: { nowMs?: number; deviceCache?: OwnerDevicesCache } = {}
): Promise<TombstonePruneStats> {
  const nowMs = options.nowMs ?? Date.now()
  const thresholdIso = new Date(nowMs - retentionDays * 24 * 60 * 60 * 1000).toISOString()
  const deviceCache = options.deviceCache ?? new Map<string, SyncDeviceRow[]>()

  let deletedRows = 0
  let recordedPurged = 0

  // 1. user_preferences（主键 owner_id）
  {
    const { data, error } = await client
      .from('user_preferences')
      .select('owner_id, deleted_at')
      .not('deleted_at', 'is', null)
      .lt('deleted_at', thresholdIso)
    if (error) {
      logErrorMessage('[Cleanup] 扫描 user_preferences 墓碑失败', {
        detail: error.message,
        thresholdIso
      })
      throw new Error('business_cleanup_failed')
    }
    const rows = (data ?? []) as Array<{ owner_id: string; deleted_at: string }>
    const ownerIds: string[] = []
    const ledgerRows: PurgedTombstoneRow[] = []
    for (const row of rows) {
      if (!row.deleted_at) continue
      const devices = await getOwnerDevicesCached(client, row.owner_id, deviceCache)
      if (!isOwnerTombstoneConfirmedByDevices(devices, row.deleted_at, thresholdIso)) continue
      ownerIds.push(row.owner_id)
      ledgerRows.push({
        owner_id: row.owner_id,
        item_id: purgedKeyForPreference(row.owner_id),
        deleted_at: row.deleted_at
      })
    }
    if (ownerIds.length > 0) {
      recordedPurged += await recordPurgedTombstones(client, ledgerRows)
      deletedRows += await deleteIdsInBatches('user_preferences', ownerIds, client, 'owner_id')
    }
  }

  // 2. bookmark_notes（复合主键 owner_id, url_key）
  {
    const { data, error } = await client
      .from('bookmark_notes')
      .select('owner_id, url_key, deleted_at')
      .not('deleted_at', 'is', null)
      .lt('deleted_at', thresholdIso)
    if (error) {
      logErrorMessage('[Cleanup] 扫描 bookmark_notes 墓碑失败', {
        detail: error.message,
        thresholdIso
      })
      throw new Error('business_cleanup_failed')
    }
    const rows = (data ?? []) as Array<{ owner_id: string; url_key: string; deleted_at: string }>
    const byOwner = new Map<string, string[]>()
    const ledgerRows: PurgedTombstoneRow[] = []
    for (const row of rows) {
      if (!row.deleted_at) continue
      const devices = await getOwnerDevicesCached(client, row.owner_id, deviceCache)
      if (!isOwnerTombstoneConfirmedByDevices(devices, row.deleted_at, thresholdIso)) continue
      const list = byOwner.get(row.owner_id) ?? []
      list.push(row.url_key)
      byOwner.set(row.owner_id, list)
      ledgerRows.push({
        owner_id: row.owner_id,
        item_id: purgedKeyForBookmarkNote(row.url_key),
        deleted_at: row.deleted_at
      })
    }
    if (ledgerRows.length > 0) {
      recordedPurged += await recordPurgedTombstones(client, ledgerRows)
      for (const [ownerId, urlKeys] of byOwner) {
        deletedRows += await deleteOwnerScopedColumnInBatches(
          'bookmark_notes',
          ownerId,
          'url_key',
          urlKeys,
          client
        )
      }
    }
  }

  // 3. user_note_entries（主键 id）
  {
    const { data, error } = await client
      .from('user_note_entries')
      .select('id, owner_id, deleted_at')
      .not('deleted_at', 'is', null)
      .lt('deleted_at', thresholdIso)
    if (error) {
      logErrorMessage('[Cleanup] 扫描 user_note_entries 墓碑失败', {
        detail: error.message,
        thresholdIso
      })
      throw new Error('business_cleanup_failed')
    }
    const rows = (data ?? []) as Array<{ id: string; owner_id: string; deleted_at: string }>
    const ids: string[] = []
    const ledgerRows: PurgedTombstoneRow[] = []
    for (const row of rows) {
      if (!row.deleted_at) continue
      const devices = await getOwnerDevicesCached(client, row.owner_id, deviceCache)
      if (!isOwnerTombstoneConfirmedByDevices(devices, row.deleted_at, thresholdIso)) continue
      ids.push(row.id)
      ledgerRows.push({
        owner_id: row.owner_id,
        item_id: purgedKeyForNoteEntry(row.id),
        deleted_at: row.deleted_at
      })
    }
    if (ids.length > 0) {
      recordedPurged += await recordPurgedTombstones(client, ledgerRows)
      deletedRows += await deleteIdsInBatches('user_note_entries', ids, client, 'id')
    }
  }

  return { deletedRows, recordedPurged }
}

/**
 * 回收 sync-media（user_media_refs / user_media_blobs）超期且已确认墓碑。
 */
export async function pruneSoftDeletedSyncMedia(
  client: CleanupClient,
  retentionDays: number,
  options: { nowMs?: number; deviceCache?: OwnerDevicesCache } = {}
): Promise<TombstonePruneStats> {
  const nowMs = options.nowMs ?? Date.now()
  const thresholdIso = new Date(nowMs - retentionDays * 24 * 60 * 60 * 1000).toISOString()
  const deviceCache = options.deviceCache ?? new Map<string, SyncDeviceRow[]>()

  let deletedRows = 0
  let recordedPurged = 0

  // 1. user_media_refs（复合主键 owner_id, memory_item_id, sha256）
  {
    const { data, error } = await client
      .from('user_media_refs')
      .select('owner_id, memory_item_id, sha256, deleted_at')
      .not('deleted_at', 'is', null)
      .lt('deleted_at', thresholdIso)
    if (error) {
      logErrorMessage('[Cleanup] 扫描 user_media_refs 墓碑失败', {
        detail: error.message,
        thresholdIso
      })
      throw new Error('business_cleanup_failed')
    }
    const rows = (data ?? []) as Array<{
      owner_id: string
      memory_item_id: string
      sha256: string
      deleted_at: string
    }>
    const confirmed: typeof rows = []
    const ledgerRows: PurgedTombstoneRow[] = []
    for (const row of rows) {
      if (!row.deleted_at) continue
      const devices = await getOwnerDevicesCached(client, row.owner_id, deviceCache)
      if (!isOwnerTombstoneConfirmedByDevices(devices, row.deleted_at, thresholdIso)) continue
      confirmed.push(row)
      ledgerRows.push({
        owner_id: row.owner_id,
        item_id: purgedKeyForMediaRef(row.memory_item_id, row.sha256),
        deleted_at: row.deleted_at
      })
    }
    if (confirmed.length > 0) {
      recordedPurged += await recordPurgedTombstones(client, ledgerRows)
      // 按 (owner_id, memory_item_id) 分组，每组内按 ≤200 批删 sha256
      const byOwnerItem = new Map<string, { ownerId: string; itemId: string; shas: string[] }>()
      for (const row of confirmed) {
        const key = `${row.owner_id}\u0000${row.memory_item_id}`
        const group = byOwnerItem.get(key) ?? {
          ownerId: row.owner_id,
          itemId: row.memory_item_id,
          shas: []
        }
        group.shas.push(row.sha256)
        byOwnerItem.set(key, group)
      }
      for (const group of byOwnerItem.values()) {
        for (let i = 0; i < group.shas.length; i += DELETE_BATCH_SIZE) {
          const batch = group.shas.slice(i, i + DELETE_BATCH_SIZE)
          const { error: delError } = await client
            .from('user_media_refs')
            .delete()
            .eq('owner_id', group.ownerId)
            .eq('memory_item_id', group.itemId)
            .in('sha256', batch)
          if (delError) {
            logErrorMessage('[Cleanup] 删除 user_media_refs 墓碑失败', {
              detail: delError.message,
              ownerId: group.ownerId,
              memoryItemId: group.itemId,
              batchSize: batch.length
            })
            throw new Error('business_cleanup_failed')
          }
          deletedRows += batch.length
        }
      }
    }
  }

  // 2. user_media_blobs（state='tombstoned' 且 tombstoned_at < threshold）
  {
    const { data, error } = await client
      .from('user_media_blobs')
      .select('owner_id, sha256, variant, tombstoned_at')
      .eq('state', 'tombstoned')
      .not('tombstoned_at', 'is', null)
      .lt('tombstoned_at', thresholdIso)
    if (error) {
      logErrorMessage('[Cleanup] 扫描 user_media_blobs 墓碑失败', {
        detail: error.message,
        thresholdIso
      })
      throw new Error('business_cleanup_failed')
    }
    const rows = (data ?? []) as Array<{
      owner_id: string
      sha256: string
      variant: string
      tombstoned_at: string
    }>
    const byOwnerVariant = new Map<string, { ownerId: string; variant: string; shas: string[] }>()
    for (const row of rows) {
      if (!row.tombstoned_at) continue
      const devices = await getOwnerDevicesCached(client, row.owner_id, deviceCache)
      if (!isOwnerTombstoneConfirmedByDevices(devices, row.tombstoned_at, thresholdIso)) continue
      const key = `${row.owner_id}\u0000${row.variant}`
      const group = byOwnerVariant.get(key) ?? {
        ownerId: row.owner_id,
        variant: row.variant,
        shas: []
      }
      group.shas.push(row.sha256)
      byOwnerVariant.set(key, group)
    }
    for (const group of byOwnerVariant.values()) {
      for (let i = 0; i < group.shas.length; i += DELETE_BATCH_SIZE) {
        const batch = group.shas.slice(i, i + DELETE_BATCH_SIZE)
        const { error: delError } = await client
          .from('user_media_blobs')
          .delete()
          .eq('owner_id', group.ownerId)
          .eq('variant', group.variant)
          .eq('state', 'tombstoned')
          .in('sha256', batch)
        if (delError) {
          logErrorMessage('[Cleanup] 删除 user_media_blobs 墓碑失败', {
            detail: delError.message,
            ownerId: group.ownerId,
            variant: group.variant,
            batchSize: batch.length
          })
          throw new Error('business_cleanup_failed')
        }
        deletedRows += batch.length
      }
    }
  }

  return { deletedRows, recordedPurged }
}

/** 执行一次业务冗余数据清理。 */
export async function runBusinessDataCleanup(env: Env): Promise<CleanupRunResult> {
  const client = requireClient(env)
  const config = resolveCleanupRetentionConfig(env)
  const nowMs = Date.now()
  const deviceCache: OwnerDevicesCache = new Map()

  info('[Cleanup] 业务数据定时清理开始', {
    backupKeepPerOwner: config.backupKeepPerOwner,
    softDeleteRetentionDays: config.softDeleteRetentionDays,
    tombstoneRetentionDays: config.tombstoneRetentionDays
  })

  const deletedBackupRows = await pruneMemorySyncBackups(client, config.backupKeepPerOwner)
  const deletedPaymentRecordRows = await pruneSoftDeletedPaymentRecords(
    client,
    config.softDeleteRetentionDays
  )
  const deletedSubscriptionRows = await pruneSoftDeletedSubscriptions(
    client,
    config.softDeleteRetentionDays
  )

  const memoryStats = await pruneSoftDeletedMemoryItems(client, config.tombstoneRetentionDays, {
    nowMs,
    deviceCache
  })
  const assetStats = await pruneSoftDeletedSyncAssets(client, config.tombstoneRetentionDays, {
    nowMs,
    deviceCache
  })
  const mediaStats = await pruneSoftDeletedSyncMedia(client, config.tombstoneRetentionDays, {
    nowMs,
    deviceCache
  })

  const result: CleanupRunResult = {
    deletedBackupRows,
    deletedPaymentRecordRows,
    deletedSubscriptionRows,
    deletedMemoryTombstones: memoryStats.deletedRows,
    deletedAssetTombstones: assetStats.deletedRows,
    deletedMediaTombstones: mediaStats.deletedRows,
    recordedPurgedTombstones:
      memoryStats.recordedPurged + assetStats.recordedPurged + mediaStats.recordedPurged
  }

  info('[Cleanup] 业务数据定时清理完成', result)
  return result
}
