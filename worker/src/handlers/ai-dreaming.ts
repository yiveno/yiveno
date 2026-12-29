/**
 * POST /api/ai/dreaming/complete — 夜间命题批量编译（登录；独立配额；peek-then-commit）。
 */

import type { Env } from '../types/env'
import {
  resolveDreamingAdaptiveMaxTokens,
  resolveHostedModelForTask,
  resolveHostedMaxTokensForTask
} from '../config/ai-task-kind'
import { isAiChatProviderConfigured, resolveAiChatProvider } from '../services/ai/ai-chat-provider'
import { resolveAiChatCompleter } from '../services/ai/ai-chat-router'
import {
  DreamingCompileRequestSchema,
  buildDreamingCompileSystemPrompt,
  buildDreamingCompileUserPrompt,
  filterDreamingCompileResults,
  parseDreamingCompileText
} from '../services/ai/dreaming-compile-proposal'
import { buildAiGateRejectedLogFields } from '../services/ai/ai-gate-log'
import {
  commitDreamingQuota,
  peekDreamingQuota,
  shouldCommitDreamingQuotaForResults
} from '../services/ai/dreaming-quota'
import { resolveActiveProAccess } from '../services/ai/require-pro-user'
import { okJson, errorJson } from '../utils/response'
import { info as logInfo, logError } from '../utils/logger'
import { throwIfRequestAborted } from '../utils/throw-if-request-aborted'
import { WORKER_ROUTES } from '@yiveno/types'

