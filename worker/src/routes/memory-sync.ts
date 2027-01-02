/**
 * Memory 云同步路由（Phase C 铺路）。
 * 鉴权：Supabase access token；数据面经 service role。
 * 写/拉路径另需有效 Pro；status / delete-all（隐私删云）仅需登录。
 */

import { Hono } from 'hono'
import { z } from 'zod'

import {
  getMemorySyncStatus,
  pullMemoryItemsPage,
  replaceMemoryItems,
  restoreMemoryItemsFromLatestBackup,
  deleteAllCloudMemoryForOwner,
  MemoryUpsertPartialError,
  upsertMemoryItemsWithDetails
} from '../data-access/memory-items'
import { getSyncAssetStatus, pullSyncAssets, upsertSyncAssets } from '../data-access/sync-assets'
import { upsertSyncDeviceWatermark } from '../data-access/sync-devices'
import { deviceAuth } from '../middleware/device-auth'
import {
  MEMORY_SYNC_BATCH_MAX,
  MEMORY_SYNC_PULL_MAX,
  MEMORY_SYNC_REPLACE_MAX,
  MemoryItemSchema,
  MemoryPullCursorSchema,
  type MemoryItem
} from '../schemas/memory-item'
import {
  BookmarkNoteAssetSchema,
  NoteEntryAssetSchema,
  UserPreferenceAssetSchema,
  type BookmarkNoteAsset,
  type NoteEntryAsset,
  type UserPreferenceAsset
} from '../schemas/sync-asset'
import { denyUnlessActivePro } from '../services/memory/require-pro-for-sync'
import { enforceSyncWriteRateLimit } from '../services/sync/sync-write-rate-limit'
import type { Env } from '../types/env'
import { error as logErrorMessage, info } from '../utils/logger'

type SyncVars = {
  Bindings: Env
  Variables: {
    deviceId?: string
    supabaseUserId: string
    supabaseAccessToken: string
    supabaseUserEmail: string | null
  }
}

export const memorySyncRouter = new Hono<SyncVars>()

memorySyncRouter.use('*', deviceAuth())

/** pull / push / replace / restore 须有效 Pro。 */
async function requireProForSync(c: {
  env: Env
  get: (key: 'supabaseUserId') => string
  json: (body: unknown, status?: number) => Response
}): Promise<Response | null> {
  const userId = c.get('supabaseUserId')
  const denied = await denyUnlessActivePro(c.env, userId)
  if (denied) {
    info('[MemorySync] Pro 门禁拒绝', {
      userId,
      error: denied.error,
      status: denied.status,
      ...('reasonCode' in denied ? { reasonCode: denied.reasonCode } : {})
    })
    return c.json(
      {
        error: denied.error,
        ...('reasonCode' in denied ? { reasonCode: denied.reasonCode } : {})
      },
      denied.status
    )
  }
  return null
}

const PushBodySchema = z.object({
  items: z.array(MemoryItemSchema).max(MEMORY_SYNC_BATCH_MAX)
})

const ReplaceBodySchema = z.object({
  items: z.array(MemoryItemSchema).max(MEMORY_SYNC_REPLACE_MAX),
  /** 允许写入条数少于云端现有（仅显式危险路径） */
  allowDestructiveShrink: z.boolean().optional()
})

const AssetsPushBodySchema = z.object({
  preference: UserPreferenceAssetSchema.optional(),
  bookmarkNotes: z.array(BookmarkNoteAssetSchema).max(MEMORY_SYNC_BATCH_MAX).optional(),
  noteEntries: z.array(NoteEntryAssetSchema).max(MEMORY_SYNC_BATCH_MAX).optional()
})

/** 拒绝非本人 ownerId 的条目。 */
function assertOwnerItems(userId: string, items: MemoryItem[]): MemoryItem[] | null {
  for (const item of items) {
    if (item.ownerId !== userId) {
      return null
    }
  }
  return items
}

/** asset 行 owner 校验；任一行不匹配 → 整批拒绝（service role 绕 RLS，不能只靠 RLS）。 */
function assertOwnerAssets(
  userId: string,
  preference: UserPreferenceAsset | undefined,
  notes: BookmarkNoteAsset[],
  noteEntries: NoteEntryAsset[]
): boolean {
  if (preference && preference.ownerId !== userId) return false
  for (const note of notes) {
    if (note.ownerId !== userId) return false
  }
  for (const entry of noteEntries) {
    if (entry.ownerId !== userId) return false
  }
  return true
}

