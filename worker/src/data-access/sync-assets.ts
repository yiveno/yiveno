/**
 * 云同步 asset 通道仓储（ADR-033）。
 * 服务端 upsert 带 updated_at 条件守卫（与 upsertMemoryItems 对齐）；旧值不覆新值。
 * 客户端仍须 pull 合并后再 push；守卫是防反盖的最后一道。
 */

import type { SupabaseClient } from '@supabase/supabase-js'

import { createSupabaseClient } from '../data-access/supabase'
import {
  checkPurgedTombstones,
  deletePurgedTombstones,
  purgedKeyForBookmarkNote,
  purgedKeyForNoteEntry,
  purgedKeyForPreference
} from './purged-tombstones'
import { MEMORY_SYNC_IN_FILTER_BATCH_SIZE, MEMORY_SYNC_PAGE_SIZE } from '../schemas/memory-item'
import type { BookmarkNoteAsset, NoteEntryAsset, UserPreferenceAsset } from '../schemas/sync-asset'
import { getMediaAssetStatusFields } from './sync-media'
import type { Env } from '../types/env'
import { error as logErrorMessage, info } from '../utils/logger'

/** 亲写偏好 DB 行。 */
export interface UserPreferenceRow {
  owner_id: string
  id: string
  text: string | null
  source: string
  source_label: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
}

/** 书签附注 DB 行。 */
export interface BookmarkNoteRow {
  owner_id: string
  url_key: string
  url: string
  note: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
}

/** 附注时间轴节点 DB 行。 */
export interface NoteEntryRow {
  id: string
  owner_id: string
  anchor_kind: 'memory_item' | 'bookmark_url'
  memory_item_id: string | null
  url_key: string | null
  url: string | null
  body: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
  origin: string
}

/**
 * status.assets 真实计数（云端存在数 = 未软删行数）。
 * 空表返回 0 是事实计数，不是 pending；查询失败由路由层标 null（未知）。
 */
