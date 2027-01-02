/**
 * Cloud MemoryItem 仓储（Supabase service role）。
 */

import type { SupabaseClient } from '@supabase/supabase-js'

import { createSupabaseClient } from '../data-access/supabase'
import {
  checkPurgedTombstones,
  deletePurgedTombstones,
  purgedKeyForMemoryItem
} from './purged-tombstones'
import { deleteAllMediaDataForOwner, tombstoneMediaRefsForMemoryItems } from './sync-media'
import { deleteAllSyncAssetsForOwner } from './sync-assets'
import { deleteAllMediaObjectsForOwner } from '../services/media/r2-presign'
import {
  MEMORY_SYNC_IN_FILTER_BATCH_SIZE,
  MEMORY_SYNC_PAGE_SIZE,
  MemoryItemSchema,
  type MemoryItem,
  type MemoryPullCursor
} from '../schemas/memory-item'
import type { Env } from '../types/env'
import { error as logErrorMessage, info } from '../utils/logger'

/** 数据库行形状。 */
export interface MemoryItemRow {
  id: string
  owner_id: string
  source_local_profile_id: string
  type: string
  payload: Record<string, unknown>
  clues: Record<string, unknown>
  created_at: string
  updated_at: string
  deleted_at: string | null
  rev: number
}

export function memoryItemToRow(item: MemoryItem, rev = 1): MemoryItemRow {
  return {
    id: item.id,
    owner_id: item.ownerId,
    source_local_profile_id: item.sourceLocalProfileId,
    type: item.type,
    payload: item.payload as Record<string, unknown>,
    clues: item.clues as Record<string, unknown>,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
    deleted_at: item.deletedAt ?? null,
    rev
  }
}

/**
 * Supabase timestamptz 常为 `…15.57+00:00`（偏移 + 非 3 位小数），
 * Zod 默认 `z.string().datetime()` 不认 → pull/恢复会静默丢光。
 * 统一成 UTC ISO（毫秒 + Z）再入 schema。
 */
function toIsoDateTime(value: string): string {
  const ms = Date.parse(value)
  if (Number.isNaN(ms)) {
    throw new Error(`invalid_datetime:${value}`)
  }
  return new Date(ms).toISOString()
}

/** 归一化 clues / payload 内可能来自 DB 的时间字段。 */
function normalizeRowJsonTimestamps(value: Record<string, unknown>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...value }
  for (const key of ['lastOpenedAt', 'lastDismissedAt', 'chromeCreatedAt'] as const) {
    const raw = next[key]
    if (typeof raw === 'string') {
      next[key] = toIsoDateTime(raw)
    }
  }
  return next
}

export function rowToMemoryItem(row: MemoryItemRow): MemoryItem {
  const parsed = MemoryItemSchema.safeParse({
    id: row.id,
    ownerId: row.owner_id,
    sourceLocalProfileId: row.source_local_profile_id,
    type: row.type,
    payload: normalizeRowJsonTimestamps(row.payload),
    clues: normalizeRowJsonTimestamps(row.clues),
    createdAt: toIsoDateTime(row.created_at),
    updatedAt: toIsoDateTime(row.updated_at),
    ...(row.deleted_at != null ? { deletedAt: toIsoDateTime(row.deleted_at) } : {})
  })
  if (!parsed.success) {
    throw new Error(`invalid_memory_row:${row.id}`)
  }
  return parsed.data
}

function requireClient(env: Env): SupabaseClient {
  const client = createSupabaseClient(env)
  if (!client) {
    throw new Error('supabase_not_configured')
  }
  return client
}

/** 统计某账号未软删条数与最新 updated_at。 */
export async function getMemorySyncStatus(
  env: Env,
  ownerId: string
): Promise<{ remoteCount: number; latestUpdatedAt: string | null }> {
  const supabase = requireClient(env)

  const { count, error: countError } = await supabase
    .from('memory_items')
    .select('id', { count: 'exact', head: true })
    .eq('owner_id', ownerId)
    .is('deleted_at', null)

  if (countError) {
    logErrorMessage('[MemorySync] status count 失败', { detail: countError.message, ownerId })
    throw new Error('memory_status_failed')
  }

  const { data: latest, error: latestError } = await supabase
    .from('memory_items')
    .select('updated_at')
    .eq('owner_id', ownerId)
    .order('updated_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (latestError) {
    logErrorMessage('[MemorySync] status latest 失败', { detail: latestError.message, ownerId })
    throw new Error('memory_status_failed')
  }

  return {
    remoteCount: count ?? 0,
    latestUpdatedAt: latest?.updated_at ?? null
  }
}

/**
 * MCP 扫描等内部拉全：range 分页 + exact count；可软顶 truncate。
 * 同步 HTTP pull 走 `pullMemoryItemsPage`（游标单页，客户端拉全）。
 */
export type PullMemoryItemsOptions = {
  /** 仅拉取 updated_at 严格大于该 ISO 的条目（含软删翻新） */
  since?: string
  /**
   * 匹配条数超过 `limit` 时：
   * - `error`（默认）：显式 `memory_pull_limit_exceeded`（仅 MCP/内部扫描保留）
   * - `truncate`：仅 MCP 扫描等显式允许的软顶；仍分页拉满 `limit`，不假装已拉全库
   */
  onOverflow?: 'error' | 'truncate'
}

