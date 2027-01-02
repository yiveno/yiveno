/**
 * 云端媒体 refs + blob 账本（ADR-035 · E1）。
 */

import type { SupabaseClient } from '@supabase/supabase-js'

import { createSupabaseClient } from './supabase'
import {
  checkPurgedTombstones,
  deletePurgedTombstones,
  purgedKeyForMediaRef
} from './purged-tombstones'
import type { MediaBlobStateSchema } from '../schemas/sync-media'
import {
  MEDIA_CLOUD_QUOTA_BYTES,
  MEDIA_ORIG_MAX_BYTES,
  MEDIA_PENDING_UPLOAD_TTL_MS,
  MEDIA_REFS_PULL_MAX,
  MEDIA_WEB_MAX_BYTES,
  type MediaBlobVariant,
  type UserMediaRefAsset
} from '../schemas/sync-media'
import { MEMORY_SYNC_IN_FILTER_BATCH_SIZE, MEMORY_SYNC_PAGE_SIZE } from '../schemas/memory-item'
import type { Env } from '../types/env'
import { error as logErrorMessage, info } from '../utils/logger'

export interface UserMediaRefRow {
  owner_id: string
  memory_item_id: string
  sha256: string
  source_url: string | null
  alt: string
  width: number
  height: number
  mime_type: string
  byte_size: number
  encoded_kind: string
  is_animated: boolean
  has_alpha: boolean
  original_byte_size: number
  original_mime_type: string
  deleted_at: string | null
  updated_at: string
}

export interface UserMediaBlobRow {
  owner_id: string
  sha256: string
  variant: MediaBlobVariant
  state: (typeof MediaBlobStateSchema)['_output']
  byte_size: number
  tombstoned_at: string | null
  pending_expires_at: string | null
  updated_at: string
}

export type MediaAssetStatusFields = {
  mediaUsedBytes: number
  mediaQuotaBytes: number
  mediaBlobCount: number
}

function requireClient(env: Env): SupabaseClient {
  const client = createSupabaseClient(env)
  if (!client) {
    throw new Error('supabase_not_configured')
  }
  return client
}

function toIsoDateTime(value: string): string {
  const ms = Date.parse(value)
  if (Number.isNaN(ms)) {
    throw new Error(`invalid_datetime:${value}`)
  }
  return new Date(ms).toISOString()
}

export function refToRow(item: UserMediaRefAsset): UserMediaRefRow {
  return {
    owner_id: item.ownerId,
    memory_item_id: item.memoryItemId,
    sha256: item.sha256,
    source_url: item.sourceUrl,
    alt: item.alt,
    width: item.width,
    height: item.height,
    mime_type: item.mimeType,
    byte_size: item.byteSize,
    encoded_kind: item.encodedKind,
    is_animated: item.isAnimated,
    has_alpha: item.hasAlpha,
    original_byte_size: item.originalByteSize,
    original_mime_type: item.originalMimeType,
    deleted_at: item.deletedAt ?? null,
    updated_at: item.updatedAt
  }
}

export function rowToRef(row: UserMediaRefRow): UserMediaRefAsset {
  return {
    ownerId: row.owner_id,
    memoryItemId: row.memory_item_id,
    sha256: row.sha256,
    sourceUrl: row.source_url,
    alt: row.alt,
    width: row.width,
    height: row.height,
    mimeType: row.mime_type,
    byteSize: row.byte_size,
    encodedKind: row.encoded_kind as UserMediaRefAsset['encodedKind'],
    isAnimated: row.is_animated,
    hasAlpha: row.has_alpha,
    originalByteSize: row.original_byte_size,
    originalMimeType: row.original_mime_type,
    updatedAt: toIsoDateTime(row.updated_at),
    ...(row.deleted_at != null ? { deletedAt: toIsoDateTime(row.deleted_at) } : {})
  }
}

/** 释放过期 pending 预占（quota 不计 tombstoned / 过期 pending）。 */
async function purgeExpiredPendingUploads(
  supabase: SupabaseClient,
  ownerId: string
): Promise<void> {
  const nowIso = new Date().toISOString()
  const { error } = await supabase
    .from('user_media_blobs')
    .delete()
    .eq('owner_id', ownerId)
    .eq('state', 'pending_upload')
    .lt('pending_expires_at', nowIso)
  if (error) {
    logErrorMessage('[SyncMedia] 清理过期 pending 失败', { detail: error.message, ownerId })
    throw new Error('media_quota_failed')
  }
}

