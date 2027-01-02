/**
 * Worker Cloud Memory 同步 HTTP 客户端（仅 Background 调用）。
 */

import type { MemoryPullCursor } from '@/core/identity/sync-prefs'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  reportLinkFailure,
  reportLinkSuccess
} from '@/infrastructure/dev-hooks/report-link-outcome'
import {
  classifyFetchFailure,
  httpFetchFailure,
  invalidResponseFetchFailure,
  parseRetryAfterMs
} from '@/infrastructure/logging/fetch-failure'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { WORKER_ROUTES } from '@yiveno/types'

function getApiBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL?.trim()
  return fromEnv ? fromEnv.replace(/\/$/, '') : 'http://localhost:8787'
}

/** 云同步 HTTP 超时（避免永久挂死）；超时走既有 classifyFetchFailure → timeout。 */
export const MEMORY_SYNC_FETCH_TIMEOUT_MS = 30_000

/**
 * v1：embedding 仅本机；上云前剥离，避免大向量同步与跨端模型不一致。
 * 同剥：`embeddingModel` / `embeddingDim` / `embeddingTextVersion`。
 * 本机派生索引键（`savedAt` / `activeUpdatedAt` / `activeSavedAt` / 摘录 `payload.dedupeSourceKey`）
 * 亦不上云（Worker schema 不含这些字段；拉回由落盘入口 normalizeMemoryItemForPersist 补键）。
 * pull 回来的条目若无向量，由本机无感维护异步回填。
 */
export function stripLocalOnlyClueFieldsForCloud(item: MemoryItem): MemoryItem {
  const clues = { ...item.clues }
  delete clues.embedding
  delete clues.embeddingModel
  delete clues.embeddingDim
  delete clues.embeddingTextVersion
  const {
    savedAt: _dropSavedAt,
    activeUpdatedAt: _dropActiveUpdatedAt,
    activeSavedAt: _dropActiveSavedAt,
    ...baseItem
  } = item
  if (baseItem.type === 'text_excerpt') {
    const payload = { ...baseItem.payload }
    delete payload.dedupeSourceKey
    return {
      ...baseItem,
      clues,
      payload
    }
  }
  return {
    ...baseItem,
    clues
  }
}

/**
 * status.assets：云端存在数（未软删行数），不是 pending。
 * 缺失（旧 Worker）或显式 null = 未知/不可用；消费方禁止当 0（ADR-033 I2）。
 */
export type SyncAssetsStatusData = {
  preferenceCount: number
  bookmarkNoteCount: number
  /** 可选：旧 Worker 可能缺此字段 */
  noteEntryCount?: number
  latestAssetUpdatedAt: string | null
}

export interface SyncStatusData {
  remoteCount: number
  latestUpdatedAt: string | null
  /** 可选；缺失或 null = 未知，禁止当 0 */
  assets?: SyncAssetsStatusData | null
}

/** 云端亲写偏好 asset 行（与 Worker schema 对齐；批 B 才消费）。 */
export type UserPreferenceAssetPayload = {
  id: string
  ownerId: string
  text: string | null
  source: string
  sourceLabel?: string
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}

/** 云端书签附注 asset 行（与 Worker schema 对齐；批 C 才消费）。 */
export type BookmarkNoteAssetPayload = {
  ownerId: string
  urlKey: string
  url: string
  note: string | null
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
}

/** 云端附注时间轴节点 asset 行（ADR-034）。 */
export type NoteEntryAssetPayload = {
  id: string
  ownerId: string
  anchorKind: 'memory_item' | 'bookmark_url'
  memoryItemId: string | null
  urlKey: string | null
  url: string | null
  body: string | null
  createdAt: string
  updatedAt: string
  deletedAt?: string | null
  origin: string
}

export type SyncAssetsPullData = {
  preference: UserPreferenceAssetPayload | null
  bookmarkNotes: BookmarkNoteAssetPayload[]
  noteEntries: NoteEntryAssetPayload[]
}

export type SyncAssetsPushResult = {
  written: {
    writtenPreferences: number
    writtenBookmarkNotes: number
    writtenNoteEntries?: number
  }
}

/** delete-all / delete-account 响应；新字段可选以兼容旧 Worker。 */
export type CloudDeleteCounts = {
  deletedItems: number
  deletedBackups: number
  deletedPreferences?: number
  deletedBookmarkNotes?: number
  deletedNoteEntries?: number
}

interface ApiSuccess<T> {
  success: true
  data: T
}