/** 同步 HTTP pull 单页选项。 */
export type PullMemoryItemsPageOptions = {
  /** 无 cursor 时：updated_at 严格大于该 ISO（兼容旧水位） */
  since?: string
  /** 排他游标下界；(updated_at, id) 严格大于；优先于 since */
  cursor?: MemoryPullCursor
  /**
   * 本页上限；默认 / 封顶均为 MEMORY_SYNC_PAGE_SIZE（单次请求安全阀）。
   * 禁止客户端以更大 limit 绕过分页。
   */
  limit?: number
}

/** 统计匹配行数（含软删；可带 since / cursor）。 */
async function countMemoryItemsForPull(
  supabase: SupabaseClient,
  ownerId: string,
  bounds: { since?: string; cursor?: MemoryPullCursor } = {}
): Promise<number> {
  let query = supabase
    .from('memory_items')
    .select('id', { count: 'exact', head: true })
    .eq('owner_id', ownerId)
  query = applyPullLowerBound(query, bounds)
  const { count, error } = await query
  if (error) {
    logErrorMessage('[MemorySync] pull count 失败', { detail: error.message, ownerId })
    throw new Error('memory_pull_failed')
  }
  return count ?? 0
}

/** PostgREST 链式 builder 最小面（避免 any）。 */
type PullQueryBuilder = {
  gt: (column: string, value: string) => PullQueryBuilder
  or: (filter: string) => PullQueryBuilder
}

/** 施加 since / cursor 排他下界（cursor 优先）。 */
function applyPullLowerBound<T extends PullQueryBuilder>(
  query: T,
  bounds: { since?: string; cursor?: MemoryPullCursor }
): T {
  const cursor = bounds.cursor
  if (cursor) {
    // (updated_at, id) > (cursor.updatedAt, cursor.id)；时间戳须双引号（含 : / .）
    const u = `"${cursor.updatedAt}"`
    return query.or(`and(updated_at.gt.${u}),and(updated_at.eq.${u},id.gt.${cursor.id})`) as T
  }
  if (bounds.since) {
    return query.gt('updated_at', bounds.since) as T
  }
  return query
}

/** 按稳定序（updated_at asc, id asc）取一页 range（MCP/内部拉全）。 */
async function fetchMemoryItemRowsPageRange(
  supabase: SupabaseClient,
  ownerId: string,
  from: number,
  to: number,
  since?: string
): Promise<MemoryItemRow[]> {
  let query = supabase
    .from('memory_items')
    .select('*')
    .eq('owner_id', ownerId)
    .order('updated_at', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to)
  if (since) {
    query = query.gt('updated_at', since)
  }
  const { data, error } = await query
  if (error) {
    logErrorMessage('[MemorySync] pull 分页失败', {
      detail: error.message,
      ownerId,
      from,
      to
    })
    throw new Error('memory_pull_failed')
  }
  return (data as MemoryItemRow[] | null) ?? []
}

/**
 * 游标单页：ASC (updated_at, id)；多取 1 条判 hasMore。
 * 空页但 count>0 → memory_pull_count_mismatch。
 */