export async function handleDreamingComplete(
  request: Request,
  env: Env,
  userId: string
): Promise<Response> {
  const origin = request.headers.get('origin')
  const startedAt = Date.now()
  const taskKind = 'dreaming' as const

  if (!isAiChatProviderConfigured(env)) {
    logInfo('dreaming_complete_rejected', { reason: 'ai_provider_not_configured', userId })
    return errorJson({ error: 'ai_provider_not_configured' }, 503, origin)
  }

  let bodyUnknown: unknown = {}
  try {
    bodyUnknown = await request.json()
  } catch {
    bodyUnknown = {}
  }
  const bodyParsed = DreamingCompileRequestSchema.safeParse(bodyUnknown)
  if (!bodyParsed.success) {
    logInfo('dreaming_complete_rejected', { reason: 'invalid_body', userId })
    return errorJson({ error: 'invalid_body' }, 400, origin)
  }
  const sources = bodyParsed.data.sources
  const allowedIds = new Set(sources.map(source => source.id))

  const access = await resolveActiveProAccess(env, userId)
  const peek = await peekDreamingQuota(env, userId, {
    isPro: access.isPro,
    currentPeriodStart: access.currentPeriodStart,
    currentPeriodEnd: access.currentPeriodEnd
  })
  if (!peek.allowed) {
    logInfo('dreaming_complete_deferred', {
      userId,
      reason: peek.reason,
      tier: peek.snapshot.tier,
      used: peek.snapshot.used,
      limit: peek.snapshot.limit,
      dailyUsed: peek.snapshot.dailyUsed,
      dailyLimit: peek.snapshot.dailyLimit
    })
    if (peek.reason === 'kv_not_configured') {
      return errorJson({ error: 'kv_not_configured' }, 503, origin)
    }
    return errorJson(
      {
        error: peek.reason,
        deferred: true,
        tier: peek.snapshot.tier,
        used: peek.snapshot.used,
        limit: peek.snapshot.limit,
        remaining: peek.snapshot.remaining,
        dailyUsed: peek.snapshot.dailyUsed,
        dailyLimit: peek.snapshot.dailyLimit,
        dailyRemaining: peek.snapshot.dailyRemaining
      },
      429,
      origin
    )
  }

  const model = resolveHostedModelForTask(env, taskKind)
  // 按批次自适应；resolveHostedMaxTokensForTask 允许 dreaming cap 高于全局 1024
  const maxTokens = resolveHostedMaxTokensForTask(
    taskKind,
    resolveDreamingAdaptiveMaxTokens(sources.length)
  )
  const completer = resolveAiChatCompleter(env)

  let rawText: string
  let completionUsage: {
    tokensUsed?: number
    promptTokens?: number
    completionTokens?: number
    promptCacheHitTokens?: number
    promptCacheMissTokens?: number
  } = {}
  try {
    throwIfRequestAborted(request.signal, 'dreaming_complete_client_aborted_before_provider')
    const completion = await completer.complete(env, {
      model,
      maxTokens,
      temperature: 0,
      disableThinking: true,
      messages: [
        { role: 'system', content: buildDreamingCompileSystemPrompt() },
        { role: 'user', content: buildDreamingCompileUserPrompt(sources) }
      ],
      taskKind,
      priority: 'background',
      signal: request.signal
    })
    rawText = completion.text
    completionUsage = {
      ...(completion.tokensUsed !== undefined ? { tokensUsed: completion.tokensUsed } : {}),
      ...(completion.promptTokens !== undefined ? { promptTokens: completion.promptTokens } : {}),
      ...(completion.completionTokens !== undefined
        ? { completionTokens: completion.completionTokens }
        : {}),
      ...(completion.promptCacheHitTokens !== undefined
        ? { promptCacheHitTokens: completion.promptCacheHitTokens }
        : {}),
      ...(completion.promptCacheMissTokens !== undefined
        ? { promptCacheMissTokens: completion.promptCacheMissTokens }
        : {})
    }
  } catch (error) {
    logError(error, { path: WORKER_ROUTES.AI_DREAMING_COMPLETE, userId, model })
    return errorJson({ error: 'provider_failed' }, 502, origin)
  }

  const parsed = parseDreamingCompileText(rawText)
  if (parsed == null) {
    logInfo('dreaming_complete_parse_failed', {
      ...buildAiGateRejectedLogFields('dreaming', 'parse_failed'),
      userId,
      model,
      durationMs: Date.now() - startedAt,
      textLength: rawText.length
    })
    // 不扣费（peek-then-commit）
    return errorJson({ error: 'parse_failed' }, 422, origin)
  }

  // 逐字 sourceQuote 校验：编造引用丢弃（不改 prompt，只补校验）；结果按请求 source 全覆盖 + status
  const { results, droppedQuoteCount } = filterDreamingCompileResults(parsed, sources, allowedIds)
  if (droppedQuoteCount > 0) {
    logInfo('dreaming_complete_quote_dropped', {
      ...buildAiGateRejectedLogFields('dreaming', 'quote_dropped'),
      userId,
      model,
      droppedQuoteCount,
      resultCount: results.length,
      durationMs: Date.now() - startedAt
    })
  }

  let statusOk = 0
  let statusEmpty = 0
  let statusDropped = 0
  let statusOmitted = 0
  for (const row of results) {
    if (row.status === 'ok') statusOk += 1
    else if (row.status === 'empty') statusEmpty += 1
    else if (row.status === 'dropped') statusDropped += 1
    else statusOmitted += 1
  }

  // abort 后不 commit
  throwIfRequestAborted(request.signal, 'dreaming_complete_client_aborted_before_commit')
  // 仅当至少一条来源产出有效命题时记账；全 dropped/omitted/empty 不 commit（释放 peek 预留）
  const shouldCommit = shouldCommitDreamingQuotaForResults(results)
  const snapshot = shouldCommit ? await commitDreamingQuota(env, peek.snapshot) : peek.snapshot
  logInfo('dreaming_complete_ok', {
    userId,
    model,
    sourceCount: sources.length,
    resultCount: results.length,
    droppedQuoteCount,
    statusOk,
    statusEmpty,
    statusDropped,
    statusOmitted,
    quotaCommitted: shouldCommit,
    durationMs: Date.now() - startedAt,
    used: snapshot.used,
    limit: snapshot.limit,
    tokensUsed: completionUsage.tokensUsed ?? null,
    promptTokens: completionUsage.promptTokens ?? null,
    completionTokens: completionUsage.completionTokens ?? null,
    promptCacheHitTokens: completionUsage.promptCacheHitTokens ?? null,
    promptCacheMissTokens: completionUsage.promptCacheMissTokens ?? null
  })

  return okJson(
    {
      results,
      model,
      provider: resolveAiChatProvider(env).id,
      taskKind,
      tokensUsed: completionUsage.tokensUsed,
      promptTokens: completionUsage.promptTokens,
      completionTokens: completionUsage.completionTokens,
      quota: {
        used: snapshot.used,
        limit: snapshot.limit,
        remaining: snapshot.remaining,
        dailyUsed: snapshot.dailyUsed,
        dailyLimit: snapshot.dailyLimit,
        dailyRemaining: snapshot.dailyRemaining,
        tier: snapshot.tier
      }
    },
    origin
  )
}
