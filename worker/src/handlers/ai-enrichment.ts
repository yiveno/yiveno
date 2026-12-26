/**
 * Capture enrichment：扩展侧调用的结构化提议代理（key 仅在 Worker）。
 * 返回 Zod 校验后的 proposal；扩展 merge 后再写 IndexedDB。
 * 鉴权后按 userId 计日配额，IP 日配额保留为第二道防线。
 */

import type { Env } from '../types/env'
import { resolveHostedLlmViaAiGatewayForLog, resolveHostedModel } from '../config/ai-hosted'
import { resolveHostedModelForTask, resolveHostedMaxTokensForTask } from '../config/ai-task-kind'
import { isAiChatProviderConfigured, resolveAiChatProvider } from '../services/ai/ai-chat-provider'
import { resolveAiChatCompleter } from '../services/ai/ai-chat-router'
import {
  EnrichmentCompleteRequestSchema,
  TitleCompleteRequestSchema,
  buildEnrichmentSystemPrompt,
  buildEnrichmentUserPrompt,
  buildTitleOnlySystemPrompt,
  buildTitleOnlyUserPrompt,
  parseEnrichmentProposalText,
  parseTitleCompleteText
} from '../services/ai/memory-enrichment-proposal'
import { buildAiGateRejectedLogFields } from '../services/ai/ai-gate-log'
import { okJson, errorJson } from '../utils/response'
import { info as logInfo, logError } from '../utils/logger'
import { throwIfRequestAborted } from '../utils/throw-if-request-aborted'
import { WORKER_ROUTES } from '@yiveno/types'

const DEFAULT_DAILY_LIMIT = 80

function clientIp(request: Request): string {
  return (
    request.headers.get('cf-connecting-ip') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  )
}