async function fetchMemoryItemRowsByCursor(
  supabase: SupabaseClient,
  ownerId: string,
  pageLimit: number,
  bounds: { since?: string; cursor?: MemoryPullCursor }
): Promise<MemoryItemRow[]> {
  let query = supabase
    .from('memory_items')
    .select('*')
    .eq('owner_id', ownerId)
    .order('updated_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(pageLimit)
  query = applyPullLowerBound(query, bounds)
  const { data, error } = await query
  if (error) {
    logErrorMessage('[MemorySync] pull 游标页失败', {
      detail: error.message,
      ownerId,
      since: bounds.since ?? null,
      cursor: bounds.cursor ?? null
    })
    throw new Error('memory_pull_failed')
  }
  return (data as MemoryItemRow[] | null) ?? []
}

/** pull 映射结果：合法条目 + 单行校验失败数（客户端须 fail-closed）。 */
export type PullMemoryItemsMapped = {
  items: MemoryItem[]
  droppedCount: number
}

/** 同步 HTTP pull 单页结果。 */
export type PullMemoryItemsPageResult = PullMemoryItemsMapped & {
  nextCursor: MemoryPullCursor | null
  hasMore: boolean
}

function mapRowsToMemoryItems(rows: MemoryItemRow[], ownerId: string): PullMemoryItemsMapped {
  const items: MemoryItem[] = []
  let droppedCount = 0
  for (const row of rows) {
    try {
      items.push(rowToMemoryItem(row))
    } catch {
      droppedCount += 1
      logErrorMessage('[MemorySync] pull 非法行', { id: row.id, ownerId })
    }
  }
  return { items, droppedCount }
}

/**
 * 同步 HTTP pull：单页游标（客户端循环拉全）。
 * 单页上限 = MEMORY_SYNC_PAGE_SIZE（MEMORY_SYNC_PULL_MAX 安全阀）；总量不拒绝。
 * 软删墓碑随页下发；单行 schema 失败计入 droppedCount。
 */
export async function pullMemoryItemsPage(
  env: Env,
  ownerId: string,
  options: PullMemoryItemsPageOptions = {}
): Promise<PullMemoryItemsPageResult> {
  const supabase = requireClient(env)
  const pageLimit = Math.min(
    Math.max(1, Math.floor(options.limit ?? MEMORY_SYNC_PAGE_SIZE)),
    MEMORY_SYNC_PAGE_SIZE
  )
  const bounds = {
    ...(options.cursor ? { cursor: options.cursor } : {}),
    ...(!options.cursor && options.since ? { since: options.since } : {})
  }

  const rowsPlus = await fetchMemoryItemRowsByCursor(supabase, ownerId, pageLimit + 1, bounds)
  const hasMore = rowsPlus.length > pageLimit
  const pageRows = hasMore ? rowsPlus.slice(0, pageLimit) : rowsPlus

  if (pageRows.length === 0) {
    const remaining = await countMemoryItemsForPull(supabase, ownerId, bounds)
    if (remaining > 0) {
      logErrorMessage('[MemorySync] pull 空页与 count 不一致', {
        ownerId,
        remaining,
        since: bounds.since ?? null,
        cursor: bounds.cursor ?? null
      })
      throw new Error('memory_pull_count_mismatch')
    }
    return { items: [], droppedCount: 0, nextCursor: null, hasMore: false }
  }

  const mapped = mapRowsToMemoryItems(pageRows, ownerId)
  const lastRow = pageRows[pageRows.length - 1]!
  const nextCursor: MemoryPullCursor | null = hasMore
    ? { updatedAt: toIsoDateTime(lastRow.updated_at), id: lastRow.id }
    : null

  return {
    items: mapped.items,
    droppedCount: mapped.droppedCount,
    nextCursor,
    hasMore
  }
}

/**
 * 内部拉全（MCP 扫描等）：range 分页 + count 校验。
 * 同步对外 pull 勿用此函数（改走 pullMemoryItemsPage）。
 */
export async function pullMemoryItems(
  env: Env,
  ownerId: string,
  limit: number,
  options: PullMemoryItemsOptions = {}
): Promise<PullMemoryItemsMapped> {
  const supabase = requireClient(env)
  const onOverflow = options.onOverflow ?? 'error'
  const since = options.since

  const matchedCount = await countMemoryItemsForPull(supabase, ownerId, {
    ...(since ? { since } : {})
  })
  if (matchedCount > limit && onOverflow === 'error') {
    info('[MemorySync] pull 超扫描软顶', {
      ownerId,
      matchedCount,
      limit,
      since: since ?? null
    })
    throw new Error('memory_pull_limit_exceeded')
  }

  const targetCount = Math.min(matchedCount, limit)
  if (targetCount === 0) {
    return { items: [], droppedCount: 0 }
  }

  const rows: MemoryItemRow[] = []
  for (let from = 0; from < targetCount; from += MEMORY_SYNC_PAGE_SIZE) {
    const to = Math.min(from + MEMORY_SYNC_PAGE_SIZE, targetCount) - 1
    const page = await fetchMemoryItemRowsPageRange(supabase, ownerId, from, to, since)
    rows.push(...page)
  }

  if (rows.length !== targetCount) {
    logErrorMessage('[MemorySync] pull 条数与 count 不一致', {
      ownerId,
      expected: targetCount,
      actual: rows.length,
      matchedCount,
      since: since ?? null
    })
    throw new Error('memory_pull_count_mismatch')
  }

  return mapRowsToMemoryItems(rows, ownerId)
}

/** replace 前读全 owner 行（分页 + count 校验；禁止静默截断）。 */
async function listAllMemoryItemRowsForOwner(
  supabase: SupabaseClient,
  ownerId: string
): Promise<MemoryItemRow[]> {
  const { count, error: countError } = await supabase
    .from('memory_items')
    .select('id', { count: 'exact', head: true })
    .eq('owner_id', ownerId)
  if (countError) {
    logErrorMessage('[MemorySync] replace 计数失败', {
      detail: countError.message,
      ownerId
    })
    throw new Error('memory_replace_failed')
  }

  const total = count ?? 0
  if (total === 0) {
    return []
  }

  const rows: MemoryItemRow[] = []
  for (let from = 0; from < total; from += MEMORY_SYNC_PAGE_SIZE) {
    const to = Math.min(from + MEMORY_SYNC_PAGE_SIZE, total) - 1
    const { data, error } = await supabase
      .from('memory_items')
      .select('*')
      .eq('owner_id', ownerId)
      .order('updated_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to)
    if (error) {
      logErrorMessage('[MemorySync] replace 分页读取失败', {
        detail: error.message,
        ownerId,
        from,
        to
      })
      throw new Error('memory_replace_failed')
    }
    rows.push(...((data as MemoryItemRow[] | null) ?? []))
  }

  if (rows.length !== total) {
    logErrorMessage('[MemorySync] replace 读取条数与 count 不一致', {
      ownerId,
      expected: total,
      actual: rows.length
    })
    throw new Error('memory_replace_count_mismatch')
  }

  return rows
}

/**
 * 默认 upsert / `.in(id)` 批大小（≤200，避 PostgREST/Warp header 上限）。
 * 单测可经 options.batchSize 缩小以注入「第二批失败」。
 */
export const MEMORY_UPSERT_BATCH_SIZE = MEMORY_SYNC_IN_FILTER_BATCH_SIZE

/** 单批瞬时失败最大重试次数（不含首次）。 */
export const MEMORY_UPSERT_BATCH_MAX_RETRIES = 3

/** 部分批已落库后失败：成功前缀条数明示，禁止客户端假报全成功。 */
export class MemoryUpsertPartialError extends Error {
  readonly written: number
  readonly confirmedCount: number
  readonly failedCount: number
  readonly requested: number
  readonly failedOffset: number

  constructor(input: {
    written: number
    confirmedCount: number
    failedCount: number
    requested: number
    failedOffset: number
    causeMessage?: string
  }) {
    super('memory_upsert_partial_failed')
    this.name = 'MemoryUpsertPartialError'
    this.written = input.written
    this.confirmedCount = input.confirmedCount
    this.failedCount = input.failedCount
    this.requested = input.requested
    this.failedOffset = input.failedOffset
    if (input.causeMessage) {
      this.cause = new Error(input.causeMessage)
    }
  }
}

/** Warp/PostgREST header / URI 超限类：不重试同尺寸，直接拆小或明示失败。 */
export function isPostgrestHeaderLimitError(detail: string): boolean {
  return /header|request header|431|414|uri too long|query string|request.*too large|headers.*too large|connection (closed|reset)|econnreset|socket hang up/i.test(
    detail
  )
}

function sleepMs(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms))
}

