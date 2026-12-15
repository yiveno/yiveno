/**
 * CacheEnvelope：数据服务快照信封。
 * scope / apiEnv / schema 不匹配 → cache miss。
 */

import { z } from 'zod'

import {
  getDataResourceCatalogEntry,
  type DataResourceKey
} from '@/core/data-service/resource-catalog'

/** 信封公共字段。 */
export const CacheEnvelopeMetaSchema = z.object({
  /** 与 catalog.schemaVersion 对齐 */
  schemaVersion: z.number().int().positive(),
  /** 资源键 */
  resourceKey: z.string().min(1),
  /** 账号 id；未登录可用 `signed_out` */
  scopeKey: z.string().min(1),
  /** 构建期 API 环境指纹（基址） */
  apiEnv: z.string().min(1),
  /** 成功拉取墙钟 ms */
  fetchedAtMs: z.number().finite().nonnegative()
})

export type CacheEnvelopeMeta = z.infer<typeof CacheEnvelopeMetaSchema>

export type CacheEnvelope<T> = CacheEnvelopeMeta & {
  /** 业务载荷 */
  data: T
}

/** 构造信封。 */
export function makeCacheEnvelope<T>(input: {
  resourceKey: DataResourceKey
  scopeKey: string
  apiEnv: string
  fetchedAtMs: number
  data: T
  schemaVersion?: number
}): CacheEnvelope<T> {
  const entry = getDataResourceCatalogEntry(input.resourceKey)
  return {
    schemaVersion: input.schemaVersion ?? entry?.schemaVersion ?? 1,
    resourceKey: input.resourceKey,
    scopeKey: input.scopeKey,
    apiEnv: input.apiEnv,
    fetchedAtMs: input.fetchedAtMs,
    data: input.data
  }
}

export type CacheEnvelopeMatchInput = {
  resourceKey: DataResourceKey
  scopeKey: string
  apiEnv: string
  schemaVersion?: number
  nowMs?: number
}

export type CacheEnvelopeFreshness =
  | 'fresh' // 在 freshTtl 内
  | 'stale_ok' // freshTtl < age ≤ maxStale；可展示并后台刷新
  | 'expired' // 超过 maxStale
  | 'miss' // 无信封 / 不匹配

/**
 * 校验信封是否命中当前 scope/env/schema；命中则返回新鲜度。
 */
export function classifyCacheEnvelope(
  envelope: CacheEnvelopeMeta | null | undefined,
  match: CacheEnvelopeMatchInput
): CacheEnvelopeFreshness {
  if (!envelope) {
    return 'miss'
  }
  const entry = getDataResourceCatalogEntry(match.resourceKey)
  if (!entry) {
    return 'miss'
  }
  const expectedSchema = match.schemaVersion ?? entry.schemaVersion
  if (envelope.resourceKey !== match.resourceKey) {
    return 'miss'
  }
  if (envelope.scopeKey !== match.scopeKey) {
    return 'miss'
  }
  if (envelope.apiEnv !== match.apiEnv) {
    return 'miss'
  }
  if (envelope.schemaVersion !== expectedSchema) {
    return 'miss'
  }
  const nowMs = match.nowMs ?? Date.now()
  const age = nowMs - envelope.fetchedAtMs
  if (age < 0 && age < -60_000) {
    // 未来时间戳超抖动 → miss
    return 'miss'
  }
  if (age <= entry.freshTtlMs) {
    return 'fresh'
  }
  if (age <= entry.maxStaleMs) {
    return 'stale_ok'
  }
  return 'expired'
}
