/**
 * Worker Cloud Memory 同步 HTTP 客户端（仅 Background 调用）。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import {
  classifyFetchFailure,
  httpFetchFailure,
  invalidResponseFetchFailure
} from '@/infrastructure/logging/fetch-failure'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

function getApiBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL?.trim()
  return fromEnv ? fromEnv.replace(/\/$/, '') : 'http://localhost:8787'
}

/** 云同步 HTTP 超时（避免永久挂死）；超时走既有 classifyFetchFailure → timeout。 */
export const MEMORY_SYNC_FETCH_TIMEOUT_MS = 30_000

/**
 * v1：embedding 仅本机；上云前剥离，避免大向量同步与跨端模型不一致。
 * 摘录 `dedupeSourceKey` 亦为本机派生索引键，不上云（Worker schema 不含该字段；拉回由落盘入口补键）。
 * pull 回来的条目若无向量，由本机 Pro 异步回填。
 */
export function stripLocalOnlyClueFieldsForCloud(item: MemoryItem): MemoryItem {
  const clues = { ...item.clues }
  delete clues.embedding
  delete clues.embeddingModel
  delete clues.embeddingDim
  if (item.type === 'text_excerpt') {
    const payload = { ...item.payload }
    delete payload.dedupeSourceKey
    return {
      ...item,
      clues,
      payload
    }
  }
  return {
    ...item,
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

export type SyncAssetsPullData = {
  preference: UserPreferenceAssetPayload | null
  bookmarkNotes: BookmarkNoteAssetPayload[]
}

export type SyncAssetsPushResult = {
  written: {
    writtenPreferences: number
    writtenBookmarkNotes: number
  }
}

/** delete-all / delete-account 响应；新字段可选以兼容旧 Worker。 */
export type CloudDeleteCounts = {
  deletedItems: number
  deletedBackups: number
  deletedPreferences?: number
  deletedBookmarkNotes?: number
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
    throw httpFetchFailure(url, response.status, errorCode)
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

/** 拉取云端（可带 since 做增量）。 */
export async function pullRemoteMemoryItems(
  accessToken: string,
  options: { since?: string } = {}
): Promise<MemoryItem[]> {
  const startedAt = flowStart('MemorySync', 'pull 云端', {
    since: options.since ?? null
  })
  try {
    const data = await memorySyncFetch<{ items: MemoryItem[] }>('/pull', accessToken, {
      method: 'POST',
      body: JSON.stringify({
        ...(options.since ? { since: options.since } : {})
      })
    })
    flowOk('MemorySync', 'pull 云端', startedAt, { count: data.items.length })
    return data.items
  } catch (error) {
    flowFail('MemorySync', 'pull 云端', startedAt, error)
    throw error
  }
}

/** 批量 upsert 到云端（增量上云，非整侧 replace）；自动按 2000 批切开。 */
export async function pushRemoteMemoryItems(
  accessToken: string,
  items: MemoryItem[]
): Promise<{ written: number }> {
  const startedAt = flowStart('MemorySync', 'push 云端', { count: items.length })
  try {
    if (items.length === 0) {
      flowOk('MemorySync', 'push 云端', startedAt, { written: 0 })
      return { written: 0 }
    }

    const batchSize = 2000
    let written = 0
    for (let i = 0; i < items.length; i += batchSize) {
      const slice = items.slice(i, i + batchSize).map(stripLocalOnlyClueFieldsForCloud)
      const data = await memorySyncFetch<{ written: number }>('/push', accessToken, {
        method: 'POST',
        body: JSON.stringify({ items: slice })
      })
      written += data.written
    }
    flowOk('MemorySync', 'push 云端', startedAt, { written })
    return { written }
  } catch (error) {
    flowFail('MemorySync', 'push 云端', startedAt, error)
    throw error
  }
}

/** 用本机全集替换云端。 */
export async function replaceRemoteWithLocalItems(
  accessToken: string,
  items: MemoryItem[],
  options: { allowDestructiveShrink?: boolean } = {}
): Promise<{ backupId: string; written: number }> {
  const startedAt = flowStart('MemorySync', 'replace 云端（本机为准）', {
    count: items.length,
    allowDestructiveShrink: options.allowDestructiveShrink === true
  })
  try {
    const cloudItems = items.map(stripLocalOnlyClueFieldsForCloud)
    const data = await memorySyncFetch<{ backupId: string; written: number }>(
      '/replace',
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          items: cloudItems,
          ...(options.allowDestructiveShrink === true ? { allowDestructiveShrink: true } : {})
        })
      }
    )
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
  const url = `${getApiBaseUrl()}/api/account/delete`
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
 * 拉取云端 asset（偏好 + 书签附注）。
 * 批 B：偏好同步生命周期已接线；附注消费属批 C。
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
    flowOk('MemorySync', 'pull 云端 asset', startedAt, {
      hasPreference: data.preference != null,
      bookmarkNoteCount: data.bookmarkNotes.length
    })
    return data
  } catch (error) {
    flowFail('MemorySync', 'pull 云端 asset', startedAt, error)
    throw error
  }
}

/**
 * 推送云端 asset（偏好 + 书签附注）。
 * 批 B：偏好 push 已接线（调用面不得带 bookmarkNotes）；附注属批 C。
 */
export async function pushRemoteSyncAssets(
  accessToken: string,
  payload: {
    preference?: UserPreferenceAssetPayload
    bookmarkNotes?: BookmarkNoteAssetPayload[]
  }
): Promise<SyncAssetsPushResult> {
  const startedAt = flowStart('MemorySync', 'push 云端 asset', {
    hasPreference: payload.preference != null,
    bookmarkNoteCount: payload.bookmarkNotes?.length ?? 0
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
          : {})
      })
    })
    flowOk('MemorySync', 'push 云端 asset', startedAt, {
      writtenPreferences: data.written.writtenPreferences,
      writtenBookmarkNotes: data.written.writtenBookmarkNotes
    })
    return { written: data.written }
  } catch (error) {
    flowFail('MemorySync', 'push 云端 asset', startedAt, error)
    throw error
  }
}