type UpsertClient = NonNullable<ReturnType<typeof requireClient>>

export type UpsertMemoryItemsResult = {
  written: number
  rejectedPurgedCount: number
  rejectedPurgedIds: string[]
}

type OneBatchUpsertOutcome = {
  written: number
  rejectedPurgedIds: string[]
}

/**
 * 单批：查防复活账本 → 读现有 updated_at → 条件守卫 → upsert → 清合法重建账本行。
 * 返回本批实际写入条数与被账本拒绝的 id 列表。
 */
async function upsertMemoryItemsOneBatch(
  supabase: UpsertClient,
  slice: MemoryItem[],
  offset: number
): Promise<OneBatchUpsertOutcome> {
  const byOwner = new Map<string, MemoryItem[]>()
  for (const item of slice) {
    const list = byOwner.get(item.ownerId) ?? []
    list.push(item)
    byOwner.set(item.ownerId, list)
  }
  const rejectedPurgedSet = new Set<string>()
  const recreatedByOwner = new Map<string, string[]>()
  for (const [ownerId, ownerSlice] of byOwner) {
    const ledgerCheck = await checkPurgedTombstones(
      supabase,
      ownerId,
      ownerSlice.map(item => ({
        itemId: purgedKeyForMemoryItem(item.id),
        updatedAt: item.updatedAt
      }))
    )
    for (const id of ledgerCheck.rejectedIds) {
      rejectedPurgedSet.add(id)
    }
    if (ledgerCheck.recreatedIds.length > 0) {
      recreatedByOwner.set(ownerId, ledgerCheck.recreatedIds)
    }
  }

  const rejectedPurgedIds = [...rejectedPurgedSet]
  const survivingSlice = slice.filter(item => !rejectedPurgedSet.has(item.id))
  if (survivingSlice.length === 0) {
    return { written: 0, rejectedPurgedIds }
  }

  const ids = survivingSlice.map(item => item.id)
  const { data: existingRows, error: existingError } = await supabase
    .from('memory_items')
    .select('id, owner_id, updated_at')
    .in('id', ids)
  if (existingError) {
    logErrorMessage('[MemorySync] upsert 读现有 updated_at 失败', {
      detail: existingError.message,
      count: ids.length,
      offset
    })
    throw new Error(existingError.message || 'memory_upsert_failed')
  }
  const existingById = new Map<string, { ownerId: string; updatedAt: string }>()
  for (const row of (existingRows as Array<{
    id: string
    owner_id: string
    updated_at: string
  }> | null) ?? []) {
    try {
      existingById.set(row.id, {
        ownerId: row.owner_id,
        updatedAt: toIsoDateTime(row.updated_at)
      })
    } catch {
      existingById.set(row.id, {
        ownerId: row.owner_id,
        updatedAt: row.updated_at
      })
    }
  }
  const accepted = survivingSlice.filter(item => {
    const existing = existingById.get(item.id)
    if (existing == null) {
      return true
    }
    if (existing.ownerId !== item.ownerId) {
      logErrorMessage('[MemorySync] upsert 拒绝跨 owner 覆写', {
        id: item.id,
        incomingOwnerId: item.ownerId,
        existingOwnerId: existing.ownerId
      })
      throw new Error('memory_upsert_owner_mismatch')
    }
    return item.updatedAt >= existing.updatedAt
  })
  if (accepted.length === 0) {
    return { written: 0, rejectedPurgedIds }
  }
  const rows = accepted.map(item => memoryItemToRow(item))
  const { error } = await supabase.from('memory_items').upsert(rows, { onConflict: 'id' })
  if (error) {
    logErrorMessage('[MemorySync] upsert 失败', {
      detail: error.message,
      count: rows.length,
      offset
    })
    throw new Error(error.message || 'memory_upsert_failed')
  }

  const acceptedIdSet = new Set(accepted.map(item => item.id))
  for (const [ownerId, recreatedIds] of recreatedByOwner) {
    const writtenRecreated = recreatedIds.filter(id => acceptedIdSet.has(id))
    if (writtenRecreated.length > 0) {
      await deletePurgedTombstones(supabase, ownerId, writtenRecreated)
    }
  }

  return { written: accepted.length, rejectedPurgedIds }
}