/** 已提交 + 有效 pending 的字节总和。 */
export async function sumMediaQuotaBytes(
  supabase: SupabaseClient,
  ownerId: string
): Promise<number> {
  await purgeExpiredPendingUploads(supabase, ownerId)
  const nowIso = new Date().toISOString()
  const { data, error } = await supabase
    .from('user_media_blobs')
    .select('byte_size, state, pending_expires_at')
    .eq('owner_id', ownerId)
    .in('state', ['pending_upload', 'committed'])

  if (error) {
    logErrorMessage('[SyncMedia] 配额汇总失败', { detail: error.message, ownerId })
    throw new Error('media_quota_failed')
  }

  let total = 0
  for (const row of (data as Pick<
    UserMediaBlobRow,
    'byte_size' | 'state' | 'pending_expires_at'
  >[]) ?? []) {
    if (row.state === 'pending_upload') {
      if (row.pending_expires_at && row.pending_expires_at < nowIso) continue
    }
    total += row.byte_size
  }
  return total
}

export function assertMediaByteSizeLimit(variant: MediaBlobVariant, byteSize: number): void {
  const max = variant === 'web' ? MEDIA_WEB_MAX_BYTES : MEDIA_ORIG_MAX_BYTES
  if (byteSize <= 0 || byteSize > max) {
    throw new Error('media_byte_size_invalid')
  }
}

/** 预签名前预占配额（pending_upload + TTL）。 */
export async function reserveMediaUploadSlot(
  env: Env,
  ownerId: string,
  sha256: string,
  variant: MediaBlobVariant,
  byteSize: number
): Promise<void> {
  assertMediaByteSizeLimit(variant, byteSize)
  const supabase = requireClient(env)
  await purgeExpiredPendingUploads(supabase, ownerId)

  const now = Date.now()
  const updatedAt = new Date(now).toISOString()
  const pendingExpiresAt = new Date(now + MEDIA_PENDING_UPLOAD_TTL_MS).toISOString()

  const { data: existing, error: readError } = await supabase
    .from('user_media_blobs')
    .select('*')
    .eq('owner_id', ownerId)
    .eq('sha256', sha256)
    .eq('variant', variant)
    .maybeSingle()

  if (readError) {
    logErrorMessage('[SyncMedia] 读 blob 账本失败', { detail: readError.message, ownerId, sha256 })
    throw new Error('media_presign_failed')
  }

  const row = existing as UserMediaBlobRow | null
  if (row?.state === 'committed') {
    if (row.byte_size !== byteSize) {
      throw new Error('media_byte_size_mismatch')
    }
    return
  }

  const usedBefore = await sumMediaQuotaBytes(supabase, ownerId)
  const priorSize = row?.state === 'pending_upload' ? row.byte_size : 0
  const nextUsed = usedBefore - priorSize + byteSize
  if (nextUsed > MEDIA_CLOUD_QUOTA_BYTES) {
    throw new Error('media_quota_exceeded')
  }

  const upsertRow: UserMediaBlobRow = {
    owner_id: ownerId,
    sha256,
    variant,
    state: 'pending_upload',
    byte_size: byteSize,
    tombstoned_at: null,
    pending_expires_at: pendingExpiresAt,
    updated_at: updatedAt
  }

  const { error: upsertError } = await supabase
    .from('user_media_blobs')
    .upsert(upsertRow, { onConflict: 'owner_id,sha256,variant' })

  if (upsertError) {
    logErrorMessage('[SyncMedia] 预占 pending 失败', { detail: upsertError.message, ownerId })
    throw new Error('media_presign_failed')
  }
}