async function memorySyncFetch<T>(
  path: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const url = `${getApiBaseUrl()}/api/memory/sync${path}`
  let response: Response
  try {
    response = await fetch(url, {
      ...init,
      signal: init?.signal ?? AbortSignal.timeout(MEMORY_SYNC_FETCH_TIMEOUT_MS),
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${accessToken}`,
        ...(init?.headers ?? {})
      }
    })
  } catch (error) {
    throw classifyFetchFailure(error, url)
  }

  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const errorCode =
      typeof body === 'object' &&
      body !== null &&
      'error' in body &&
      typeof (body as { error: unknown }).error === 'string'
        ? (body as { error: string }).error
        : `http_${response.status}`
    const bodyObj =
      typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : null
    const confirmedCount =
      bodyObj &&
      typeof bodyObj.confirmedCount === 'number' &&
      Number.isFinite(bodyObj.confirmedCount)
        ? Math.max(0, Math.floor(bodyObj.confirmedCount))
        : undefined
    const written =
      bodyObj && typeof bodyObj.written === 'number' && Number.isFinite(bodyObj.written)
        ? Math.max(0, Math.floor(bodyObj.written))
        : undefined
    const failedCount =
      bodyObj && typeof bodyObj.failedCount === 'number' && Number.isFinite(bodyObj.failedCount)
        ? Math.max(0, Math.floor(bodyObj.failedCount))
        : undefined
    const headerRetryAfterMs = parseRetryAfterMs(response.headers?.get('retry-after') ?? null)
    const bodyRetryAfterMs =
      bodyObj &&
      typeof bodyObj.retryAfterSeconds === 'number' &&
      Number.isFinite(bodyObj.retryAfterSeconds) &&
      bodyObj.retryAfterSeconds > 0
        ? Math.floor(bodyObj.retryAfterSeconds * 1000)
        : undefined
    const retryAfterMs = headerRetryAfterMs ?? bodyRetryAfterMs
    throw httpFetchFailure(url, response.status, errorCode, {
      ...(confirmedCount !== undefined ? { confirmedCount } : {}),
      ...(written !== undefined ? { written } : {}),
      ...(failedCount !== undefined ? { failedCount } : {}),
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {})
    })
  }

  if (
    typeof body !== 'object' ||
    body === null ||
    !('success' in body) ||
    (body as { success: unknown }).success !== true ||
    !('data' in body)
  ) {
    throw invalidResponseFetchFailure(url, response.status, 'invalid_sync_response')
  }

  return (body as ApiSuccess<T>).data
}

/** 查询云端计数。 */
export async function fetchRemoteSyncStatus(accessToken: string): Promise<SyncStatusData> {
  const startedAt = flowStart('MemorySync', '查询云端 status')
  try {
    const data = await memorySyncFetch<SyncStatusData>('/status', accessToken, {
      method: 'GET'
    })
    flowOk('MemorySync', '查询云端 status', startedAt, {
      remoteCount: data.remoteCount
    })
    return data
  } catch (error) {
    flowFail('MemorySync', '查询云端 status', startedAt, error)
    throw error
  }
}

/** 单页 pull 响应（与 Worker 游标协议对齐）。 */
export type PullRemoteMemoryPageResult = {
  items: MemoryItem[]
  nextCursor: MemoryPullCursor | null
  hasMore: boolean
}

/**
 * 拉取云端单页（since / cursor）。
 * 服务端 droppedCount>0 → 抛错 fail-closed；条数与 count 不一致由 Worker 抛错透传。
 */
export async function pullRemoteMemoryItemsPage(
  accessToken: string,
  options: { since?: string; cursor?: MemoryPullCursor } = {}
): Promise<PullRemoteMemoryPageResult> {
  const startedAt = flowStart('MemorySync', 'pull 云端页', {
    since: options.since ?? null,
    cursor: options.cursor ?? null
  })
  try {
    const data = await memorySyncFetch<{
      items: MemoryItem[]
      droppedCount?: number
      nextCursor?: MemoryPullCursor | null
      hasMore?: boolean
    }>('/pull', accessToken, {
      method: 'POST',
      body: JSON.stringify({
        ...(options.cursor
          ? { cursor: options.cursor }
          : options.since
            ? { since: options.since }
            : {})
      })
    })
    const droppedCount =
      typeof data.droppedCount === 'number' && Number.isFinite(data.droppedCount)
        ? Math.max(0, Math.floor(data.droppedCount))
        : 0
    if (droppedCount > 0) {
      throw new Error(`pull_row_dropped:${droppedCount}`)
    }
    const hasMore = data.hasMore === true
    const nextCursor =
      hasMore &&
      data.nextCursor &&
      typeof data.nextCursor.updatedAt === 'string' &&
      typeof data.nextCursor.id === 'string'
        ? data.nextCursor
        : null
    if (hasMore && !nextCursor) {
      throw new Error('pull_missing_next_cursor')
    }
    flowOk('MemorySync', 'pull 云端页', startedAt, {
      count: data.items.length,
      hasMore,
      droppedCount: 0
    })
    if (import.meta.env.DEV) {
      reportLinkSuccess('sync-pull')
    }
    return {
      items: data.items,
      nextCursor,
      hasMore
    }
  } catch (error) {
    flowFail('MemorySync', 'pull 云端页', startedAt, error)
    if (import.meta.env.DEV) {
      reportLinkFailure('sync-pull', error)
    }
    throw error
  }
}

/**
 * 拉取云端（可带 since / 续拉 cursor）；内部循环至 hasMore=false。
 * merge/replace/flush 等整包路径用；增量同步优先逐页 merge（见 runIncrementalMemorySync）。
 */
export async function pullRemoteMemoryItems(
  accessToken: string,
  options: { since?: string; cursor?: MemoryPullCursor } = {}
): Promise<MemoryItem[]> {
  const startedAt = flowStart('MemorySync', 'pull 云端', {
    since: options.since ?? null,
    cursor: options.cursor ?? null
  })
  try {
    const all: MemoryItem[] = []
    let cursor = options.cursor
    let since = cursor ? undefined : options.since
    let guard = 0
    for (;;) {
      const page = await pullRemoteMemoryItemsPage(accessToken, {
        ...(cursor ? { cursor } : {}),
        ...(!cursor && since ? { since } : {})
      })
      all.push(...page.items)
      if (!page.hasMore || !page.nextCursor) {
        break
      }
      cursor = page.nextCursor
      since = undefined
      guard += 1
      if (guard > 100_000) {
        throw new Error('pull_page_guard_exceeded')
      }
    }
    flowOk('MemorySync', 'pull 云端', startedAt, {
      count: all.length,
      pages: guard + 1,
      droppedCount: 0
    })
    return all
  } catch (error) {
    flowFail('MemorySync', 'pull 云端', startedAt, error)
    throw error
  }
}

/** push 分片完成后的真实进度回调（processed=已成功条数累计，total=本轮待推总数）。 */
export type MemorySyncPushBatchProgress = {
  processed: number
  total: number
}

/**
 * 扩展 HTTP /push 切片；与 Worker `MEMORY_SYNC_IN_FILTER_BATCH_SIZE`（200）对齐。
 * 单次 HTTP body 仍可至 MEMORY_SYNC_BATCH_MAX=2000，但客户端主动按 200 切，
 * 避免服务端一次 `.in(id)` 超 PostgREST/Warp header 上限。
 */
export const MEMORY_SYNC_PUSH_BATCH_SIZE = 200 as const

/**
 * 单次 HTTP /push（调用方负责切片与隔离策略）。
 * 成功返回 written；失败抛 FetchFailureError。
 */
export async function pushRemoteMemoryItemsHttpBatch(
  accessToken: string,
  items: readonly MemoryItem[]
): Promise<{ written: number; rejectedPurgedCount?: number; rejectedPurgedIds?: string[] }> {
  if (items.length === 0) {
    return { written: 0, rejectedPurgedCount: 0 }
  }
  const slice = items.map(stripLocalOnlyClueFieldsForCloud)
  return memorySyncFetch<{
    written: number
    rejectedPurgedCount?: number
    rejectedPurgedIds?: string[]
  }>('/push', accessToken, {
    method: 'POST',
    body: JSON.stringify({ items: slice })
  })
}

/** 批量 upsert 到云端（增量上云，非整侧 replace）；自动按 200 批切开。 */
export async function pushRemoteMemoryItems(
  accessToken: string,
  items: MemoryItem[],
  options?: {
    /** 每批 HTTP 成功后回调；禁止用于估算/定时推进 */
    onBatchProgress?: (progress: MemorySyncPushBatchProgress) => void | Promise<void>
  }
): Promise<{ written: number }> {
  const startedAt = flowStart('MemorySync', 'push 云端', { count: items.length })
  try {
    if (items.length === 0) {
      flowOk('MemorySync', 'push 云端', startedAt, { written: 0 })
      return { written: 0 }
    }

    const total = items.length
    let written = 0
    for (let i = 0; i < items.length; i += MEMORY_SYNC_PUSH_BATCH_SIZE) {
      const slice = items.slice(i, i + MEMORY_SYNC_PUSH_BATCH_SIZE)
      const data = await pushRemoteMemoryItemsHttpBatch(accessToken, slice)
      written += data.written
      if (options?.onBatchProgress) {
        await options.onBatchProgress({ processed: written, total })
      }
    }
    flowOk('MemorySync', 'push 云端', startedAt, { written })
    if (import.meta.env.DEV) {
      reportLinkSuccess('sync-push')
    }
    return { written }
  } catch (error) {
    flowFail('MemorySync', 'push 云端', startedAt, error)
    if (import.meta.env.DEV) {
      reportLinkFailure('sync-push', error)
    }
    throw error
  }
}

/** 用本机全集替换云端。 */
export async function replaceRemoteWithLocalItems(
  accessToken: string,
  items: MemoryItem[],
  options: { allowDestructiveShrink?: boolean } = {}
): Promise<{
  backupId: string
  written: number
  rejectedPurgedCount?: number
  rejectedPurgedIds?: string[]
}> {
  const startedAt = flowStart('MemorySync', 'replace 云端（本机为准）', {
    count: items.length,
    allowDestructiveShrink: options.allowDestructiveShrink === true
  })
  try {
    const cloudItems = items.map(stripLocalOnlyClueFieldsForCloud)
    const data = await memorySyncFetch<{
      backupId: string
      written: number
      rejectedPurgedCount?: number
      rejectedPurgedIds?: string[]
    }>('/replace', accessToken, {
      method: 'POST',
      body: JSON.stringify({
        items: cloudItems,
        ...(options.allowDestructiveShrink === true ? { allowDestructiveShrink: true } : {})
      })
    })
    flowOk('MemorySync', 'replace 云端（本机为准）', startedAt, data)
    return data
  } catch (error) {
    flowFail('MemorySync', 'replace 云端（本机为准）', startedAt, error)
    throw error
  }
}

export async function deleteRemoteCloudMemory(accessToken: string): Promise<CloudDeleteCounts> {
  const startedAt = flowStart('MemorySync', 'delete-all 云端')
  try {
    const data = await memorySyncFetch<CloudDeleteCounts>('/delete-all', accessToken, {
      method: 'POST',
      body: '{}'
    })
    flowOk('MemorySync', 'delete-all 云端', startedAt, {
      deletedItems: data.deletedItems,
      deletedBackups: data.deletedBackups,
      deletedPreferences: data.deletedPreferences ?? null,
      deletedBookmarkNotes: data.deletedBookmarkNotes ?? null
    })
    return data
  } catch (error) {
    flowFail('MemorySync', 'delete-all 云端', startedAt, error)
    throw error
  }
}

/**
 * 删除账号：Worker 清云端 Memory/asset 并注销 Auth。
 * 响应 shape 与 memory sync 一致（success + data）。
 */
export async function deleteRemoteAccount(accessToken: string): Promise<CloudDeleteCounts> {
  const startedAt = flowStart('Account', 'delete 账号')
  const url = `${getApiBaseUrl()}${WORKER_ROUTES.ACCOUNT_DELETE}`
  try {
    let response: Response
    try {
      response = await fetch(url, {
        method: 'POST',
        signal: AbortSignal.timeout(MEMORY_SYNC_FETCH_TIMEOUT_MS),
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${accessToken}`
        },
        body: '{}'
      })
    } catch (error) {
      throw classifyFetchFailure(error, url)
    }

    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const errorCode =
        typeof body === 'object' &&
        body !== null &&
        'error' in body &&
        typeof (body as { error: unknown }).error === 'string'
          ? (body as { error: string }).error
          : `http_${response.status}`
      throw httpFetchFailure(url, response.status, errorCode)
    }

    if (
      typeof body !== 'object' ||
      body === null ||
      !('success' in body) ||
      (body as { success: unknown }).success !== true ||
      !('data' in body)
    ) {
      throw invalidResponseFetchFailure(url, response.status, 'invalid_account_delete_response')
    }

    const data = (body as ApiSuccess<CloudDeleteCounts>).data
    flowOk('Account', 'delete 账号', startedAt, {
      deletedItems: data.deletedItems,
      deletedBackups: data.deletedBackups,
      deletedPreferences: data.deletedPreferences ?? null,
      deletedBookmarkNotes: data.deletedBookmarkNotes ?? null
    })
    return data
  } catch (error) {
    flowFail('Account', 'delete 账号', startedAt, error)
    throw error
  }
}