/**
 * 带有限次退避重试执行单批；超限类错误不重试同尺寸，批>1 时对半拆小。
 */
async function upsertMemoryItemsOneBatchWithRetry(
  supabase: UpsertClient,
  slice: MemoryItem[],
  offset: number,
  options: { maxRetries: number; sleep?: (ms: number) => Promise<void> }
): Promise<OneBatchUpsertOutcome> {
  const sleep = options.sleep ?? sleepMs
  let lastDetail = 'memory_upsert_failed'
  for (let attempt = 0; attempt <= options.maxRetries; attempt += 1) {
    try {
      return await upsertMemoryItemsOneBatch(supabase, slice, offset)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (msg === 'memory_upsert_owner_mismatch') {
        throw err
      }
      lastDetail = msg
      if (isPostgrestHeaderLimitError(msg)) {
        if (slice.length <= 1) {
          throw err
        }
        // 超限不重试同尺寸：对半拆小顺序执行
        const mid = Math.ceil(slice.length / 2)
        const left = await upsertMemoryItemsOneBatchWithRetry(
          supabase,
          slice.slice(0, mid),
          offset,
          options
        )
        const right = await upsertMemoryItemsOneBatchWithRetry(
          supabase,
          slice.slice(mid),
          offset + mid,
          options
        )
        return {
          written: left.written + right.written,
          rejectedPurgedIds: [...left.rejectedPurgedIds, ...right.rejectedPurgedIds]
        }
      }
      if (attempt >= options.maxRetries) {
        throw err
      }
      const delayMs = Math.min(1000 * 2 ** attempt, 4000)
      logErrorMessage('[MemorySync] upsert 单批重试', {
        detail: msg,
        offset,
        count: slice.length,
        attempt: attempt + 1,
        delayMs
      })
      await sleep(delayMs)
    }
  }
  throw new Error(lastDetail)
}

/**
 * Upsert 批量 MemoryItem（含防复活账本明示结果）；按 ≤200 批切开顺序执行。
 * 条件守卫：防复活账本命中且 updatedAt <= deleted_at → 拒绝写入并明示计数；
 * 云端已有行且 existing.updated_at > incoming.updated_at → 跳过（旧编辑不覆新值）。
 */
export async function upsertMemoryItemsWithDetails(
  env: Env,
  items: MemoryItem[],
  options: {
    /** 覆盖默认批大小（仅测试注入用） */
    batchSize?: number
    /** 覆盖单批最大重试次数（仅测试注入用） */
    maxRetries?: number
    /** 覆盖 sleep（仅测试注入用） */
    sleep?: (ms: number) => Promise<void>
  } = {}
): Promise<UpsertMemoryItemsResult> {
  if (items.length === 0) {
    return { written: 0, rejectedPurgedCount: 0, rejectedPurgedIds: [] }
  }

  const supabase = requireClient(env)
  // 测试可注入更小批；生产默认与误传更大值均封顶到 IN_FILTER 上限。
  const effectiveBatchSize =
    typeof options.batchSize === 'number' && options.batchSize > 0
      ? Math.min(options.batchSize, MEMORY_SYNC_IN_FILTER_BATCH_SIZE)
      : MEMORY_UPSERT_BATCH_SIZE
  const maxRetries =
    typeof options.maxRetries === 'number' && options.maxRetries >= 0
      ? options.maxRetries
      : MEMORY_UPSERT_BATCH_MAX_RETRIES

  let written = 0
  let confirmedCount = 0
  const rejectedPurgedIds: string[] = []
  for (let i = 0; i < items.length; i += effectiveBatchSize) {
    const slice = items.slice(i, i + effectiveBatchSize)
    try {
      const batchResult = await upsertMemoryItemsOneBatchWithRetry(supabase, slice, i, {
        maxRetries,
        ...(options.sleep ? { sleep: options.sleep } : {})
      })
      written += batchResult.written
      rejectedPurgedIds.push(...batchResult.rejectedPurgedIds)
      confirmedCount += slice.length
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (msg === 'memory_upsert_owner_mismatch') {
        throw err
      }
      logErrorMessage('[MemorySync] upsert 单批最终失败', {
        detail: msg,
        offset: i,
        failedCount: slice.length,
        confirmedCount,
        written,
        requested: items.length
      })
      if (confirmedCount > 0) {
        throw new MemoryUpsertPartialError({
          written,
          confirmedCount,
          failedCount: slice.length,
          requested: items.length,
          failedOffset: i,
          causeMessage: msg
        })
      }
      throw new Error('memory_upsert_failed')
    }
  }

  info('[MemorySync] upsert 成功', {
    requested: items.length,
    written,
    rejectedPurgedCount: rejectedPurgedIds.length,
    skippedStale: items.length - written - rejectedPurgedIds.length,
    batches: Math.ceil(items.length / effectiveBatchSize)
  })
  return {
    written,
    rejectedPurgedCount: rejectedPurgedIds.length,
    rejectedPurgedIds
  }
}

