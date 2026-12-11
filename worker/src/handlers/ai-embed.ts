/**
 * 登录可用：Workers AI embedding（bge-m3）。
 * 鉴权：双栈 Bearer（device token 或 Supabase）；按用户日/终身配额防刷。
 * peek-then-commit：先校验 body 再探额，AI 成功拿到合法 embeddings 后才扣。
 */

import type { Env } from '../types/env'
import { isQuotaExemptUser } from '../config/ai-hosted'
import { isActiveProUser } from '../services/ai/require-pro-user'
import {
  commitTrialEmbedQuota,
  peekTrialEmbedQuota,
  type TrialTokenRecord
} from '../services/auth/trial-token-kv'
import { okJson, errorJson } from '../utils/response'
import { info as logInfo, logError } from '../utils/logger'

/** 试用令牌路径：embed 计数写令牌记录 */
export type EmbedTrialAuthContext = {
  isTrial: true
  trialToken: string
  trialRecord: TrialTokenRecord
}

export const EMBEDDING_MODEL = '@cf/baai/bge-m3'
const MAX_BATCH = 8
/** 约 512 token 量级的字符截断（粗估）。 */
const MAX_CHARS_PER_TEXT = 2000
/** 登录 Free 默认日调用上限 */
const DEFAULT_FREE_DAILY_LIMIT = 100
/** Pro 默认日调用上限 */
const DEFAULT_PRO_DAILY_LIMIT = 500
/** 匿名终身调用上限（次数，非条数） */
const DEFAULT_ANON_LIFETIME_LIMIT = 30

export function buildAnonymousEmbedUsageKey(userId: string): string {
  return `embed_anon:${userId}`
}

export interface EmbedRequestBody {
  texts?: unknown
}

function utcDayKey(date = new Date()): string {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function normalizeTexts(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) {
    return null
  }
  const texts = raw
    .filter((item): item is string => typeof item === 'string')
    .map(item => item.trim().slice(0, MAX_CHARS_PER_TEXT))
    .filter(Boolean)
  if (texts.length === 0 || texts.length > MAX_BATCH) {
    return null
  }
  return texts
}

type EmbedQuotaOk = {
  allowed: true
  used: number
  limit: number
  remaining: number
  tier: 'free' | 'pro' | 'anonymous'
  dailyUsed: number
  dailyLimit: number
  dailyRemaining: number
  /** KV 读写故障 fail-open；used 未递增 */
  degraded?: true
  /** commit 用的 KV key（degraded peek 无） */
  key?: string
}

type EmbedQuotaDenied = {
  allowed: false
  used: number
  limit: number
  remaining: number
  tier: 'free' | 'pro' | 'anonymous'
  dailyUsed: number
  dailyLimit: number
  dailyRemaining: number
  reason: 'quota_exceeded' | 'kv_not_configured'
}