/**
 * 拉取云端 asset（偏好 + 书签附注投影 + 时间轴节点）。
 */
export async function pullRemoteSyncAssets(
  accessToken: string,
  options: { since?: string } = {}
): Promise<SyncAssetsPullData> {
  const startedAt = flowStart('MemorySync', 'pull 云端 asset', {
    since: options.since ?? null
  })
  try {
    const data = await memorySyncFetch<SyncAssetsPullData>('/assets/pull', accessToken, {
      method: 'POST',
      body: JSON.stringify({
        ...(options.since ? { since: options.since } : {})
      })
    })
    // 旧 Worker 可能缺 noteEntries；本机按空数组兼容
    const normalized: SyncAssetsPullData = {
      preference: data.preference,
      bookmarkNotes: data.bookmarkNotes ?? [],
      noteEntries: data.noteEntries ?? []
    }
    flowOk('MemorySync', 'pull 云端 asset', startedAt, {
      hasPreference: normalized.preference != null,
      bookmarkNoteCount: normalized.bookmarkNotes.length,
      noteEntryCount: normalized.noteEntries.length
    })
    return normalized
  } catch (error) {
    flowFail('MemorySync', 'pull 云端 asset', startedAt, error)
    throw error
  }
}

/**
 * 推送云端 asset（偏好 + 书签附注投影 + 时间轴节点）。
 */
