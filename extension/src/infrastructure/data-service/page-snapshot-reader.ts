/**
 * 页面侧只读快照 reader：首帧 hydration。
 * 不发网络、不写 storage；新鲜度由 catalog TTL 判定。
 * 损坏信封（meta 数值非法 / data 结构不符）按 cache miss → unknown，不返回 fresh。
 * 故意不 import Zod / 领域 schema 模块，避免 Side Panel 首帧闭包带入 Zod 运行时。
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
import { DEVICE_SESSION_STORAGE_KEY } from '@/core/identity/device-session'
import { ACCOUNT_BINDING_STORAGE_KEY } from '@/core/identity/local-profile'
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

type EnvelopeMeta = {
  schemaVersion: number
  resourceKey: string
  scopeKey: string
  apiEnv: string
  fetchedAtMs: number
}

function isFiniteNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value > 0
}

/** 信封 meta：数值有限、非负；字符串非空。 */
function parseEnvelopeMeta(value: unknown): EnvelopeMeta | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const row = value as Record<string, unknown>
  if (
    !isPositiveInt(row.schemaVersion) ||
    typeof row.resourceKey !== 'string' ||
    row.resourceKey.length === 0 ||
    typeof row.scopeKey !== 'string' ||
    row.scopeKey.length === 0 ||
    typeof row.apiEnv !== 'string' ||
    row.apiEnv.length === 0 ||
    !isFiniteNonNegativeNumber(row.fetchedAtMs)
  ) {
    return null
  }
  return {
    schemaVersion: row.schemaVersion,
    resourceKey: row.resourceKey,
    scopeKey: row.scopeKey,
    apiEnv: row.apiEnv,
    fetchedAtMs: row.fetchedAtMs
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isNullableString(value: unknown): boolean {
  return value === null || typeof value === 'string'
}

/** 按资源键做轻量结构校验（无 Zod；与领域 schema 字段对齐）。 */
function isEnvelopeDataShape(resourceKey: DataResourceKey, data: unknown): boolean {
  if (!isObject(data)) {
    return false
  }
  switch (resourceKey) {
    case 'account.context': {
      if (!isObject(data.identity) || typeof data.identity.valid !== 'boolean') {
        return false
      }
      if (data.identity.userId !== undefined && typeof data.identity.userId !== 'string') {
        return false
      }
      if (data.subscription !== null && !isSubscriptionShape(data.subscription)) {
        return false
      }
      return (
        isNullableString(data.subscriptionError) &&
        isNullableString(data.preferredName) &&
        isNullableString(data.preferredNameError)
      )
    }
    case 'account.subscription':
      return isSubscriptionShape(data)
    case 'account.preferred_name':
      return typeof data.preferredName === 'string'
    case 'ai.hosted_quota': {
      const tier = data.tier
      if (
        typeof data.model !== 'string' ||
        data.model.length === 0 ||
        (tier !== 'free' && tier !== 'pro' && tier !== 'anonymous' && tier !== 'trial') ||
        !isFiniteNonNegativeNumber(data.used) ||
        !isFiniteNonNegativeNumber(data.limit) ||
        !isFiniteNonNegativeNumber(data.remaining) ||
        !isFiniteNonNegativeNumber(data.dailyUsed) ||
        !isFiniteNonNegativeNumber(data.dailyLimit) ||
        !isFiniteNonNegativeNumber(data.dailyRemaining) ||
        typeof data.monthKey !== 'string' ||
        data.monthKey.length === 0
      ) {
        return false
      }
      if (
        data.resetsAt !== undefined &&
        data.resetsAt !== null &&
        typeof data.resetsAt !== 'string'
      ) {
        return false
      }
      return true
    }
    default:
      return false
  }
}

function isSubscriptionShape(value: unknown): boolean {
  if (!isObject(value)) {
    return false
  }
  return (
    typeof value.isPro === 'boolean' &&
    (value.tier === 'free' || value.tier === 'pro') &&
    typeof value.status === 'string' &&
    (value.currentPeriodEnd === null || typeof value.currentPeriodEnd === 'string') &&
    typeof value.cancelAtPeriodEnd === 'boolean'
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
  const meta = parseEnvelopeMeta(input.raw)
  if (!meta || meta.resourceKey !== input.resourceKey) {
    return { status: 'unknown', reason: 'miss' }
  }
  const data = (input.raw as { data?: unknown }).data
  if (!isEnvelopeDataShape(input.resourceKey, data)) {
    return { status: 'unknown', reason: 'miss' }
  }
  const freshness: CacheEnvelopeFreshness = classifyCacheEnvelope(meta, {
    resourceKey: input.resourceKey,
    scopeKey: input.scopeKey,
    apiEnv: input.apiEnv ?? getDataServiceApiEnv(),
    schemaVersion: entry.schemaVersion,
    ...(input.nowMs !== undefined ? { nowMs: input.nowMs } : {})
  })
  if (freshness === 'miss' || freshness === 'expired') {
    return { status: 'unknown', reason: freshness === 'expired' ? 'expired' : 'miss' }
  }
  const envelope: CacheEnvelope<T> = {
    schemaVersion: meta.schemaVersion,
    resourceKey: meta.resourceKey,
    scopeKey: meta.scopeKey,
    apiEnv: meta.apiEnv,
    fetchedAtMs: meta.fetchedAtMs,
    data: data as T
  }
  return {
    status: freshness,
    envelope,
    shouldBackgroundRefresh: freshness === 'stale_ok'
  }
}

/**
 * 页面进程解析当前账号 scope（只读 storage；不写、不迁移）。
 * 优先 device_session.userId，其次 binding.accountId；皆无 → signed_out。
 */
export async function resolvePageScopeKeyFromLocal(): Promise<string> {
  try {
    const bag = await chrome.storage.local.get([
      DEVICE_SESSION_STORAGE_KEY,
      ACCOUNT_BINDING_STORAGE_KEY
    ])
    const session = bag[DEVICE_SESSION_STORAGE_KEY] as { userId?: string } | undefined
    const userId = typeof session?.userId === 'string' ? session.userId.trim() : ''
    if (userId) {
      return userId
    }
    const binding = bag[ACCOUNT_BINDING_STORAGE_KEY] as { accountId?: string } | undefined
    const accountId = typeof binding?.accountId === 'string' ? binding.accountId.trim() : ''
    return accountId || 'signed_out'
  } catch {
    return 'signed_out'
  }
}

/**
 * 页面异步只读 storage（零网络、零写）。
 * 未知态由 UI 同几何加载，不猜 Free / 未登录。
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