/**
 * Upsert 批量 MemoryItem（兼容旧签名，仅返回写入条数）。
 */
export async function upsertMemoryItems(
  env: Env,
  items: MemoryItem[],
  options: {
    /** 覆盖默认批大小（仅测试注入用） */
    batchSize?: number
    /** 覆盖单批最大重试次数（仅测试注入用） */
    maxRetries?: number
    /** 覆盖 sleep（仅测试注入用） */
    sleep?: (ms: number) => Promise<void>
  } = {}
): Promise<number> {
  const result = await upsertMemoryItemsWithDetails(env, items, options)
  return result.written
}

/** 备份当前 owner 全集后硬删并写入新集合（整侧替换；过防复活账本）。 */
export async function replaceMemoryItems(
  env: Env,
  ownerId: string,
  items: MemoryItem[],
  options: {
    /**
     * 允许写入条数少于云端现有条数（例如退出「先同步再清」刻意用较小本机盖云）。
     * 默认 false：防止误把 454 盖成 5。
     */
    allowDestructiveShrink?: boolean
    /** 覆盖 upsert 批大小（仅测试注入用） */
    upsertBatchSize?: number
    /** 覆盖 upsert 单批重试次数（仅测试注入用） */
    upsertMaxRetries?: number
    /** 覆盖 upsert sleep（仅测试注入用） */
    upsertSleep?: (ms: number) => Promise<void>
  } = {}
): Promise<{
  backupId: string
  written: number
  rejectedPurgedCount: number
  rejectedPurgedIds: string[]
}> {
  const supabase = requireClient(env)

  // 防复活账本预筛：拒绝 updatedAt <= deleted_at 的已回收条目
  const ledgerCheck = await checkPurgedTombstones(
    supabase,
    ownerId,
    items.map(item => ({ itemId: purgedKeyForMemoryItem(item.id), updatedAt: item.updatedAt }))
  )
  const rejectedPurgedIds = [...ledgerCheck.rejectedIds]
  const effectiveItems = items.filter(item => !ledgerCheck.rejectedIds.has(item.id))

  const snapshot = await listAllMemoryItemRowsForOwner(supabase, ownerId)
  // 服务端防呆：空本机不得整侧替换非空云端（扩展侧亦有门禁；双层）
  if (effectiveItems.length === 0 && snapshot.length > 0) {
    info('[MemorySync] replace 拒绝空本机盖云', {
      ownerId,
      remoteCount: snapshot.length,
      rejectedPurgedCount: rejectedPurgedIds.length
    })
    throw new Error('empty_local_replace_denied')
  }

  // 缩量替换默认拒绝（合并 pull 失败时最常见灾难路径）
  if (
    !options.allowDestructiveShrink &&
    snapshot.length > 0 &&
    effectiveItems.length < snapshot.length
  ) {
    info('[MemorySync] replace 拒绝缩量盖云', {
      ownerId,
      remoteCount: snapshot.length,
      incomingCount: effectiveItems.length,
      rejectedPurgedCount: rejectedPurgedIds.length
    })
    throw new Error('destructive_shrink_denied')
  }

  const { data: backup, error: backupError } = await supabase
    .from('memory_sync_backups')
    .insert({
      owner_id: ownerId,
      item_count: snapshot.length,
      snapshot
    })
    .select('id')
    .single()

  if (backupError || !backup?.id) {
    logErrorMessage('[MemorySync] replace 备份失败', {
      detail: backupError?.message,
      ownerId
    })
    throw new Error('memory_backup_failed')
  }

  // 非破坏顺序：先 upsert 新集 → 校验条数 → 再删不在新集的旧行。
  // 中途 upsert 失败时云端旧集合仍完整（可能多出已写入的新 id，但旧行不丢）。
  if (effectiveItems.length > 0) {
    await upsertMemoryItemsWithDetails(env, effectiveItems, {
      ...(typeof options.upsertBatchSize === 'number'
        ? { batchSize: options.upsertBatchSize }
        : {}),
      ...(typeof options.upsertMaxRetries === 'number'
        ? { maxRetries: options.upsertMaxRetries }
        : {}),
      ...(options.upsertSleep ? { sleep: options.upsertSleep } : {})
    })
  }

  const incomingIds = [...new Set(effectiveItems.map(item => item.id))]
  const verifyBatchSize = MEMORY_SYNC_IN_FILTER_BATCH_SIZE
  let verified = 0
  for (let i = 0; i < incomingIds.length; i += verifyBatchSize) {
    const slice = incomingIds.slice(i, i + verifyBatchSize)
    const { count, error: verifyError } = await supabase
      .from('memory_items')
      .select('id', { count: 'exact', head: true })
      .eq('owner_id', ownerId)
      .in('id', slice)
    if (verifyError || count !== slice.length) {
      logErrorMessage('[MemorySync] replace 校验新集失败', {
        detail: verifyError?.message,
        ownerId,
        expected: slice.length,
        actual: count ?? null
      })
      throw new Error('memory_replace_verify_failed')
    }
    verified += count ?? 0
  }
  if (verified !== incomingIds.length) {
    throw new Error('memory_replace_verify_failed')
  }

  const incomingIdSet = new Set(incomingIds)
  const staleIds = snapshot.map(row => row.id).filter(id => !incomingIdSet.has(id))
  const deleteBatchSize = MEMORY_SYNC_IN_FILTER_BATCH_SIZE
  for (let i = 0; i < staleIds.length; i += deleteBatchSize) {
    const slice = staleIds.slice(i, i + deleteBatchSize)
    const { error: deleteError } = await supabase
      .from('memory_items')
      .delete()
      .eq('owner_id', ownerId)
      .in('id', slice)
    if (deleteError) {
      logErrorMessage('[MemorySync] replace 删除旧行失败', {
        detail: deleteError.message,
        ownerId,
        count: slice.length
      })
      throw new Error('memory_replace_failed')
    }
  }

  if (staleIds.length > 0) {
    await tombstoneMediaRefsForMemoryItems(env, ownerId, staleIds)
  }

  info('[MemorySync] replace 完成', {
    ownerId,
    backupId: backup.id,
    written: effectiveItems.length,
    rejectedPurgedCount: rejectedPurgedIds.length,
    deletedStale: staleIds.length
  })

  return {
    backupId: backup.id,
    written: effectiveItems.length,
    rejectedPurgedCount: rejectedPurgedIds.length,
    rejectedPurgedIds
  }
}