/** GET /api/memory/sync/status */
memorySyncRouter.get('/status', async c => {
  const userId = c.get('supabaseUserId')
  try {
    const status = await getMemorySyncStatus(c.env, userId)
    /**
     * assets：两表真实计数成功才返回对象（空表为 0 = 云端存在数，非 pending）。
     * 查询失败（如 migration 未上生产）→ assets=null（未知）；禁止填 0；摘录 status 仍成功。
     * 消费方禁止把缺失或 null 当 0。
     */
    let assets: Awaited<ReturnType<typeof getSyncAssetStatus>> | null = null
    try {
      assets = await getSyncAssetStatus(c.env, userId)
    } catch (assetErr) {
      const assetMsg = assetErr instanceof Error ? assetErr.message : String(assetErr)
      logErrorMessage('[MemorySync] status assets 失败（隔离为 null）', {
        detail: assetMsg,
        userId
      })
      assets = null
    }
    info('[MemorySync] status', {
      userId,
      remoteCount: status.remoteCount,
      assetsAvailable: assets != null
    })
    return c.json({ success: true, data: { ...status, assets } })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logErrorMessage('[MemorySync] status 异常', { detail: msg, userId })
    return c.json({ error: msg === 'supabase_not_configured' ? msg : 'memory_status_failed' }, 500)
  }
})

/** POST /api/memory/sync/pull — (updated_at,id) 游标单页；客户端循环至 hasMore=false */
memorySyncRouter.post('/pull', async c => {
  const denied = await requireProForSync(c)
  if (denied) return denied

  const userId = c.get('supabaseUserId')
  let body: unknown = {}
  try {
    const raw = await c.req.json()
    body = raw
  } catch {
    body = {}
  }

  const PullBodySchema = z.object({
    /** 无 cursor 时：updated_at 严格大于该 ISO（兼容旧水位 / 增量窗） */
    since: z.string().datetime().optional(),
    /** 排他游标下界；优先于 since */
    cursor: MemoryPullCursorSchema.optional()
  })
  const parsed = PullBodySchema.safeParse(body ?? {})
  if (!parsed.success) {
    return c.json({ error: 'invalid_payload', issues: parsed.error.issues }, 400)
  }

  try {
    const pulled = await pullMemoryItemsPage(c.env, userId, {
      ...(parsed.data.cursor ? { cursor: parsed.data.cursor } : {}),
      ...(!parsed.data.cursor && parsed.data.since ? { since: parsed.data.since } : {})
    })
    // 安全阀：单页不得超过 MEMORY_SYNC_PULL_MAX（= PAGE_SIZE）
    if (pulled.items.length > MEMORY_SYNC_PULL_MAX) {
      logErrorMessage('[MemorySync] pull 单页超安全阀', {
        userId,
        count: pulled.items.length,
        max: MEMORY_SYNC_PULL_MAX
      })
      return c.json({ error: 'memory_pull_page_overflow' }, 500)
    }
    info('[MemorySync] pull', {
      userId,
      count: pulled.items.length,
      droppedCount: pulled.droppedCount,
      hasMore: pulled.hasMore,
      since: parsed.data.since ?? null,
      cursor: parsed.data.cursor ?? null
    })
    return c.json({
      success: true,
      data: {
        items: pulled.items,
        droppedCount: pulled.droppedCount,
        nextCursor: pulled.nextCursor,
        hasMore: pulled.hasMore
      }
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logErrorMessage('[MemorySync] pull 异常', { detail: msg, userId })
    if (msg === 'supabase_not_configured') {
      return c.json({ error: msg }, 500)
    }
    if (msg === 'memory_pull_count_mismatch') {
      return c.json({ error: msg }, 500)
    }
    return c.json({ error: 'memory_pull_failed' }, 500)
  }
})

/** POST /api/memory/sync/push — 批量 upsert */
memorySyncRouter.post('/push', async c => {
  const denied = await requireProForSync(c)
  if (denied) return denied
  const limited = await enforceSyncWriteRateLimit(c, 'memory_sync_push')
  if (limited) return limited

  const userId = c.get('supabaseUserId')
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: 'invalid_json' }, 400)
  }

  const parsed = PushBodySchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ error: 'invalid_payload', issues: parsed.error.issues }, 400)
  }

  const items = assertOwnerItems(userId, parsed.data.items)
  if (!items) {
    return c.json({ error: 'owner_mismatch' }, 403)
  }

  try {
    const result = await upsertMemoryItemsWithDetails(c.env, items)
    return c.json({ success: true, data: result })
  } catch (err) {
    if (err instanceof MemoryUpsertPartialError) {
      logErrorMessage('[MemorySync] push 部分失败', {
        userId,
        written: err.written,
        confirmedCount: err.confirmedCount,
        failedCount: err.failedCount,
        requested: err.requested,
        failedOffset: err.failedOffset
      })
      return c.json(
        {
          error: 'memory_upsert_partial_failed',
          written: err.written,
          confirmedCount: err.confirmedCount,
          failedCount: err.failedCount,
          requested: err.requested,
          failedOffset: err.failedOffset
        },
        500
      )
    }
    const msg = err instanceof Error ? err.message : String(err)
    logErrorMessage('[MemorySync] push 异常', { detail: msg, userId })
    if (msg === 'memory_upsert_owner_mismatch') {
      return c.json({ error: 'owner_mismatch' }, 403)
    }
    return c.json({ error: msg === 'supabase_not_configured' ? msg : 'memory_upsert_failed' }, 500)
  }
})