/** confirm：head 验盘后转 committed，清 pending_expires。 */
export async function commitMediaUpload(
  env: Env,
  ownerId: string,
  sha256: string,
  variant: MediaBlobVariant,
  actualByteSize: number
): Promise<void> {
  const supabase = requireClient(env)
  const updatedAt = new Date().toISOString()
  const { data: existing, error: readError } = await supabase
    .from('user_media_blobs')
    .select('*')
    .eq('owner_id', ownerId)
    .eq('sha256', sha256)
    .eq('variant', variant)
    .maybeSingle()

  if (readError || !existing) {
    throw new Error('media_confirm_not_found')
  }
  const row = existing as UserMediaBlobRow
  if (row.state === 'committed' && row.byte_size === actualByteSize) return
  if (row.byte_size !== actualByteSize) {
    throw new Error('media_byte_size_mismatch')
  }

  const { error } = await supabase
    .from('user_media_blobs')
    .update({
      state: 'committed',
      tombstoned_at: null,
      pending_expires_at: null,
      updated_at: updatedAt
    })
    .eq('owner_id', ownerId)
    .eq('sha256', sha256)
    .eq('variant', variant)

  if (error) {
    logErrorMessage('[SyncMedia] confirm 写 committed 失败', { detail: error.message, ownerId })
    throw new Error('media_confirm_failed')
  }
}

/** GET 签发前校验：须 committed 且属 owner。 */
export async function assertMediaBlobCommitted(
  env: Env,
  ownerId: string,
  sha256: string,
  variant: MediaBlobVariant
): Promise<void> {
  const supabase = requireClient(env)
  const { data, error } = await supabase
    .from('user_media_blobs')
    .select('state')
    .eq('owner_id', ownerId)
    .eq('sha256', sha256)
    .eq('variant', variant)
    .maybeSingle()
  if (error || !data) {
    throw new Error('media_object_not_found')
  }
  if ((data as { state: string }).state !== 'committed') {
    throw new Error('media_object_not_ready')
  }
}

/**
 * 按 sha256 重算 blob 墓碑：无 live ref → tombstoned；有 live ref 且已墓碑 → 复活 committed。
 * upsertMediaRefs 不调（push 不做无 GC 空转）；replace 墓碑 refs 后调用。
 */
async function recomputeBlobTombstonesForSha256(
  supabase: SupabaseClient,
  ownerId: string,
  sha256: string
): Promise<void> {
  const { count, error: countError } = await supabase
    .from('user_media_refs')
    .select('sha256', { count: 'exact', head: true })
    .eq('owner_id', ownerId)
    .eq('sha256', sha256)
    .is('deleted_at', null)

  if (countError) {
    logErrorMessage('[SyncMedia] 重算 blob 墓碑计 live ref 失败', {
      detail: countError.message,
      ownerId,
      sha256
    })
    throw new Error('media_ref_tombstone_failed')
  }

  const nowIso = new Date().toISOString()
  if ((count ?? 0) === 0) {
    const { error } = await supabase
      .from('user_media_blobs')
      .update({
        state: 'tombstoned',
        tombstoned_at: nowIso,
        pending_expires_at: null,
        updated_at: nowIso
      })
      .eq('owner_id', ownerId)
      .eq('sha256', sha256)
      .neq('state', 'tombstoned')
    if (error) {
      logErrorMessage('[SyncMedia] blob 转 tombstoned 失败', {
        detail: error.message,
        ownerId,
        sha256
      })
      throw new Error('media_ref_tombstone_failed')
    }
  } else {
    const { error } = await supabase
      .from('user_media_blobs')
      .update({
        state: 'committed',
        tombstoned_at: null,
        pending_expires_at: null,
        updated_at: nowIso
      })
      .eq('owner_id', ownerId)
      .eq('sha256', sha256)
      .eq('state', 'tombstoned')
    if (error) {
      logErrorMessage('[SyncMedia] blob 复活 committed 失败', {
        detail: error.message,
        ownerId,
        sha256
      })
      throw new Error('media_ref_revive_failed')
    }
  }
}