/**
 * 将某次 sync backup 快照写回 memory_items（先再备份当前库）。
 * 用于误盖云后的自救：优先取 **条数最多** 的备份（同条数取最新），
 * 避免「454→5 后再 replace 一次」时 latest=5 反而救不回。
 */
export async function restoreMemoryItemsFromLatestBackup(
  env: Env,
  ownerId: string
): Promise<{ backupId: string; restored: number; safetyBackupId: string }> {
  const supabase = requireClient(env)

  // 先只读元数据选条数最多的备份，再拉单份 snapshot（避免一次拖多份大 JSON）
  const { data: metaRows, error: readMetaError } = await supabase
    .from('memory_sync_backups')
    .select('id, item_count, created_at')
    .eq('owner_id', ownerId)
    .order('item_count', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(20)

  if (readMetaError) {
    logErrorMessage('[MemorySync] 读取备份元数据失败', {
      detail: readMetaError.message,
      ownerId
    })
    throw new Error('memory_backup_read_failed')
  }

  const chosenMeta = (metaRows ?? []).find(row => row?.id)
  if (!chosenMeta?.id) {
    throw new Error('memory_backup_not_found')
  }

  const { data: latest, error: readBackupError } = await supabase
    .from('memory_sync_backups')
    .select('id, snapshot, item_count')
    .eq('id', chosenMeta.id)
    .maybeSingle()

  if (readBackupError) {
    logErrorMessage('[MemorySync] 读取备份快照失败', {
      detail: readBackupError.message,
      ownerId,
      backupId: chosenMeta.id
    })
    throw new Error('memory_backup_read_failed')
  }
  if (!latest?.id || !Array.isArray(latest.snapshot)) {
    throw new Error('memory_backup_not_found')
  }

  const restoredItems: MemoryItem[] = []
  let dropped = 0
  let firstDropDetail: string | undefined
  for (const raw of latest.snapshot as unknown[]) {
    try {
      // 备份里可能是行形状或 MemoryItem；两种都试
      if (raw && typeof raw === 'object' && 'owner_id' in raw) {
        restoredItems.push(rowToMemoryItem(raw as MemoryItemRow))
      } else if (raw && typeof raw === 'object') {
        // 领域对象也可能带非标准小数时间戳，先过 row 归一化路径时不可行 → 宽松 parse
        const candidate = raw as Record<string, unknown>
        restoredItems.push(
          MemoryItemSchema.parse({
            ...candidate,
            ...(typeof candidate.createdAt === 'string'
              ? { createdAt: toIsoDateTime(candidate.createdAt) }
              : {}),
            ...(typeof candidate.updatedAt === 'string'
              ? { updatedAt: toIsoDateTime(candidate.updatedAt) }
              : {}),
            ...(typeof candidate.deletedAt === 'string'
              ? { deletedAt: toIsoDateTime(candidate.deletedAt) }
              : {})
          })
        )
      } else {
        throw new Error('invalid_backup_entry')
      }
    } catch (err) {
      dropped += 1
      if (firstDropDetail == null) {
        firstDropDetail = err instanceof Error ? err.message : String(err)
      }
    }
  }

  if (dropped > 0) {
    logErrorMessage('[MemorySync] 备份条目部分无法解析', {
      ownerId,
      dropped,
      kept: restoredItems.length,
      firstDropDetail
    })
  }

  if (restoredItems.length === 0 && (latest.item_count ?? 0) > 0) {
    throw new Error('memory_backup_unreadable')
  }

  // 恢复本身允许「变多」；当前库先经 replace 再写入（replace 会再做一次安全备份）
  const safety = await replaceMemoryItems(env, ownerId, restoredItems, {
    allowDestructiveShrink: true
  })

  info('[MemorySync] 已从备份恢复', {
    ownerId,
    backupId: latest.id,
    restored: restoredItems.length,
    safetyBackupId: safety.backupId
  })

  return {
    backupId: String(latest.id),
    restored: restoredItems.length,
    safetyBackupId: safety.backupId
  }
}

/**
 * 删除该账号云端全部 Memory、sync 备份与 asset 两表（隐私 P0 · ADR-033 I1）。
 * 不可恢复（备份一并删除）；本机 IndexedDB 由扩展侧决定是否保留。
 * 任一步失败抛错，禁止假成功。
 */
export async function deleteAllCloudMemoryForOwner(
  env: Env,
  ownerId: string
): Promise<{
  deletedItems: number
  deletedBackups: number
  deletedPreferences: number
  deletedBookmarkNotes: number
  deletedNoteEntries: number
  deletedMediaRefs: number
  deletedMediaBlobs: number
  deletedMediaR2Objects: number
}> {
  const supabase = requireClient(env)

  let deletedMediaR2Objects = 0
  try {
    deletedMediaR2Objects = await deleteAllMediaObjectsForOwner(env, ownerId)
  } catch (r2Err) {
    const r2Msg = r2Err instanceof Error ? r2Err.message : String(r2Err)
    logErrorMessage('[MemorySync] 删 R2 媒体前缀失败', { detail: r2Msg, ownerId })
    throw new Error('memory_delete_failed')
  }

  const { count: itemCount, error: countError } = await supabase
    .from('memory_items')
    .select('id', { count: 'exact', head: true })
    .eq('owner_id', ownerId)

  if (countError) {
    logErrorMessage('[MemorySync] 删云端前计数失败', {
      detail: countError.message,
      ownerId
    })
    throw new Error('memory_delete_failed')
  }

  const { count: backupCount, error: backupCountError } = await supabase
    .from('memory_sync_backups')
    .select('id', { count: 'exact', head: true })
    .eq('owner_id', ownerId)

  if (backupCountError) {
    logErrorMessage('[MemorySync] 删备份前计数失败', {
      detail: backupCountError.message,
      ownerId
    })
    throw new Error('memory_delete_failed')
  }

  const { error: deleteItemsError } = await supabase
    .from('memory_items')
    .delete()
    .eq('owner_id', ownerId)
  if (deleteItemsError) {
    logErrorMessage('[MemorySync] 删云端条目失败', {
      detail: deleteItemsError.message,
      ownerId
    })
    throw new Error('memory_delete_failed')
  }

  const { error: deleteBackupsError } = await supabase
    .from('memory_sync_backups')
    .delete()
    .eq('owner_id', ownerId)
  if (deleteBackupsError) {
    logErrorMessage('[MemorySync] 删云端备份失败', {
      detail: deleteBackupsError.message,
      ownerId
    })
    throw new Error('memory_delete_failed')
  }

  const media = await deleteAllMediaDataForOwner(env, ownerId)

  // asset 两表（偏好 + 书签附注）；与 memory 同函数保证 delete-all / delete-account 不漏
  const assets = await deleteAllSyncAssetsForOwner(env, ownerId)

  const deletedItems = itemCount ?? 0
  const deletedBackups = backupCount ?? 0
  info('[MemorySync] 已删除云端记忆', {
    ownerId,
    deletedItems,
    deletedBackups,
    deletedPreferences: assets.deletedPreferences,
    deletedBookmarkNotes: assets.deletedBookmarkNotes,
    deletedNoteEntries: assets.deletedNoteEntries,
    deletedMediaRefs: media.deletedRefs,
    deletedMediaBlobs: media.deletedBlobs,
    deletedMediaR2Objects
  })
  return {
    deletedItems,
    deletedBackups,
    deletedPreferences: assets.deletedPreferences,
    deletedBookmarkNotes: assets.deletedBookmarkNotes,
    deletedNoteEntries: assets.deletedNoteEntries,
    deletedMediaRefs: media.deletedRefs,
    deletedMediaBlobs: media.deletedBlobs,
    deletedMediaR2Objects
  }
}