function resolveAnonEmbedLimit(env: Env): number {
  const parsed = Number.parseInt(env.AI_EMBED_ANONYMOUS_LIFETIME_LIMIT ?? '', 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_ANON_LIFETIME_LIMIT
}

/** 匿名 embedding 终身配额快照（只读；供 hosted/quota 展示）。 */
export async function peekAnonymousEmbedQuota(
  env: Env,
  userId: string
): Promise<{ used: number; limit: number; remaining: number }> {
  const limit = isQuotaExemptUser(env, userId)
    ? Number.MAX_SAFE_INTEGER
    : resolveAnonEmbedLimit(env)
  const kv = env.AI_USAGE_KV
  if (!kv) {
    return { used: 0, limit, remaining: limit }
  }
  try {
    const raw = await kv.get(buildAnonymousEmbedUsageKey(userId))
    const used = raw ? Number.parseInt(raw, 10) || 0 : 0
    return { used, limit, remaining: Math.max(0, limit - used) }
  } catch {
    return { used: 0, limit, remaining: limit }
  }
}

async function peekEmbedAnonymousQuota(
  env: Env,
  userId: string
): Promise<EmbedQuotaOk | EmbedQuotaDenied> {
  const exempt = isQuotaExemptUser(env, userId)
  const limit = exempt ? Number.MAX_SAFE_INTEGER : resolveAnonEmbedLimit(env)
  const kv = env.AI_USAGE_KV
  if (!kv) {
    return {
      allowed: false,
      used: 0,
      limit: resolveAnonEmbedLimit(env),
      remaining: 0,
      tier: 'anonymous',
      dailyUsed: 0,
      dailyLimit: resolveAnonEmbedLimit(env),
      dailyRemaining: 0,
      reason: 'kv_not_configured'
    }
  }
  const key = buildAnonymousEmbedUsageKey(userId)
  try {
    const raw = await kv.get(key)
    const used = raw ? Number.parseInt(raw, 10) || 0 : 0
    // 豁免账号跳过拒绝，仍允许后续 commit 计数
    if (!exempt && used >= resolveAnonEmbedLimit(env)) {
      return {
        allowed: false,
        used,
        limit: resolveAnonEmbedLimit(env),
        remaining: 0,
        tier: 'anonymous',
        dailyUsed: used,
        dailyLimit: resolveAnonEmbedLimit(env),
        dailyRemaining: 0,
        reason: 'quota_exceeded'
      }
    }
    const remaining = Math.max(0, limit - used)
    return {
      allowed: true,
      used,
      limit,
      remaining,
      tier: 'anonymous',
      dailyUsed: used,
      dailyLimit: limit,
      dailyRemaining: remaining,
      key
    }
  } catch (err) {
    logError(err, { path: '/api/ai/embed', userId })
    return {
      allowed: true,
      used: 0,
      limit,
      remaining: limit,
      tier: 'anonymous',
      dailyUsed: 0,
      dailyLimit: limit,
      dailyRemaining: limit,
      degraded: true
    }
  }
}

async function peekEmbedDailyQuota(
  env: Env,
  userId: string,
  isPro: boolean
): Promise<EmbedQuotaOk | EmbedQuotaDenied> {
  const envKey = isPro ? env.AI_EMBED_DAILY_LIMIT : env.AI_EMBED_FREE_DAILY_LIMIT
  const fallback = isPro ? DEFAULT_PRO_DAILY_LIMIT : DEFAULT_FREE_DAILY_LIMIT
  const parsed = Number.parseInt(envKey ?? '', 10)
  const resolvedDailyLimit = Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
  const exempt = isQuotaExemptUser(env, userId)
  const dailyLimit = exempt ? Number.MAX_SAFE_INTEGER : resolvedDailyLimit
  const tier = isPro ? ('pro' as const) : ('free' as const)
  const kv = env.AI_USAGE_KV
  if (!kv) {
    return {
      allowed: false,
      used: 0,
      limit: resolvedDailyLimit,
      remaining: 0,
      tier,
      dailyUsed: 0,
      dailyLimit: resolvedDailyLimit,
      dailyRemaining: 0,
      reason: 'kv_not_configured'
    }
  }

  const key = `embed_ai:${userId}:${utcDayKey()}`
  // 配额是防刷守卫，不是核心操作：KV 读故障时 fail-open
  try {
    const raw = await kv.get(key)
    const used = raw ? Number.parseInt(raw, 10) || 0 : 0
    // 豁免账号跳过拒绝，仍允许后续 commit 计数
    if (!exempt && used >= resolvedDailyLimit) {
      return {
        allowed: false,
        used,
        limit: resolvedDailyLimit,
        remaining: 0,
        tier,
        dailyUsed: used,
        dailyLimit: resolvedDailyLimit,
        dailyRemaining: 0,
        reason: 'quota_exceeded'
      }
    }

    const remaining = Math.max(0, dailyLimit - used)
    return {
      allowed: true,
      used,
      limit: dailyLimit,
      remaining,
      tier,
      dailyUsed: used,
      dailyLimit,
      dailyRemaining: remaining,
      key
    }
  } catch (err) {
    logError(err, { path: '/api/ai/embed', userId })
    return {
      allowed: true,
      used: 0,
      limit: dailyLimit,
      remaining: dailyLimit,
      tier,
      dailyUsed: 0,
      dailyLimit,
      dailyRemaining: dailyLimit,
      degraded: true
    }
  }
}

/**
 * 成功后扣 1 次。degraded peek 跳过写；put 故障 → fail-open（used=0 + degraded）。
 */
async function commitEmbedQuota(env: Env, peeked: EmbedQuotaOk): Promise<EmbedQuotaOk> {
  if (peeked.degraded || !peeked.key) {
    return peeked
  }
  const kv = env.AI_USAGE_KV
  if (!kv) {
    return peeked
  }
  const next = peeked.used + 1
  try {
    if (peeked.tier === 'anonymous') {
      await kv.put(peeked.key, String(next))
    } else {
      await kv.put(peeked.key, String(next), { expirationTtl: 60 * 60 * 48 })
    }
    const remaining = Math.max(0, peeked.limit - next)
    return {
      allowed: true,
      used: next,
      limit: peeked.limit,
      remaining,
      tier: peeked.tier,
      dailyUsed: next,
      dailyLimit: peeked.dailyLimit,
      dailyRemaining: remaining,
      key: peeked.key
    }
  } catch (err) {
    logError(err, { path: '/api/ai/embed', stage: 'commit_quota' })
    return {
      allowed: true,
      used: 0,
      limit: peeked.limit,
      remaining: peeked.limit,
      tier: peeked.tier,
      dailyUsed: 0,
      dailyLimit: peeked.dailyLimit,
      dailyRemaining: peeked.dailyLimit,
      degraded: true
    }
  }
}

type AiEmbeddingResponse = {
  data?: number[][]
  shape?: number[]
}

/**
 * 从 bge-m3 Workers AI 响应中抽出向量列表（`data: number[][]`）。
 */
export function extractEmbeddingsFromAiResponse(
  payload: unknown,
  expectedCount: number
): number[][] {
  if (!payload || typeof payload !== 'object') {
    throw new Error('invalid_ai_embedding_response')
  }
  const body = payload as AiEmbeddingResponse
  const data = body.data
  if (!Array.isArray(data) || data.length < expectedCount) {
    throw new Error('invalid_ai_embedding_response')
  }
  return data.slice(0, expectedCount).map(entry => {
    // 空向量留给 handleEmbed 的 dim==0 → empty_embedding；此处只拒非数组
    if (!Array.isArray(entry)) {
      throw new Error('invalid_ai_embedding_response')
    }
    return entry.map(Number)
  })
}

/**
 * POST /api/ai/embed
 * @param isAnonymous 匿名走终身 embed_anon:{userId}；保留 fail-open
 * @param trial 试用令牌路径：计数写令牌记录（无 userId）
 */
export async function handleEmbed(
  request: Request,
  env: Env,
  userId: string,
  isAnonymous = false,
  trial?: EmbedTrialAuthContext
): Promise<Response> {
  const origin = request.headers.get('origin')
  const startedAt = Date.now()
  const subjectId = trial?.isTrial ? trial.trialRecord.installId : userId

  if (!env.AI) {
    logInfo('embed_rejected', { reason: 'ai_binding_missing', userId: subjectId })
    return errorJson({ error: 'ai_binding_missing' }, 503, origin)
  }

  // 先解析并校验 body：无效请求永不碰配额
  let body: EmbedRequestBody = {}
  try {
    body = (await request.json()) as EmbedRequestBody
  } catch {
    return errorJson({ error: 'invalid_json' }, 400, origin)
  }

  const texts = normalizeTexts(body.texts)
  if (!texts) {
    return errorJson({ error: 'invalid_texts' }, 400, origin)
  }

  /** 子因标记：外泄仅枚举 cause，不带上游原文。 */
  type EmbedFailCause = 'ai_run_failed' | 'invalid_ai_response' | 'empty_embedding'
  class EmbedFailMarkedError extends Error {
    readonly causeCode: EmbedFailCause
    constructor(causeCode: EmbedFailCause) {
      super(causeCode)
      this.name = 'EmbedFailMarkedError'
      this.causeCode = causeCode
    }
  }

  // —— 试用令牌路径 ——
  if (trial?.isTrial) {
    if (!env.AI_USAGE_KV) {
      return errorJson(
        {
          error: 'kv_not_configured',
          tier: 'trial',
          used: 0,
          limit: 0,
          remaining: 0,
          dailyUsed: 0,
          dailyLimit: 0,
          dailyRemaining: 0,
          quota: { used: 0, limit: 0 }
        },
        503,
        origin
      )
    }
    const trialPeek = peekTrialEmbedQuota(env, trial.trialRecord)
    if (!trialPeek.allowed) {
      logInfo('embed_rejected', {
        reason: 'quota_exceeded',
        installId: trial.trialRecord.installId,
        isTrial: true,
        used: trialPeek.snapshot.used,
        limit: trialPeek.snapshot.limit,
        tier: 'trial'
      })
      return errorJson(
        {
          error: 'quota_exceeded',
          tier: 'trial',
          used: trialPeek.snapshot.used,
          limit: trialPeek.snapshot.limit,
          remaining: trialPeek.snapshot.remaining,
          dailyUsed: trialPeek.snapshot.used,
          dailyLimit: trialPeek.snapshot.limit,
          dailyRemaining: trialPeek.snapshot.remaining,
          quota: { used: trialPeek.snapshot.used, limit: trialPeek.snapshot.limit }
        },
        429,
        origin
      )
    }

    try {
      let result: unknown
      try {
        result = (await env.AI.run(EMBEDDING_MODEL, {
          text: texts,
          truncate_inputs: true
        })) as unknown
      } catch (err) {
        logError(err, {
          path: '/api/ai/embed',
          installId: trial.trialRecord.installId,
          isTrial: true,
          cause: 'ai_run_failed'
        })
        throw new EmbedFailMarkedError('ai_run_failed')
      }

      let embeddings: number[][]
      try {
        embeddings = extractEmbeddingsFromAiResponse(result, texts.length)
      } catch (err) {
        logError(err, {
          path: '/api/ai/embed',
          installId: trial.trialRecord.installId,
          isTrial: true,
          cause: 'invalid_ai_response'
        })
        throw new EmbedFailMarkedError('invalid_ai_response')
      }

      const dim = embeddings[0]?.length ?? 0
      if (dim === 0) {
        throw new EmbedFailMarkedError('empty_embedding')
      }

      const quota = await commitTrialEmbedQuota(env, trial.trialToken, trial.trialRecord)

      logInfo('embed_ok', {
        installId: trial.trialRecord.installId,
        isTrial: true,
        count: texts.length,
        dim,
        durationMs: Date.now() - startedAt,
        quotaUsed: quota.used
      })

      return okJson(
        {
          success: true,
          data: {
            model: EMBEDDING_MODEL,
            dim,
            embeddings,
            quota: {
              used: quota.used,
              limit: quota.limit,
              remaining: quota.remaining,
              tier: 'trial' as const
            }
          }
        },
        origin
      )
    } catch (err) {
      if (err instanceof EmbedFailMarkedError) {
        return errorJson({ error: 'embed_failed', cause: err.causeCode }, 502, origin)
      }
      logError(err, {
        path: '/api/ai/embed',
        installId: trial.trialRecord.installId,
        isTrial: true
      })
      return errorJson({ error: 'embed_failed' }, 502, origin)
    }
  }

  const peek = isAnonymous
    ? await peekEmbedAnonymousQuota(env, userId)
    : await peekEmbedDailyQuota(env, userId, await isActiveProUser(env, userId))
  if (!peek.allowed) {
    logInfo('embed_rejected', {
      reason: peek.reason,
      userId,
      used: peek.used,
      limit: peek.limit,
      tier: peek.tier
    })
    const status = peek.reason === 'kv_not_configured' ? 503 : 429
    return errorJson(
      {
        error: peek.reason,
        tier: peek.tier,
        used: peek.used,
        limit: peek.limit,
        remaining: peek.remaining,
        dailyUsed: peek.dailyUsed,
        dailyLimit: peek.dailyLimit,
        dailyRemaining: peek.dailyRemaining,
        quota: { used: peek.used, limit: peek.limit }
      },
      status,
      origin
    )
  }

  try {
    // bge-m3：text 支持 string | string[]；一次 batch 降低往返
    let result: unknown
    try {
      result = (await env.AI.run(EMBEDDING_MODEL, {
        text: texts,
        truncate_inputs: true
      })) as unknown
    } catch (err) {
      logError(err, { path: '/api/ai/embed', userId, cause: 'ai_run_failed' })
      throw new EmbedFailMarkedError('ai_run_failed')
    }

    let embeddings: number[][]
    try {
      embeddings = extractEmbeddingsFromAiResponse(result, texts.length)
    } catch (err) {
      logError(err, { path: '/api/ai/embed', userId, cause: 'invalid_ai_response' })
      throw new EmbedFailMarkedError('invalid_ai_response')
    }

    const dim = embeddings[0]?.length ?? 0
    if (dim === 0) {
      throw new EmbedFailMarkedError('empty_embedding')
    }

    // 仅成功拿到合法 embeddings 后才扣配额（embed_failed 各路径不扣）
    const quota = await commitEmbedQuota(env, peek)

    logInfo('embed_ok', {
      userId,
      count: texts.length,
      dim,
      durationMs: Date.now() - startedAt,
      quotaUsed: quota.used
    })

    return okJson(
      {
        success: true,
        data: {
          model: EMBEDDING_MODEL,
          dim,
          embeddings,
          quota: {
            used: quota.used,
            limit: quota.limit,
            remaining: Math.max(0, quota.limit - quota.used),
            // degraded：KV 故障 fail-open；used=0 表示未知未计数（additive，不破坏旧字段）
            ...(quota.degraded ? { degraded: true as const } : {})
          }
        }
      },
      origin
    )
  } catch (err) {
    if (err instanceof EmbedFailMarkedError) {
      return errorJson({ error: 'embed_failed', cause: err.causeCode }, 502, origin)
    }
    logError(err, { path: '/api/ai/embed', userId })
    return errorJson({ error: 'embed_failed' }, 502, origin)
  }
}