/**
 * POST /api/memory/sync/replace
 * 备份后用请求体全集替换云端（支撑本机覆盖云端）。
 */
memorySyncRouter.post('/replace', async c => {
  const denied = await requireProForSync(c)
  if (denied) return denied
  const limited = await enforceSyncWriteRateLimit(c, 'memory_sync_replace')
  if (limited) return limited

  const userId = c.get('supabaseUserId')
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: 'invalid_json' }, 400)
  }

  const parsed = ReplaceBodySchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ error: 'invalid_payload', issues: parsed.error.issues }, 400)
  }

  const items = assertOwnerItems(userId, parsed.data.items)
  if (!items) {
    return c.json({ error: 'owner_mismatch' }, 403)
  }

  try {
    const result = await replaceMemoryItems(c.env, userId, items, {
      ...(parsed.data.allowDestructiveShrink === true ? { allowDestructiveShrink: true } : {})
    })
    return c.json({ success: true, data: result })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (msg === 'empty_local_replace_denied' || msg === 'destructive_shrink_denied') {
      return c.json({ error: msg }, 409)
    }
    logErrorMessage('[MemorySync] replace 异常', { detail: msg, userId })
    const code =
      msg === 'supabase_not_configured' ||
      msg === 'memory_backup_failed' ||
      msg === 'memory_replace_count_mismatch'
        ? msg
        : 'memory_replace_failed'
    return c.json({ error: code }, 500)
  }
})

/**
 * POST /api/memory/sync/restore-latest-backup
 * 用该账号最近一次 replace 前备份覆盖云端（误盖云自救）。
 */
memorySyncRouter.post('/restore-latest-backup', async c => {
  const denied = await requireProForSync(c)
  if (denied) return denied
  const limited = await enforceSyncWriteRateLimit(c, 'memory_sync_restore_backup')
  if (limited) return limited

  const userId = c.get('supabaseUserId')
  try {
    const result = await restoreMemoryItemsFromLatestBackup(c.env, userId)
    return c.json({ success: true, data: result })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    if (
      msg === 'memory_backup_not_found' ||
      msg === 'memory_backup_unreadable' ||
      msg === 'memory_backup_read_failed'
    ) {
      return c.json({ error: msg }, 404)
    }
    logErrorMessage('[MemorySync] restore backup 异常', { detail: msg, userId })
    return c.json({ error: msg === 'supabase_not_configured' ? msg : 'memory_restore_failed' }, 500)
  }
})

/**
 * POST /api/memory/sync/delete-all
 * 删除该账号云端 Memory、sync 备份与 asset 两表（隐私 P0；不可恢复 · ADR-033 I1）。
 */
memorySyncRouter.post('/delete-all', async c => {
  const userId = c.get('supabaseUserId')
  try {
    const result = await deleteAllCloudMemoryForOwner(c.env, userId)
    return c.json({ success: true, data: result })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logErrorMessage('[MemorySync] delete-all 异常', { detail: msg, userId })
    return c.json({ error: msg === 'supabase_not_configured' ? msg : 'memory_delete_failed' }, 500)
  }
})

/**
 * POST /api/memory/sync/assets/pull
 * 偏好恒返回当前行（含墓碑）或 null（单例自愈，不受 since）；附注按 since 严格大于过滤。
 */