/** push refs：过防复活账本 + LWW；ref.deleted_at 保留，blob 账本不做无 GC 墓碑空转。 */
export async function upsertMediaRefs(
  env: Env,
  refs: UserMediaRefAsset[]
): Promise<{ written: number; rejectedPurgedCount: number; rejectedPurgedIds: string[] }> {
  if (refs.length === 0) return { written: 0, rejectedPurgedCount: 0, rejectedPurgedIds: [] }
  const supabase = requireClient(env)
  const ownerId = refs[0]!.ownerId

  const ledgerCheck = await checkPurgedTombstones(
    supabase,
    ownerId,
    refs.map(ref => ({
      itemId: purgedKeyForMediaRef(ref.memoryItemId, ref.sha256),
      updatedAt: ref.updatedAt
    }))
  )
  const rejectedPurgedIds = [...ledgerCheck.rejectedIds]
  const recreatedSet = new Set(ledgerCheck.recreatedIds)
  const clearedRecreated: string[] = []

  let written = 0
  for (const incoming of refs) {
    const key = purgedKeyForMediaRef(incoming.memoryItemId, incoming.sha256)
    if (ledgerCheck.rejectedIds.has(key)) {
      continue
    }

    const { data: existing, error: readError } = await supabase
      .from('user_media_refs')
      .select('updated_at')
      .eq('owner_id', incoming.ownerId)
      .eq('memory_item_id', incoming.memoryItemId)
      .eq('sha256', incoming.sha256)
      .maybeSingle()

    if (readError) {
      logErrorMessage('[SyncMedia] push 读 ref 失败', { detail: readError.message })
      throw new Error('media_ref_upsert_failed')
    }

    let accept = true
    if (existing && typeof (existing as { updated_at?: unknown }).updated_at === 'string') {
      try {
        const cloudUpdated = toIsoDateTime((existing as { updated_at: string }).updated_at)
        accept = incoming.updatedAt >= cloudUpdated
      } catch {
        accept = incoming.updatedAt >= (existing as { updated_at: string }).updated_at
      }
    }
    if (!accept) continue

    const { error } = await supabase
      .from('user_media_refs')
      .upsert(refToRow(incoming), { onConflict: 'owner_id,memory_item_id,sha256' })
    if (error) {
      logErrorMessage('[SyncMedia] push upsert ref 失败', { detail: error.message })
      throw new Error('media_ref_upsert_failed')
    }
    written += 1
    if (recreatedSet.has(key)) {
      clearedRecreated.push(key)
    }
  }

  if (clearedRecreated.length > 0) {
    await deletePurgedTombstones(supabase, ownerId, clearedRecreated)
  }

  info('[SyncMedia] push refs 完成', {
    ownerId,
    written,
    rejectedPurgedCount: rejectedPurgedIds.length
  })
  return {
    written,
    rejectedPurgedCount: rejectedPurgedIds.length,
    rejectedPurgedIds
  }
}

export async function pullMediaRefs(
  env: Env,
  ownerId: string,
  limit: number = MEDIA_REFS_PULL_MAX,
  options: { since?: string } = {}
): Promise<{ refs: UserMediaRefAsset[] }> {
  const supabase = requireClient(env)

  let countQuery = supabase
    .from('user_media_refs')
    .select('sha256', { count: 'exact', head: true })
    .eq('owner_id', ownerId)
  if (options.since) {
    countQuery = countQuery.gt('updated_at', options.since)
  }
  const { count: matchedCount, error: countError } = await countQuery
  if (countError) {
    logErrorMessage('[SyncMedia] pull refs 计数失败', { detail: countError.message, ownerId })
    throw new Error('media_ref_pull_failed')
  }

  const total = matchedCount ?? 0
  if (total > limit) {
    info('[SyncMedia] pull refs 超上限', { ownerId, matchedCount: total, limit })
    throw new Error('media_ref_pull_limit_exceeded')
  }
  if (total === 0) return { refs: [] }

  const rows: UserMediaRefRow[] = []
  for (let from = 0; from < total; from += MEMORY_SYNC_PAGE_SIZE) {
    const to = Math.min(from + MEMORY_SYNC_PAGE_SIZE, total) - 1
    let pageQuery = supabase
      .from('user_media_refs')
      .select('*')
      .eq('owner_id', ownerId)
      .order('updated_at', { ascending: false })
      .order('memory_item_id', { ascending: false })
      .range(from, to)
    if (options.since) {
      pageQuery = pageQuery.gt('updated_at', options.since)
    }
    const { data, error } = await pageQuery
    if (error) {
      throw new Error('media_ref_pull_failed')
    }
    rows.push(...((data as UserMediaRefRow[] | null) ?? []))
  }

  if (rows.length !== total) {
    throw new Error('media_ref_pull_count_mismatch')
  }
  return { refs: rows.map(rowToRef) }
}