export type SyncAssetStatus = {
  preferenceCount: number
  bookmarkNoteCount: number
  noteEntryCount: number
  latestAssetUpdatedAt: string | null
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

export function preferenceToRow(item: UserPreferenceAsset): UserPreferenceRow {
  return {
    owner_id: item.ownerId,
    id: item.id,
    text: item.text,
    source: item.source,
    source_label: item.sourceLabel ?? null,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
    deleted_at: item.deletedAt ?? null
  }
}

export function rowToPreference(row: UserPreferenceRow): UserPreferenceAsset {
  return {
    id: row.id,
    ownerId: row.owner_id,
    text: row.text,
    source: row.source,
    ...(row.source_label != null && row.source_label !== ''
      ? { sourceLabel: row.source_label }
      : {}),
    createdAt: toIsoDateTime(row.created_at),
    updatedAt: toIsoDateTime(row.updated_at),
    ...(row.deleted_at != null ? { deletedAt: toIsoDateTime(row.deleted_at) } : {})
  }
}

export function noteToRow(item: BookmarkNoteAsset): BookmarkNoteRow {
  return {
    owner_id: item.ownerId,
    url_key: item.urlKey,
    url: item.url,
    note: item.note,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
    deleted_at: item.deletedAt ?? null
  }
}

export function rowToNote(row: BookmarkNoteRow): BookmarkNoteAsset {
  return {
    ownerId: row.owner_id,
    urlKey: row.url_key,
    url: row.url,
    note: row.note,
    createdAt: toIsoDateTime(row.created_at),
    updatedAt: toIsoDateTime(row.updated_at),
    ...(row.deleted_at != null ? { deletedAt: toIsoDateTime(row.deleted_at) } : {})
  }
}

export function noteEntryToRow(item: NoteEntryAsset): NoteEntryRow {
  return {
    id: item.id,
    owner_id: item.ownerId,
    anchor_kind: item.anchorKind,
    memory_item_id: item.memoryItemId,
    url_key: item.urlKey,
    url: item.url,
    body: item.body,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
    deleted_at: item.deletedAt ?? null,
    origin: item.origin
  }
}

export function rowToNoteEntry(row: NoteEntryRow): NoteEntryAsset {
  return {
    id: row.id,
    ownerId: row.owner_id,
    anchorKind: row.anchor_kind,
    memoryItemId: row.memory_item_id,
    urlKey: row.url_key,
    url: row.url,
    body: row.body,
    createdAt: toIsoDateTime(row.created_at),
    updatedAt: toIsoDateTime(row.updated_at),
    ...(row.deleted_at != null ? { deletedAt: toIsoDateTime(row.deleted_at) } : {}),
    origin: row.origin
  }
}

/**
 * 拉取 asset。
 * 偏好：恒返回当前行（含墓碑）或 null——单例全量比对自愈，不受 since 过滤。
 * bookmarkNotes / noteEntries：updated_at 严格大于 since（含墓碑）；超 limit 显式抛错不截断。
 */
export async function pullSyncAssets(
  env: Env,
  ownerId: string,
  limit: number,
  options: { since?: string } = {}
): Promise<{
  preference: UserPreferenceAsset | null
  bookmarkNotes: BookmarkNoteAsset[]
  noteEntries: NoteEntryAsset[]
}> {
  const supabase = requireClient(env)

  const { data: prefRow, error: prefError } = await supabase
    .from('user_preferences')
    .select('*')
    .eq('owner_id', ownerId)
    .maybeSingle()

  if (prefError) {
    logErrorMessage('[SyncAsset] pull 偏好失败', { detail: prefError.message, ownerId })
    throw new Error('asset_pull_failed')
  }

  let preference: UserPreferenceAsset | null = null
  if (prefRow) {
    preference = rowToPreference(prefRow as UserPreferenceRow)
  }

  const bookmarkNotes = await pullBookmarkNotesPage(supabase, ownerId, limit, options.since)
  const noteEntries = await pullNoteEntriesPage(supabase, ownerId, limit, options.since)

  return {
    preference,
    bookmarkNotes,
    noteEntries
  }
}

async function pullBookmarkNotesPage(
  supabase: SupabaseClient,
  ownerId: string,
  limit: number,
  since?: string
): Promise<BookmarkNoteAsset[]> {
  let countQuery = supabase
    .from('bookmark_notes')
    .select('url_key', { count: 'exact', head: true })
    .eq('owner_id', ownerId)
  if (since) {
    countQuery = countQuery.gt('updated_at', since)
  }
  const { count: matchedCount, error: countError } = await countQuery
  if (countError) {
    logErrorMessage('[SyncAsset] pull 附注计数失败', { detail: countError.message, ownerId })
    throw new Error('asset_pull_failed')
  }

  const total = matchedCount ?? 0
  if (total > limit) {
    info('[SyncAsset] pull 附注超上限', { ownerId, matchedCount: total, limit })
    throw new Error('asset_pull_limit_exceeded')
  }
  if (total === 0) return []

  const rows: BookmarkNoteRow[] = []
  for (let from = 0; from < total; from += MEMORY_SYNC_PAGE_SIZE) {
    const to = Math.min(from + MEMORY_SYNC_PAGE_SIZE, total) - 1
    let pageQuery = supabase
      .from('bookmark_notes')
      .select('*')
      .eq('owner_id', ownerId)
      .order('updated_at', { ascending: false })
      .order('url_key', { ascending: false })
      .range(from, to)
    if (since) {
      pageQuery = pageQuery.gt('updated_at', since)
    }
    const { data, error } = await pageQuery
    if (error) {
      logErrorMessage('[SyncAsset] pull 附注分页失败', {
        detail: error.message,
        ownerId,
        from,
        to
      })
      throw new Error('asset_pull_failed')
    }
    rows.push(...((data as BookmarkNoteRow[] | null) ?? []))
  }

  if (rows.length !== total) {
    logErrorMessage('[SyncAsset] pull 附注条数与 count 不一致', {
      ownerId,
      expected: total,
      actual: rows.length
    })
    throw new Error('asset_pull_count_mismatch')
  }
  return rows.map(rowToNote)
}

async function pullNoteEntriesPage(
  supabase: SupabaseClient,
  ownerId: string,
  limit: number,
  since?: string
): Promise<NoteEntryAsset[]> {
  let countQuery = supabase
    .from('user_note_entries')
    .select('id', { count: 'exact', head: true })
    .eq('owner_id', ownerId)
  if (since) {
    countQuery = countQuery.gt('updated_at', since)
  }
  const { count: matchedCount, error: countError } = await countQuery
  if (countError) {
    logErrorMessage('[SyncAsset] pull 时间轴计数失败', { detail: countError.message, ownerId })
    throw new Error('asset_pull_failed')
  }

  const total = matchedCount ?? 0
  if (total > limit) {
    info('[SyncAsset] pull 时间轴超上限', { ownerId, matchedCount: total, limit })
    throw new Error('asset_pull_limit_exceeded')
  }
  if (total === 0) return []

  const rows: NoteEntryRow[] = []
  for (let from = 0; from < total; from += MEMORY_SYNC_PAGE_SIZE) {
    const to = Math.min(from + MEMORY_SYNC_PAGE_SIZE, total) - 1
    let pageQuery = supabase
      .from('user_note_entries')
      .select('*')
      .eq('owner_id', ownerId)
      .order('updated_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to)
    if (since) {
      pageQuery = pageQuery.gt('updated_at', since)
    }
    const { data, error } = await pageQuery
    if (error) {
      logErrorMessage('[SyncAsset] pull 时间轴分页失败', {
        detail: error.message,
        ownerId,
        from,
        to
      })
      throw new Error('asset_pull_failed')
    }
    rows.push(...((data as NoteEntryRow[] | null) ?? []))
  }

  if (rows.length !== total) {
    logErrorMessage('[SyncAsset] pull 时间轴条数与 count 不一致', {
      ownerId,
      expected: total,
      actual: rows.length
    })
    throw new Error('asset_pull_count_mismatch')
  }
  return rows.map(rowToNoteEntry)
}

/**
 * Upsert asset（与 upsertMemoryItems 同纪律）。
 * 条件守卫：云端已有且 existing.updated_at > incoming.updated_at → 跳过（旧编辑不覆新值）。
 * 偏好 onConflict owner_id；书签附注 onConflict owner_id,url_key；时间轴 onConflict id。
 */
export async function upsertSyncAssets(
  env: Env,
  input: {
    preference?: UserPreferenceAsset | null
    bookmarkNotes?: BookmarkNoteAsset[]
    noteEntries?: NoteEntryAsset[]
  },
  options: { batchSize?: number } = {}
): Promise<{
  writtenPreferences: number
  writtenBookmarkNotes: number
  writtenNoteEntries: number
  rejectedPurgedCount: number
}> {
  const supabase = requireClient(env)
  const batchSize =
    typeof options.batchSize === 'number' && options.batchSize > 0
      ? Math.min(options.batchSize, MEMORY_SYNC_IN_FILTER_BATCH_SIZE)
      : MEMORY_SYNC_IN_FILTER_BATCH_SIZE

  let writtenPreferences = 0
  let rejectedPurgedCount = 0
  if (input.preference) {
    const incoming = input.preference
    const prefKey = purgedKeyForPreference(incoming.ownerId)
    const prefLedger = await checkPurgedTombstones(supabase, incoming.ownerId, [
      { itemId: prefKey, updatedAt: incoming.updatedAt }
    ])
    if (prefLedger.rejectedIds.has(prefKey)) {
      rejectedPurgedCount += 1
    } else {
      const { data: existingPref, error: prefReadError } = await supabase
        .from('user_preferences')
        .select('owner_id, updated_at')
        .eq('owner_id', incoming.ownerId)
        .maybeSingle()
      if (prefReadError) {
        logErrorMessage('[SyncAsset] upsert 读偏好失败', { detail: prefReadError.message })
        throw new Error('asset_upsert_failed')
      }
      let acceptPref = true
      if (
        existingPref &&
        typeof (existingPref as { updated_at?: unknown }).updated_at === 'string'
      ) {
        try {
          const cloudUpdated = toIsoDateTime((existingPref as { updated_at: string }).updated_at)
          acceptPref = incoming.updatedAt >= cloudUpdated
        } catch {
          acceptPref = incoming.updatedAt >= (existingPref as { updated_at: string }).updated_at
        }
      }
      if (acceptPref) {
        const row = preferenceToRow(incoming)
        const { error } = await supabase
          .from('user_preferences')
          .upsert(row, { onConflict: 'owner_id' })
        if (error) {
          logErrorMessage('[SyncAsset] upsert 偏好失败', { detail: error.message })
          throw new Error('asset_upsert_failed')
        }
        writtenPreferences = 1
        if (prefLedger.recreatedIds.length > 0) {
          await deletePurgedTombstones(supabase, incoming.ownerId, prefLedger.recreatedIds)
        }
      }
    }
  }

  const notes = input.bookmarkNotes ?? []
  let writtenBookmarkNotes = 0
  for (let i = 0; i < notes.length; i += batchSize) {
    const slice = notes.slice(i, i + batchSize)
    const ownerId = slice[0]!.ownerId
    const noteLedger = await checkPurgedTombstones(
      supabase,
      ownerId,
      slice.map(n => ({ itemId: purgedKeyForBookmarkNote(n.urlKey), updatedAt: n.updatedAt }))
    )
    rejectedPurgedCount += noteLedger.rejectedIds.size
    const survivingNotes = slice.filter(
      n => !noteLedger.rejectedIds.has(purgedKeyForBookmarkNote(n.urlKey))
    )
    if (survivingNotes.length === 0) {
      continue
    }
    const urlKeys = survivingNotes.map(n => n.urlKey)
    const { data: existingNotes, error: noteReadError } = await supabase
      .from('bookmark_notes')
      .select('owner_id, url_key, updated_at')
      .eq('owner_id', ownerId)
      .in('url_key', urlKeys)
    if (noteReadError) {
      logErrorMessage('[SyncAsset] upsert 读附注失败', {
        detail: noteReadError.message,
        count: survivingNotes.length
      })
      throw new Error('asset_upsert_failed')
    }
    const existingNoteUpdated = new Map<string, string>()
    for (const row of (existingNotes as Array<{
      url_key: string
      updated_at: string
    }> | null) ?? []) {
      try {
        existingNoteUpdated.set(row.url_key, toIsoDateTime(row.updated_at))
      } catch {
        existingNoteUpdated.set(row.url_key, row.updated_at)
      }
    }
    const accepted = survivingNotes.filter(note => {
      const cloudUpdated = existingNoteUpdated.get(note.urlKey)
      if (cloudUpdated == null) return true
      return note.updatedAt >= cloudUpdated
    })
    if (accepted.length === 0) {
      continue
    }
    const rows = accepted.map(noteToRow)
    const { error } = await supabase
      .from('bookmark_notes')
      .upsert(rows, { onConflict: 'owner_id,url_key' })
    if (error) {
      logErrorMessage('[SyncAsset] upsert 附注失败', {
        detail: error.message,
        count: rows.length,
        offset: i
      })
      throw new Error('asset_upsert_failed')
    }
    writtenBookmarkNotes += accepted.length
    if (noteLedger.recreatedIds.length > 0) {
      const acceptedKeySet = new Set(accepted.map(n => purgedKeyForBookmarkNote(n.urlKey)))
      const toClear = noteLedger.recreatedIds.filter(k => acceptedKeySet.has(k))
      if (toClear.length > 0) {
        await deletePurgedTombstones(supabase, ownerId, toClear)
      }
    }
  }

  const entries = input.noteEntries ?? []
  let writtenNoteEntries = 0
  for (let i = 0; i < entries.length; i += batchSize) {
    const slice = entries.slice(i, i + batchSize)
    const ownerId = slice[0]!.ownerId
    const entryLedger = await checkPurgedTombstones(
      supabase,
      ownerId,
      slice.map(e => ({ itemId: purgedKeyForNoteEntry(e.id), updatedAt: e.updatedAt }))
    )
    rejectedPurgedCount += entryLedger.rejectedIds.size
    const survivingEntries = slice.filter(
      e => !entryLedger.rejectedIds.has(purgedKeyForNoteEntry(e.id))
    )
    if (survivingEntries.length === 0) {
      continue
    }
    const ids = survivingEntries.map(e => e.id)
    const { data: existingEntries, error: entryReadError } = await supabase
      .from('user_note_entries')
      .select('id, owner_id, updated_at')
      .in('id', ids)
    if (entryReadError) {
      logErrorMessage('[SyncAsset] upsert 读时间轴失败', {
        detail: entryReadError.message,
        count: survivingEntries.length
      })
      throw new Error('asset_upsert_failed')
    }
    const existingEntryById = new Map<string, { ownerId: string; updatedAt: string }>()
    for (const row of (existingEntries as Array<{
      id: string
      owner_id: string
      updated_at: string
    }> | null) ?? []) {
      try {
        existingEntryById.set(row.id, {
          ownerId: row.owner_id,
          updatedAt: toIsoDateTime(row.updated_at)
        })
      } catch {
        existingEntryById.set(row.id, {
          ownerId: row.owner_id,
          updatedAt: row.updated_at
        })
      }
    }
    const accepted = survivingEntries.filter(entry => {
      const existing = existingEntryById.get(entry.id)
      if (existing == null) return true
      if (existing.ownerId !== entry.ownerId) {
        logErrorMessage('[SyncAsset] upsert 拒绝跨 owner 覆写时间轴', {
          id: entry.id,
          incomingOwnerId: entry.ownerId,
          existingOwnerId: existing.ownerId
        })
        throw new Error('asset_upsert_owner_mismatch')
      }
      return entry.updatedAt >= existing.updatedAt
    })
    if (accepted.length === 0) {
      continue
    }
    const rows = accepted.map(noteEntryToRow)
    const { error } = await supabase.from('user_note_entries').upsert(rows, { onConflict: 'id' })
    if (error) {
      logErrorMessage('[SyncAsset] upsert 时间轴失败', {
        detail: error.message,
        count: rows.length,
        offset: i
      })
      throw new Error('asset_upsert_failed')
    }
    writtenNoteEntries += accepted.length
    if (entryLedger.recreatedIds.length > 0) {
      const acceptedKeySet = new Set(accepted.map(e => purgedKeyForNoteEntry(e.id)))
      const toClear = entryLedger.recreatedIds.filter(k => acceptedKeySet.has(k))
      if (toClear.length > 0) {
        await deletePurgedTombstones(supabase, ownerId, toClear)
      }
    }
  }

  info('[SyncAsset] upsert 成功', {
    writtenPreferences,
    writtenBookmarkNotes,
    writtenNoteEntries,
    rejectedPurgedCount
  })
  return { writtenPreferences, writtenBookmarkNotes, writtenNoteEntries, rejectedPurgedCount }
}

/**
 * asset 云端存在数（未软删）与最新 updated_at。
 * 空表 → 计数 0（事实）；查询失败抛错，由路由标 assets=null（未知，禁止填 0）。
 */
export async function getSyncAssetStatus(env: Env, ownerId: string): Promise<SyncAssetStatus> {
  const supabase = requireClient(env)

  const { count: preferenceCount, error: prefCountError } = await supabase
    .from('user_preferences')
    .select('owner_id', { count: 'exact', head: true })
    .eq('owner_id', ownerId)
    .is('deleted_at', null)

  if (prefCountError) {
    logErrorMessage('[SyncAsset] status 偏好计数失败', {
      detail: prefCountError.message,
      ownerId
    })
    throw new Error('asset_status_failed')
  }

  const { count: bookmarkNoteCount, error: noteCountError } = await supabase
    .from('bookmark_notes')
    .select('url_key', { count: 'exact', head: true })
    .eq('owner_id', ownerId)
    .is('deleted_at', null)

  if (noteCountError) {
    logErrorMessage('[SyncAsset] status 附注计数失败', {
      detail: noteCountError.message,
      ownerId
    })
    throw new Error('asset_status_failed')
  }

  const { count: noteEntryCount, error: entryCountError } = await supabase
    .from('user_note_entries')
    .select('id', { count: 'exact', head: true })
    .eq('owner_id', ownerId)
    .is('deleted_at', null)

  if (entryCountError) {
    logErrorMessage('[SyncAsset] status 时间轴计数失败', {
      detail: entryCountError.message,
      ownerId
    })
    throw new Error('asset_status_failed')
  }

  const { data: prefLatest, error: prefLatestError } = await supabase
    .from('user_preferences')
    .select('updated_at')
    .eq('owner_id', ownerId)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (prefLatestError) {
    logErrorMessage('[SyncAsset] status 偏好 latest 失败', {
      detail: prefLatestError.message,
      ownerId
    })
    throw new Error('asset_status_failed')
  }

  const { data: noteLatest, error: noteLatestError } = await supabase
    .from('bookmark_notes')
    .select('updated_at')
    .eq('owner_id', ownerId)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (noteLatestError) {
    logErrorMessage('[SyncAsset] status 附注 latest 失败', {
      detail: noteLatestError.message,
      ownerId
    })
    throw new Error('asset_status_failed')
  }

  const { data: entryLatest, error: entryLatestError } = await supabase
    .from('user_note_entries')
    .select('updated_at')
    .eq('owner_id', ownerId)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (entryLatestError) {
    logErrorMessage('[SyncAsset] status 时间轴 latest 失败', {
      detail: entryLatestError.message,
      ownerId
    })
    throw new Error('asset_status_failed')
  }

  // 经 toIsoDateTime 归一后再比 Date.parse，禁止原始 TIMESTAMPTZ 字符串字典序
  let latestMs = Number.NEGATIVE_INFINITY
  let latestAssetUpdatedAt: string | null = null
  for (const raw of [prefLatest, noteLatest, entryLatest]) {
    const at =
      raw && typeof (raw as { updated_at?: unknown }).updated_at === 'string'
        ? (raw as { updated_at: string }).updated_at
        : null
    if (at == null) continue
    const iso = toIsoDateTime(at)
    const ms = Date.parse(iso)
    if (Number.isNaN(ms)) continue
    if (ms >= latestMs) {
      latestMs = ms
      latestAssetUpdatedAt = iso
    }
  }

  const media = await getMediaAssetStatusFields(env, ownerId)

  return {
    preferenceCount: preferenceCount ?? 0,
    bookmarkNoteCount: bookmarkNoteCount ?? 0,
    noteEntryCount: noteEntryCount ?? 0,
    latestAssetUpdatedAt,
    mediaUsedBytes: media.mediaUsedBytes,
    mediaQuotaBytes: media.mediaQuotaBytes,
    mediaBlobCount: media.mediaBlobCount
  }
}

/**
 * 显式删除该 owner 全部 asset 行（含墓碑）；先计数后删除；任一步失败抛错。
 */
export async function deleteAllSyncAssetsForOwner(
  env: Env,
  ownerId: string
): Promise<{
  deletedPreferences: number
  deletedBookmarkNotes: number
  deletedNoteEntries: number
}> {
  const supabase = requireClient(env)

  const { count: preferenceCount, error: prefCountError } = await supabase
    .from('user_preferences')
    .select('owner_id', { count: 'exact', head: true })
    .eq('owner_id', ownerId)

  if (prefCountError) {
    logErrorMessage('[SyncAsset] 删偏好前计数失败', {
      detail: prefCountError.message,
      ownerId
    })
    throw new Error('memory_delete_failed')
  }

  const { count: noteCount, error: noteCountError } = await supabase
    .from('bookmark_notes')
    .select('url_key', { count: 'exact', head: true })
    .eq('owner_id', ownerId)

  if (noteCountError) {
    logErrorMessage('[SyncAsset] 删附注前计数失败', {
      detail: noteCountError.message,
      ownerId
    })
    throw new Error('memory_delete_failed')
  }

  const { count: entryCount, error: entryCountError } = await supabase
    .from('user_note_entries')
    .select('id', { count: 'exact', head: true })
    .eq('owner_id', ownerId)

  if (entryCountError) {
    logErrorMessage('[SyncAsset] 删时间轴前计数失败', {
      detail: entryCountError.message,
      ownerId
    })
    throw new Error('memory_delete_failed')
  }

  const { error: deletePrefError } = await supabase
    .from('user_preferences')
    .delete()
    .eq('owner_id', ownerId)
  if (deletePrefError) {
    logErrorMessage('[SyncAsset] 删偏好失败', { detail: deletePrefError.message, ownerId })
    throw new Error('memory_delete_failed')
  }

  const { error: deleteNotesError } = await supabase
    .from('bookmark_notes')
    .delete()
    .eq('owner_id', ownerId)
  if (deleteNotesError) {
    logErrorMessage('[SyncAsset] 删附注失败', { detail: deleteNotesError.message, ownerId })
    throw new Error('memory_delete_failed')
  }

  const { error: deleteEntriesError } = await supabase
    .from('user_note_entries')
    .delete()
    .eq('owner_id', ownerId)
  if (deleteEntriesError) {
    logErrorMessage('[SyncAsset] 删时间轴失败', { detail: deleteEntriesError.message, ownerId })
    throw new Error('memory_delete_failed')
  }

  const deletedPreferences = preferenceCount ?? 0
  const deletedBookmarkNotes = noteCount ?? 0
  const deletedNoteEntries = entryCount ?? 0
  info('[SyncAsset] 已删除云端 asset', {
    ownerId,
    deletedPreferences,
    deletedBookmarkNotes,
    deletedNoteEntries
  })
  return { deletedPreferences, deletedBookmarkNotes, deletedNoteEntries }
}