export async function pushRemoteSyncAssets(
  accessToken: string,
  payload: {
    preference?: UserPreferenceAssetPayload
    bookmarkNotes?: BookmarkNoteAssetPayload[]
    noteEntries?: NoteEntryAssetPayload[]
  }
): Promise<SyncAssetsPushResult> {
  const startedAt = flowStart('MemorySync', 'push 云端 asset', {
    hasPreference: payload.preference != null,
    bookmarkNoteCount: payload.bookmarkNotes?.length ?? 0,
    noteEntryCount: payload.noteEntries?.length ?? 0
  })
  try {
    const data = await memorySyncFetch<{
      written: SyncAssetsPushResult['written']
    }>('/assets/push', accessToken, {
      method: 'POST',
      body: JSON.stringify({
        ...(payload.preference ? { preference: payload.preference } : {}),
        ...(payload.bookmarkNotes && payload.bookmarkNotes.length > 0
          ? { bookmarkNotes: payload.bookmarkNotes }
          : {}),
        ...(payload.noteEntries && payload.noteEntries.length > 0
          ? { noteEntries: payload.noteEntries }
          : {})
      })
    })
    flowOk('MemorySync', 'push 云端 asset', startedAt, {
      writtenPreferences: data.written.writtenPreferences,
      writtenBookmarkNotes: data.written.writtenBookmarkNotes,
      writtenNoteEntries: data.written.writtenNoteEntries ?? 0
    })
    return { written: data.written }
  } catch (error) {
    flowFail('MemorySync', 'push 云端 asset', startedAt, error)
    throw error
  }
}

export type ReportSyncDeviceWatermarkResult = {
  ownerId: string
  deviceId: string
  lastPullWatermark: string
  lastSeenAt: string
}

/**
 * 上报当前设备的云端 pull 确认水位（供云端墓碑回收确认）。
 */
export async function reportSyncDeviceWatermark(
  accessToken: string,
  payload: {
    deviceId?: string
    lastPullWatermark: string
  }
): Promise<ReportSyncDeviceWatermarkResult> {
  const startedAt = flowStart('MemorySync', '上报设备 pull 水位', {
    hasDeviceId: Boolean(payload.deviceId),
    lastPullWatermark: payload.lastPullWatermark
  })
  try {
    const data = await memorySyncFetch<ReportSyncDeviceWatermarkResult>(
      '/device/watermark',
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          ...(payload.deviceId ? { deviceId: payload.deviceId } : {}),
          lastPullWatermark: payload.lastPullWatermark
        })
      }
    )
    flowOk('MemorySync', '上报设备 pull 水位', startedAt, {
      deviceId: data.deviceId,
      lastPullWatermark: data.lastPullWatermark
    })
    return data
  } catch (error) {
    flowFail('MemorySync', '上报设备 pull 水位', startedAt, error)
    throw error
  }
}