/** replace 物理删条目后：该 item 下 refs 一律墓碑化（`.in` 按 ≤200 分批）。 */
export async function tombstoneMediaRefsForMemoryItems(
  env: Env,
  ownerId: string,
  memoryItemIds: string[]
): Promise<number> {
  if (memoryItemIds.length === 0) return 0
  const supabase = requireClient(env)
  const nowIso = new Date().toISOString()
  const shaSet = new Set<string>()
  let tombstoned = 0
  for (let i = 0; i < memoryItemIds.length; i += MEMORY_SYNC_IN_FILTER_BATCH_SIZE) {
    const slice = memoryItemIds.slice(i, i + MEMORY_SYNC_IN_FILTER_BATCH_SIZE)
    const { data, error } = await supabase
      .from('user_media_refs')
      .update({ deleted_at: nowIso, updated_at: nowIso })
      .eq('owner_id', ownerId)
      .in('memory_item_id', slice)
      .is('deleted_at', null)
      .select('sha256')

    if (error) {
      logErrorMessage('[SyncMedia] replace 墓碑 refs 失败', {
        detail: error.message,
        ownerId,
        count: slice.length,
        offset: i
      })
      throw new Error('media_ref_tombstone_failed')
    }
    for (const row of (data as { sha256: string }[] | null) ?? []) {
      shaSet.add(row.sha256)
    }
    tombstoned += data?.length ?? 0
  }

  for (const sha256 of shaSet) {
    await recomputeBlobTombstonesForSha256(supabase, ownerId, sha256)
  }
  return tombstoned
}

export async function getMediaAssetStatusFields(
  env: Env,
  ownerId: string
): Promise<MediaAssetStatusFields> {
  const supabase = requireClient(env)
  await purgeExpiredPendingUploads(supabase, ownerId)

  const usedBytes = await sumMediaQuotaBytes(supabase, ownerId)

  const { count, error: countError } = await supabase
    .from('user_media_blobs')
    .select('sha256', { count: 'exact', head: true })
    .eq('owner_id', ownerId)
    .eq('state', 'committed')

  if (countError) {
    logErrorMessage('[SyncMedia] status blob 计数失败', { detail: countError.message, ownerId })
    throw new Error('media_status_failed')
  }

  return {
    mediaUsedBytes: usedBytes,
    mediaQuotaBytes: MEDIA_CLOUD_QUOTA_BYTES,
    mediaBlobCount: count ?? 0
  }
}

export async function deleteAllMediaDataForOwner(
  env: Env,
  ownerId: string
): Promise<{ deletedRefs: number; deletedBlobs: number; deletedMeta: number }> {
  const supabase = requireClient(env)

  const { count: refCount, error: refCountError } = await supabase
    .from('user_media_refs')
    .select('sha256', { count: 'exact', head: true })
    .eq('owner_id', ownerId)
  if (refCountError) throw new Error('memory_delete_failed')

  const { count: blobCount, error: blobCountError } = await supabase
    .from('user_media_blobs')
    .select('sha256', { count: 'exact', head: true })
    .eq('owner_id', ownerId)
  if (blobCountError) throw new Error('memory_delete_failed')

  const { error: delRefs } = await supabase.from('user_media_refs').delete().eq('owner_id', ownerId)
  if (delRefs) throw new Error('memory_delete_failed')

  const { error: delBlobs } = await supabase
    .from('user_media_blobs')
    .delete()
    .eq('owner_id', ownerId)
  if (delBlobs) throw new Error('memory_delete_failed')

  const { count: metaCount, error: metaCountError } = await supabase
    .from('user_media_storage_meta')
    .select('owner_id', { count: 'exact', head: true })
    .eq('owner_id', ownerId)
  if (metaCountError) throw new Error('memory_delete_failed')

  const { error: delMeta } = await supabase
    .from('user_media_storage_meta')
    .delete()
    .eq('owner_id', ownerId)
  if (delMeta) throw new Error('memory_delete_failed')

  return {
    deletedRefs: refCount ?? 0,
    deletedBlobs: blobCount ?? 0,
    deletedMeta: metaCount ?? 0
  }
}
