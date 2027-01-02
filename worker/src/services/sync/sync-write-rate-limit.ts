/**
 * Sync 写端点 per-owner 分钟窗限速（9-102-2）。
 *
 * - 沿用 ai-clue.ts 的 Cloudflare KV 计数形态（复用 AI_USAGE_KV 命名空间）；
 * - KV 非强一致，本限速目标为削峰保护 PostgREST（防 Pro 首次大同步尖峰打穿），非精确计费；
 * - 增量小批与首次大同步批量共用同一 per-owner 分钟窗规则，本批不设优先通道；
 * - 默认 120 批/分钟/owner，经 env.SYNC_WRITE_RATE_LIMIT_PER_MIN 调整；
 * - 超限回 HTTP 429 并附 Retry-After（距下个分钟窗的秒数，[1, 60]）。
 */

import type { Env } from '../../types/env'
import { info } from '../../utils/logger'

export const DEFAULT_SYNC_WRITE_RATE_LIMIT_PER_MIN = 120
export const SYNC_WRITE_RATE_LIMIT_WINDOW_MS = 60_000
/** KV minimum TTL is 60s; 120s safely covers the 60s window plus clock skew. */
const SYNC_WRITE_RATE_LIMIT_KV_TTL_SECONDS = 120

export type SyncWriteRateLimitResult =
  | {
      allowed: true
      used: number
      limit: number
      kvSkipped?: boolean
    }
  | {
      allowed: false
      used: number
      limit: number
      retryAfterSeconds: number
    }

/** 解析每分钟每 owner 写批上限；非法或未配置时回落默认 120。 */
export function resolveSyncWriteRateLimitPerMin(env: Env): number {
  const parsed = Number.parseInt(env.SYNC_WRITE_RATE_LIMIT_PER_MIN ?? '', 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_SYNC_WRITE_RATE_LIMIT_PER_MIN
}

export function buildSyncWriteRateLimitKey(ownerId: string, nowMs: number): string {
  const minuteBucket = Math.floor(nowMs / SYNC_WRITE_RATE_LIMIT_WINDOW_MS)
  return `sync_write_rl:${ownerId}:${minuteBucket}`
}

/**
 * 消耗 1 次 per-owner 分钟窗写配额。
 * KV 非强一致（目标削峰非精确计费）；KV 绑定缺失时 fail-open 放行。
 */
export async function consumeSyncWriteRateLimit(
  env: Env,
  ownerId: string,
  nowMs = Date.now()
): Promise<SyncWriteRateLimitResult> {
  const limit = resolveSyncWriteRateLimitPerMin(env)
  const kv = env.AI_USAGE_KV
  if (!kv) {
    return { allowed: true, used: 0, limit, kvSkipped: true }
  }

  const minuteBucket = Math.floor(nowMs / SYNC_WRITE_RATE_LIMIT_WINDOW_MS)
  const key = buildSyncWriteRateLimitKey(ownerId, nowMs)
  const raw = await kv.get(key)
  const used = raw ? Number.parseInt(raw, 10) || 0 : 0

  if (used >= limit) {
    const msUntilNextWindow = (minuteBucket + 1) * SYNC_WRITE_RATE_LIMIT_WINDOW_MS - nowMs
    const retryAfterSeconds = Math.max(1, Math.min(60, Math.ceil(msUntilNextWindow / 1000)))
    return {
      allowed: false,
      used,
      limit,
      retryAfterSeconds
    }
  }

  const nextUsed = used + 1
  await kv.put(key, String(nextUsed), { expirationTtl: SYNC_WRITE_RATE_LIMIT_KV_TTL_SECONDS })
  return {
    allowed: true,
    used: nextUsed,
    limit
  }
}

/**
 * Hono 写端点限速守卫：超限时返回 429 + Retry-After；放行返回 null。
 */
export async function enforceSyncWriteRateLimit(
  c: {
    env: Env
    get: (key: 'supabaseUserId') => string
    header: (name: string, value: string) => void
    json: (body: unknown, status?: number) => Response
  },
  routeLabel: string,
  nowMs = Date.now()
): Promise<Response | null> {
  const ownerId = c.get('supabaseUserId')
  const outcome = await consumeSyncWriteRateLimit(c.env, ownerId, nowMs)
  if (outcome.allowed) {
    return null
  }
  info('[SyncRateLimit] per-owner 写限速拒绝', {
    route: routeLabel,
    userId: ownerId,
    used: outcome.used,
    limit: outcome.limit,
    retryAfterSeconds: outcome.retryAfterSeconds
  })
  c.header('Retry-After', String(outcome.retryAfterSeconds))
  return c.json(
    {
      error: 'sync_rate_limited',
      retryAfterSeconds: outcome.retryAfterSeconds,
      limit: outcome.limit,
      used: outcome.used
    },
    429
  )
}
