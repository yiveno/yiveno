/**
 * 登录可用：Workers AI embedding（bge-m3）。
 * 鉴权：双栈 Bearer（device token 或 Supabase）；按用户日/终身配额防刷。
 * peek-then-commit：先校验 body 再探额，AI 成功拿到合法 embeddings 后才扣。
 */

import type { Env } from '../types/env'
import { isQuotaExemptUser } from '../config/ai-hosted'
import { isSupabaseDataAccessError } from '../data-access/supabase'
import { isActiveProUser } from '../services/ai/require-pro-user'
import { subscriptionStatusFailedBody } from '../services/billing/subscription-status-failed'
import {
  commitTrialEmbedQuota,
  peekTrialEmbedQuota,
  trialHostedSnapshotFromRecord,
  type TrialTokenRecord
} from '../services/auth/trial-token-kv'
import { toTrialHostedQuotaPublicSummary } from '../services/ai/hosted-quota-response'
import { resolveHostedModel } from '../config/ai-hosted'
import { okJson, errorJson } from '../utils/response'
import { info as logInfo, logError } from '../utils/logger'
import { throwIfRequestAborted } from '../utils/throw-if-request-aborted'
import { WORKER_ROUTES } from '@yiveno/types'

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
/**
 * 登录 Free 默认日调用上限。
 * 开发期临时放大（2026-12-22 · 与 2026-12-19 Hosted LLM ≈20× 同口径）；上线前恢复 100。
 */
const DEFAULT_FREE_DAILY_LIMIT = 2000
/**
 * Pro 默认日调用上限。
 * 开发期临时放大（2026-12-22）；上线前恢复 500。
 */
const DEFAULT_PRO_DAILY_LIMIT = 10000

/** 残留匿名 embed 用量 KV 键（anonymous-cleanup 删除用）。 */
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
    logError(err, { path: WORKER_ROUTES.AI_EMBED, userId })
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
    logError(err, { path: WORKER_ROUTES.AI_EMBED, stage: 'commit_quota' })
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
 * @param trial 试用令牌路径：计数写令牌记录（无 userId）
 */
export async function handleEmbed(
  request: Request,
  env: Env,
  userId: string,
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
      const llm = trialHostedSnapshotFromRecord(env, trial.trialRecord)
      const hostedQuota = toTrialHostedQuotaPublicSummary({
        model: resolveHostedModel(env),
        llm: {
          tier: 'trial',
          used: llm.used,
          limit: llm.limit,
          remaining: llm.remaining,
          dailyUsed: llm.dailyUsed,
          dailyLimit: llm.dailyLimit,
          dailyRemaining: llm.dailyRemaining,
          resetsAt: llm.resetsAt
        },
        embed: {
          used: trialPeek.snapshot.used,
          limit: trialPeek.snapshot.limit,
          remaining: trialPeek.snapshot.remaining
        }
      })
      return errorJson(
        {
          error: 'quota_exceeded',
          ...hostedQuota,
          // 旧客户端：嵌套 embed 用量
          quota: hostedQuota
        },
        429,
        origin
      )
    }

    try {
      throwIfRequestAborted(request.signal, 'embed_client_aborted_before_ai_run')
      let result: unknown
      try {
        result = (await env.AI.run(EMBEDDING_MODEL, {
          text: texts,
          truncate_inputs: true
        })) as unknown
      } catch (err) {
        logError(err, {
          path: WORKER_ROUTES.AI_EMBED,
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
          path: WORKER_ROUTES.AI_EMBED,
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

      throwIfRequestAborted(request.signal, 'embed_client_aborted_before_commit')
      // 回包两侧均用 commit 合并后最新 record（禁鉴权陈旧 trialRecord 倒回 hosted）
      const committed = await commitTrialEmbedQuota(env, trial.trialToken, trial.trialRecord)
      const quota = committed.snapshot
      const llm = trialHostedSnapshotFromRecord(env, committed.record)
      const hostedQuota = toTrialHostedQuotaPublicSummary({
        model: resolveHostedModel(env),
        llm: {
          tier: 'trial',
          used: llm.used,
          limit: llm.limit,
          remaining: llm.remaining,
          dailyUsed: llm.dailyUsed,
          dailyLimit: llm.dailyLimit,
          dailyRemaining: llm.dailyRemaining,
          resetsAt: llm.resetsAt
        },
        embed: {
          used: quota.used,
          limit: quota.limit,
          remaining: quota.remaining
        }
      })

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
          },
          // 与 GET /hosted/quota 字段对齐，供扩展信封原地校准
          quota: hostedQuota
        },
        origin
      )
    } catch (err) {
      if (err instanceof EmbedFailMarkedError) {
        return errorJson({ error: 'embed_failed', cause: err.causeCode }, 502, origin)
      }
      logError(err, {
        path: WORKER_ROUTES.AI_EMBED,
        installId: trial.trialRecord.installId,
        isTrial: true
      })
      return errorJson({ error: 'embed_failed' }, 502, origin)
    }
  }

  // C2：匿名终身 embed 已拆除；正式账号走日/月配额
  // 订阅查询基础设施失败 → 503；禁止折 Free 限额并扣配额
  let isPro: boolean
  try {
    isPro = await isActiveProUser(env, userId)
  } catch (err) {
    if (isSupabaseDataAccessError(err)) {
      const failedBody = subscriptionStatusFailedBody(err)
      logInfo('embed_rejected', {
        reason: 'subscription_status_failed',
        reasonCode: failedBody.reasonCode,
        userId
      })
      return errorJson(failedBody, 503, origin)
    }
    throw err
  }
  const peek = await peekEmbedDailyQuota(env, userId, isPro)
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
    throwIfRequestAborted(request.signal, 'embed_client_aborted_before_ai_run')
    // bge-m3：text 支持 string | string[]；一次 batch 降低往返
    let result: unknown
    try {
      result = (await env.AI.run(EMBEDDING_MODEL, {
        text: texts,
        truncate_inputs: true
      })) as unknown
    } catch (err) {
      logError(err, { path: WORKER_ROUTES.AI_EMBED, userId, cause: 'ai_run_failed' })
      throw new EmbedFailMarkedError('ai_run_failed')
    }

    let embeddings: number[][]
    try {
      embeddings = extractEmbeddingsFromAiResponse(result, texts.length)
    } catch (err) {
      logError(err, { path: WORKER_ROUTES.AI_EMBED, userId, cause: 'invalid_ai_response' })
      throw new EmbedFailMarkedError('invalid_ai_response')
    }

    const dim = embeddings[0]?.length ?? 0
    if (dim === 0) {
      throw new EmbedFailMarkedError('empty_embedding')
    }

    throwIfRequestAborted(request.signal, 'embed_client_aborted_before_commit')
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
    logError(err, { path: WORKER_ROUTES.AI_EMBED, userId })
    return errorJson({ error: 'embed_failed' }, 502, origin)
  }
}
