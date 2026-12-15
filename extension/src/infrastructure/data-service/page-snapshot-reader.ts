/**
 * 页面侧只读快照 reader：首帧 hydration。
 * 不发网络、不写 storage；新鲜度由 catalog TTL 判定。
 */

import {
  classifyCacheEnvelope,
  type CacheEnvelope,
  type CacheEnvelopeFreshness
} from '@/core/data-service/cache-envelope'
import {
  getDataResourceCatalogEntry,
  type DataResourceKey
} from '@/core/data-service/resource-catalog'
import { getDataServiceApiEnv } from '@/infrastructure/data-service/api-env'
import { logger } from '@/infrastructure/logging/logger'

export type PageSnapshotReadResult<T> =
  | {
      status: 'fresh' | 'stale_ok'
      envelope: CacheEnvelope<T>
      /** stale_ok 时 UI 应通知 SW 后台刷新 */
      shouldBackgroundRefresh: boolean
    }
  | {
      status: 'unknown'
      reason: 'miss' | 'expired'
    }

type EnvelopeLike = {
  schemaVersion: number
  resourceKey: string
  scopeKey: string
  apiEnv: string
  fetchedAtMs: number
  data: unknown
}

function isEnvelopeLike(value: unknown): value is EnvelopeLike {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const row = value as Record<string, unknown>
  return (
    typeof row.schemaVersion === 'number' &&
    typeof row.resourceKey === 'string' &&
    typeof row.scopeKey === 'string' &&
    typeof row.apiEnv === 'string' &&
    typeof row.fetchedAtMs === 'number' &&
    'data' in row
  )
}

/**
 * 从 chrome.storage.local 只读取信封并判定新鲜度。
 * 调用方传入已解析的 raw（页面可先 `chrome.storage.local.get`）。
 */
export function interpretPageSnapshotEnvelope<T>(input: {
  resourceKey: DataResourceKey
  scopeKey: string
  raw: unknown
  nowMs?: number
  apiEnv?: string
}): PageSnapshotReadResult<T> {
  const entry = getDataResourceCatalogEntry(input.resourceKey)
  if (!entry) {
    return { status: 'unknown', reason: 'miss' }
  }
  if (!isEnvelopeLike(input.raw)) {
    return { status: 'unknown', reason: 'miss' }
  }
  const freshness: CacheEnvelopeFreshness = classifyCacheEnvelope(input.raw, {
    resourceKey: input.resourceKey,
    scopeKey: input.scopeKey,
    apiEnv: input.apiEnv ?? getDataServiceApiEnv(),
    schemaVersion: entry.schemaVersion,
    ...(input.nowMs !== undefined ? { nowMs: input.nowMs } : {})
  })
  if (freshness === 'miss' || freshness === 'expired') {
    return { status: 'unknown', reason: freshness === 'expired' ? 'expired' : 'miss' }
  }
  return {
    status: freshness,
    envelope: input.raw as CacheEnvelope<T>,
    shouldBackgroundRefresh: freshness === 'stale_ok'
  }
}

/**
 * 页面异步只读 storage（零网络、零写）。
 * 未知态由 UI 同几何加载，不猜 Free / 未登录。
 * Batch 1B AppPageHeader hydration 将接线；本批先经契约/单测覆盖 interpret。
 */
export async function readPageSnapshotEnvelope<T>(input: {
  resourceKey: DataResourceKey
  scopeKey: string
  nowMs?: number
}): Promise<PageSnapshotReadResult<T>> {
  const entry = getDataResourceCatalogEntry(input.resourceKey)
  if (!entry) {
    return { status: 'unknown', reason: 'miss' }
  }
  try {
    const bag = await chrome.storage.local.get(entry.storageKey)
    return interpretPageSnapshotEnvelope<T>({
      resourceKey: input.resourceKey,
      scopeKey: input.scopeKey,
      raw: bag[entry.storageKey],
      ...(input.nowMs !== undefined ? { nowMs: input.nowMs } : {})
    })
  } catch (error) {
    logger.warn('DataService', '页面只读快照失败（按 unknown）', {
      resourceKey: input.resourceKey,
      error: error instanceof Error ? error.message : String(error)
    })
    return { status: 'unknown', reason: 'miss' }
  }
}