memorySyncRouter.post('/assets/pull', async c => {
  const denied = await requireProForSync(c)
  if (denied) return denied

  const userId = c.get('supabaseUserId')
  let body: unknown = {}
  try {
    const raw = await c.req.json()
    body = raw
  } catch {
    body = {}
  }

  const PullBodySchema = z.object({
    since: z.string().datetime().optional()
  })
  const parsed = PullBodySchema.safeParse(body ?? {})
  if (!parsed.success) {
    return c.json({ error: 'invalid_payload', issues: parsed.error.issues }, 400)
  }

  try {
    const data = await pullSyncAssets(c.env, userId, MEMORY_SYNC_PULL_MAX, {
      ...(parsed.data.since ? { since: parsed.data.since } : {})
    })
    info('[MemorySync] assets pull', {
      userId,
      hasPreference: data.preference != null,
      bookmarkNoteCount: data.bookmarkNotes.length,
      noteEntryCount: data.noteEntries.length,
      since: parsed.data.since ?? null
    })
    return c.json({ success: true, data })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logErrorMessage('[MemorySync] assets pull 异常', { detail: msg, userId })
    if (msg === 'supabase_not_configured') {
      return c.json({ error: msg }, 500)
    }
    if (msg === 'asset_pull_limit_exceeded') {
      return c.json({ error: msg }, 413)
    }
    if (msg === 'asset_pull_count_mismatch') {
      return c.json({ error: msg }, 500)
    }
    return c.json({ error: 'asset_pull_failed' }, 500)
  }
})

/**
 * POST /api/memory/sync/assets/push
 * 盲 upsert；preference / bookmarkNotes / noteEntries 至少其一非空。
 */
memorySyncRouter.post('/assets/push', async c => {
  const denied = await requireProForSync(c)
  if (denied) return denied
  const limited = await enforceSyncWriteRateLimit(c, 'memory_sync_assets_push')
  if (limited) return limited

  const userId = c.get('supabaseUserId')
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: 'invalid_json' }, 400)
  }

  const parsed = AssetsPushBodySchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ error: 'invalid_payload', issues: parsed.error.issues }, 400)
  }

  const preference = parsed.data.preference
  const bookmarkNotes = parsed.data.bookmarkNotes ?? []
  const noteEntries = parsed.data.noteEntries ?? []
  const hasPreference = preference != null
  if (!hasPreference && bookmarkNotes.length === 0 && noteEntries.length === 0) {
    return c.json({ error: 'invalid_payload' }, 400)
  }

  if (!assertOwnerAssets(userId, preference, bookmarkNotes, noteEntries)) {
    return c.json({ error: 'owner_mismatch' }, 403)
  }

  try {
    const written = await upsertSyncAssets(c.env, {
      ...(preference ? { preference } : {}),
      ...(bookmarkNotes.length > 0 ? { bookmarkNotes } : {}),
      ...(noteEntries.length > 0 ? { noteEntries } : {})
    })
    info('[MemorySync] assets push', {
      userId,
      writtenPreferences: written.writtenPreferences,
      writtenBookmarkNotes: written.writtenBookmarkNotes,
      writtenNoteEntries: written.writtenNoteEntries,
      rejectedPurgedCount: written.rejectedPurgedCount
    })
    return c.json({ success: true, data: { written } })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logErrorMessage('[MemorySync] assets push 异常', { detail: msg, userId })
    if (msg === 'asset_upsert_owner_mismatch') {
      return c.json({ error: 'owner_mismatch' }, 403)
    }
    return c.json({ error: msg === 'supabase_not_configured' ? msg : 'asset_upsert_failed' }, 500)
  }
})

const DeviceWatermarkBodySchema = z.object({
  lastPullWatermark: z.string().datetime(),
  deviceId: z.string().min(1).max(128).optional(),
  ownerId: z.string().uuid().optional()
})

/**
 * POST /api/memory/sync/device/watermark
 * 扩展 pull 成功后上报设备水位；鉴权复用 device token 身份并校验 owner。
 */
memorySyncRouter.post('/device/watermark', async c => {
  const denied = await requireProForSync(c)
  if (denied) return denied
  const limited = await enforceSyncWriteRateLimit(c, 'memory_sync_device_watermark')
  if (limited) return limited

  const userId = c.get('supabaseUserId')
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: 'invalid_json' }, 400)
  }

  const parsed = DeviceWatermarkBodySchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ error: 'invalid_payload', issues: parsed.error.issues }, 400)
  }

  if (parsed.data.ownerId && parsed.data.ownerId !== userId) {
    return c.json({ error: 'owner_mismatch' }, 403)
  }

  const authDeviceId = c.get('deviceId')
  const deviceId = (authDeviceId && authDeviceId.trim()) || parsed.data.deviceId?.trim() || ''
  if (!deviceId) {
    return c.json({ error: 'invalid_payload' }, 400)
  }

  try {
    const data = await upsertSyncDeviceWatermark(c.env, {
      ownerId: userId,
      deviceId,
      lastPullWatermark: parsed.data.lastPullWatermark
    })
    return c.json({ success: true, data })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logErrorMessage('[MemorySync] device watermark 上报异常', { detail: msg, userId, deviceId })
    return c.json(
      { error: msg === 'supabase_not_configured' ? msg : 'sync_device_watermark_failed' },
      500
    )
  }
})