function utcDayKey(date = new Date()): string {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function resolveDailyLimit(env: Env): number {
  const limit = Number.parseInt(env.AI_ENRICHMENT_DAILY_LIMIT ?? '', 10)
  return Number.isFinite(limit) && limit > 0 ? limit : DEFAULT_DAILY_LIMIT
}

type QuotaPeekOk = { allowed: true; used: number; limit: number }
type QuotaPeekDenied = {
  allowed: false
  used: number
  limit: number
  reason: 'quota_exceeded' | 'kv_not_configured'
}

/** 只读探额（用户道 / IP 道共用；两道都过再调上游）。 */
async function peekEnrichmentDailyQuota(
  env: Env,
  key: string
): Promise<QuotaPeekOk | QuotaPeekDenied> {
  const dailyLimit = resolveDailyLimit(env)
  const kv = env.AI_USAGE_KV
  if (!kv) {
    return { allowed: false, used: 0, limit: dailyLimit, reason: 'kv_not_configured' }
  }

  const raw = await kv.get(key)
  const used = raw ? Number.parseInt(raw, 10) || 0 : 0
  if (used >= dailyLimit) {
    return { allowed: false, used, limit: dailyLimit, reason: 'quota_exceeded' }
  }
  return { allowed: true, used, limit: dailyLimit }
}

/**
 * 成功后扣 1 次（须已 peek 通过）。
 * IP 道与用户道同为成功计费；peek 仍作滥用闸门（超限直接 429，不进上游）。
 */
async function commitEnrichmentDailyQuota(
  env: Env,
  key: string,
  peeked: { used: number; limit: number }
): Promise<{ used: number; limit: number }> {
  const kv = env.AI_USAGE_KV
  if (!kv) {
    return peeked
  }
  const nextUsed = peeked.used + 1
  await kv.put(key, String(nextUsed), { expirationTtl: 60 * 60 * 48 })
  return { used: nextUsed, limit: peeked.limit }
}

/**
 * POST /api/ai/enrichment/complete
 */
export async function handleEnrichmentComplete(
  request: Request,
  env: Env,
  userId: string
): Promise<Response> {
  const origin = request.headers.get('origin')
  const startedAt = Date.now()
  const ip = clientIp(request)

  let providerId = 'unknown'
  try {
    providerId = resolveAiChatProvider(env).id
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    logInfo('enrichment_complete_rejected', {
      reason: 'ai_provider_unsupported',
      userId,
      ip,
      detail: message
    })
    return errorJson({ error: 'ai_provider_unsupported' }, 503, origin)
  }

  if (!isAiChatProviderConfigured(env)) {
    logInfo('enrichment_complete_rejected', {
      reason: 'ai_provider_not_configured',
      userId,
      ip,
      providerId
    })
    return errorJson({ error: 'ai_provider_not_configured' }, 503, origin)
  }

  if (env.AI_ENRICHMENT_PROXY_ENABLED?.trim() === 'false') {
    logInfo('enrichment_complete_rejected', {
      reason: 'enrichment_proxy_disabled',
      userId,
      ip
    })
    return errorJson({ error: 'enrichment_proxy_disabled' }, 403, origin)
  }

  const json = request.method === 'POST' ? await request.json().catch(() => null) : null
  const bodyParsed = EnrichmentCompleteRequestSchema.safeParse(json ?? {})
  if (!bodyParsed.success) {
    logInfo('enrichment_complete_rejected', { reason: 'invalid_body', userId, ip })
    return errorJson({ error: 'invalid_body' }, 400, origin)
  }

  const body = bodyParsed.data
  const hasSignal = Boolean(
    body.title?.trim() ||
    body.text?.trim() ||
    body.url?.trim() ||
    body.domain?.trim() ||
    body.note?.trim()
  )
  if (!hasSignal) {
    logInfo('enrichment_complete_rejected', { reason: 'missing_memory_fields', userId, ip })
    return errorJson({ error: 'missing_memory_fields' }, 400, origin)
  }

  const model = resolveHostedModelForTask(env, 'enrichment')
  const viaAiGateway = resolveHostedLlmViaAiGatewayForLog(env)
  const day = utcDayKey()
  logInfo('enrichment_complete_start', {
    userId,
    ip,
    providerId,
    model,
    titleLength: body.title?.length ?? 0,
    textLength: body.text?.length ?? 0,
    hasRuleHints: Boolean(body.ruleHints),
    wantTitle: Boolean(body.wantTitle),
    viaAiGateway
  })

  // 用户配额主道；IP 第二道滥用闸门。两道 peek 都过再调上游；成功后才 commit（parse/provider 失败不扣）
  const userKey = `enrich_ai:user:${userId}:${day}`
  const ipKey = `enrich_ai:${ip}:${day}`
  const userPeek = await peekEnrichmentDailyQuota(env, userKey)
  if (!userPeek.allowed) {
    if (userPeek.reason === 'kv_not_configured') {
      logInfo('enrichment_complete_rejected', { reason: 'kv_not_configured', userId, ip })
      return errorJson({ error: 'kv_not_configured' }, 503, origin)
    }
    logInfo('enrichment_complete_quota_exceeded', {
      userId,
      ip,
      scope: 'user',
      used: userPeek.used,
      limit: userPeek.limit
    })
    return errorJson(
      {
        error: 'quota_exceeded',
        used: userPeek.used,
        limit: userPeek.limit
      },
      429,
      origin
    )
  }

  const ipPeek = await peekEnrichmentDailyQuota(env, ipKey)
  if (!ipPeek.allowed) {
    if (ipPeek.reason === 'kv_not_configured') {
      logInfo('enrichment_complete_rejected', { reason: 'kv_not_configured', userId, ip })
      return errorJson({ error: 'kv_not_configured' }, 503, origin)
    }
    logInfo('enrichment_complete_quota_exceeded', {
      userId,
      ip,
      scope: 'ip',
      used: ipPeek.used,
      limit: ipPeek.limit
    })
    return errorJson(
      {
        error: 'quota_exceeded',
        used: userPeek.used,
        limit: userPeek.limit
      },
      429,
      origin
    )
  }

  try {
    throwIfRequestAborted(request.signal, 'enrichment_complete_client_aborted_before_provider')
    const completer = resolveAiChatCompleter(env)
    const result = await completer.complete(env, {
      prompt: ' ',
      maxTokens: resolveHostedMaxTokensForTask('enrichment', undefined),
      temperature: 0,
      disableThinking: true,
      model,
      messages: [
        {
          role: 'system',
          content: buildEnrichmentSystemPrompt({ wantTitle: Boolean(body.wantTitle) })
        },
        { role: 'user', content: buildEnrichmentUserPrompt(body) }
      ],
      taskKind: 'enrichment',
      priority: 'background',
      signal: request.signal
    })

    const proposal = parseEnrichmentProposalText(result.text, body)
    if (!proposal) {
      logInfo('enrichment_complete_parse_failed', {
        ...buildAiGateRejectedLogFields('enrichment', 'parse_failed'),
        userId,
        ip,
        providerId,
        textLength: result.text.length,
        durationMs: Date.now() - startedAt
      })
      // parse 失败不扣（用户道 + IP 道同语义）
      return errorJson({ error: 'enrichment_parse_failed' }, 502, origin)
    }

    // abort 后不 commit
    throwIfRequestAborted(request.signal, 'enrichment_complete_client_aborted_before_commit')
    // 两道配额都按成功计费；IP peek 仍作滥用闸门
    const userQuota = await commitEnrichmentDailyQuota(env, userKey, userPeek)
    await commitEnrichmentDailyQuota(env, ipKey, ipPeek)

    logInfo('enrichment_complete_ok', {
      userId,
      ip,
      durationMs: Date.now() - startedAt,
      providerId: result.providerId,
      model: result.model || resolveHostedModel(env),
      tokensUsed: result.tokensUsed,
      promptTokens: result.promptTokens ?? null,
      completionTokens: result.completionTokens ?? null,
      promptCacheHitTokens: result.promptCacheHitTokens ?? null,
      promptCacheMissTokens: result.promptCacheMissTokens ?? null,
      keywordCount: proposal.keywords?.length ?? 0,
      entityCount: proposal.entities?.length ?? 0,
      hasSummary: Boolean(proposal.summary),
      quotaUsed: userQuota.used,
      quotaLimit: userQuota.limit,
      viaAiGateway
    })

    return okJson(
      {
        proposal,
        provider: 'enrichment',
        providerId: result.providerId,
        model: result.model || resolveHostedModel(env),
        tokensUsed: result.tokensUsed,
        quota: {
          used: userQuota.used,
          limit: userQuota.limit,
          remaining: Math.max(0, userQuota.limit - userQuota.used)
        }
      },
      origin
    )
  } catch (err) {
    // provider 失败不扣（peek-then-commit）
    const message = err instanceof Error ? err.message : String(err)
    logError(err, {
      path: WORKER_ROUTES.AI_ENRICHMENT_COMPLETE,
      userId,
      ip,
      durationMs: Date.now() - startedAt,
      providerId,
      detail: message
    })
    return errorJson({ error: 'enrichment_complete_failed' }, 500, origin)
  }
}

/**
 * POST /api/ai/enrichment/title
 * 轻量命题标题（复用 enrichment 日配额池；只产出 title）。
 */
export async function handleTitleComplete(
  request: Request,
  env: Env,
  userId: string
): Promise<Response> {
  const origin = request.headers.get('origin')
  const startedAt = Date.now()
  const ip = clientIp(request)

  let providerId = 'unknown'
  try {
    providerId = resolveAiChatProvider(env).id
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    logInfo('enrichment_title_rejected', {
      reason: 'ai_provider_unsupported',
      userId,
      ip,
      detail: message
    })
    return errorJson({ error: 'ai_provider_unsupported' }, 503, origin)
  }

  if (!isAiChatProviderConfigured(env)) {
    logInfo('enrichment_title_rejected', {
      reason: 'ai_provider_not_configured',
      userId,
      ip,
      providerId
    })
    return errorJson({ error: 'ai_provider_not_configured' }, 503, origin)
  }

  if (env.AI_ENRICHMENT_PROXY_ENABLED?.trim() === 'false') {
    logInfo('enrichment_title_rejected', {
      reason: 'enrichment_proxy_disabled',
      userId,
      ip
    })
    return errorJson({ error: 'enrichment_proxy_disabled' }, 403, origin)
  }

  const json = request.method === 'POST' ? await request.json().catch(() => null) : null
  const bodyParsed = TitleCompleteRequestSchema.safeParse(json ?? {})
  if (!bodyParsed.success) {
    logInfo('enrichment_title_rejected', { reason: 'invalid_body', userId, ip })
    return errorJson({ error: 'invalid_body' }, 400, origin)
  }

  const body = bodyParsed.data
  if (!body.text.trim()) {
    logInfo('enrichment_title_rejected', { reason: 'missing_text', userId, ip })
    return errorJson({ error: 'missing_text' }, 400, origin)
  }

  const model = resolveHostedModelForTask(env, 'enrichment')
  const viaAiGateway = resolveHostedLlmViaAiGatewayForLog(env)
  const day = utcDayKey()
  logInfo('enrichment_title_start', {
    userId,
    ip,
    providerId,
    model,
    textLength: body.text.length,
    viaAiGateway
  })

  const userKey = `enrich_ai:user:${userId}:${day}`
  const ipKey = `enrich_ai:${ip}:${day}`
  const userPeek = await peekEnrichmentDailyQuota(env, userKey)
  if (!userPeek.allowed) {
    if (userPeek.reason === 'kv_not_configured') {
      logInfo('enrichment_title_rejected', { reason: 'kv_not_configured', userId, ip })
      return errorJson({ error: 'kv_not_configured' }, 503, origin)
    }
    logInfo('enrichment_title_quota_exceeded', {
      userId,
      ip,
      scope: 'user',
      used: userPeek.used,
      limit: userPeek.limit
    })
    return errorJson(
      { error: 'quota_exceeded', used: userPeek.used, limit: userPeek.limit },
      429,
      origin
    )
  }

  const ipPeek = await peekEnrichmentDailyQuota(env, ipKey)
  if (!ipPeek.allowed) {
    if (ipPeek.reason === 'kv_not_configured') {
      logInfo('enrichment_title_rejected', { reason: 'kv_not_configured', userId, ip })
      return errorJson({ error: 'kv_not_configured' }, 503, origin)
    }
    logInfo('enrichment_title_quota_exceeded', {
      userId,
      ip,
      scope: 'ip',
      used: ipPeek.used,
      limit: ipPeek.limit
    })
    return errorJson(
      { error: 'quota_exceeded', used: userPeek.used, limit: userPeek.limit },
      429,
      origin
    )
  }

  try {
    throwIfRequestAborted(request.signal, 'enrichment_title_client_aborted_before_provider')
    const completer = resolveAiChatCompleter(env)
    const result = await completer.complete(env, {
      prompt: ' ',
      maxTokens: Math.min(120, resolveHostedMaxTokensForTask('enrichment', undefined)),
      temperature: 0,
      disableThinking: true,
      model,
      messages: [
        { role: 'system', content: buildTitleOnlySystemPrompt() },
        { role: 'user', content: buildTitleOnlyUserPrompt(body) }
      ],
      taskKind: 'enrichment',
      priority: 'interactive',
      signal: request.signal
    })

    const parsed = parseTitleCompleteText(result.text)
    if (!parsed) {
      logInfo('enrichment_title_parse_failed', {
        ...buildAiGateRejectedLogFields('enrichment', 'parse_failed'),
        userId,
        ip,
        providerId,
        textLength: result.text.length,
        durationMs: Date.now() - startedAt
      })
      return errorJson({ error: 'enrichment_title_parse_failed' }, 502, origin)
    }

    throwIfRequestAborted(request.signal, 'enrichment_title_client_aborted_before_commit')
    const userQuota = await commitEnrichmentDailyQuota(env, userKey, userPeek)
    await commitEnrichmentDailyQuota(env, ipKey, ipPeek)

    logInfo('enrichment_title_ok', {
      userId,
      ip,
      durationMs: Date.now() - startedAt,
      providerId: result.providerId,
      model: result.model || resolveHostedModel(env),
      tokensUsed: result.tokensUsed,
      promptTokens: result.promptTokens ?? null,
      completionTokens: result.completionTokens ?? null,
      promptCacheHitTokens: result.promptCacheHitTokens ?? null,
      promptCacheMissTokens: result.promptCacheMissTokens ?? null,
      titleLength: parsed.title.length,
      quotaUsed: userQuota.used,
      quotaLimit: userQuota.limit,
      viaAiGateway
    })

    return okJson(
      {
        title: parsed.title,
        provider: 'enrichment_title',
        providerId: result.providerId,
        model: result.model || resolveHostedModel(env),
        tokensUsed: result.tokensUsed,
        quota: {
          used: userQuota.used,
          limit: userQuota.limit,
          remaining: Math.max(0, userQuota.limit - userQuota.used)
        }
      },
      origin
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    logError(err, {
      path: WORKER_ROUTES.AI_ENRICHMENT_TITLE,
      userId,
      ip,
      durationMs: Date.now() - startedAt,
      providerId,
      detail: message
    })
    return errorJson({ error: 'enrichment_title_failed' }, 500, origin)
  }
}
