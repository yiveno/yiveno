/**
 * 托管 LLM 接口处理器（登录可用；Free/Pro 配额分档）。
 *
 * hosted/complete 在 peek 配额前做形状 + system 指纹校验（见 hosted-system-prompts.ts）；
 * provider 成功后才 commit（失败不扣）。
 * 残留：非服务端模板渲染；后缀注入风险受 device token + 自有配额约束。更彻底的服务端模板另立批。
 */

import type { Env } from '../types/env'
import type { AIHostedCompleteRequest } from '../types/ai'
import { okJson, errorJson } from '../utils/response'
import { resolveHostedMaxTokensForTask, resolveHostedModelForTask } from '../config/ai-task-kind'
import { isAiChatProviderConfigured } from '../services/ai/ai-chat-provider'
import { resolveAiChatCompleter } from '../services/ai/ai-chat-router'
import {
  commitHostedQuota,
  getHostedQuotaSnapshot,
  peekHostedQuota
} from '../services/ai/usage-quota'
import {
  resolveHostedQuotaModelName,
  toHostedQuotaPublicSummary,
  toTrialHostedQuotaPublicSummary
} from '../services/ai/hosted-quota-response'
import { isSupabaseDataAccessError } from '../data-access/supabase'
import { resolveActiveProAccess } from '../services/ai/require-pro-user'
import { subscriptionStatusFailedBody } from '../services/billing/subscription-status-failed'
import {
  commitTrialHostedQuota,
  peekTrialHostedQuota,
  trialEmbedSnapshotFromRecord,
  trialHostedSnapshotFromRecord,
  type TrialTokenRecord
} from '../services/auth/trial-token-kv'
import {
  parseHostedCompleteTaskKind,
  validateHostedSystemPrompt,
  type HostedCompleteTaskKind
} from '../services/ai/hosted-system-prompts'
import { AiProviderError } from '../services/ai/ai-provider-error'
import {
  HOSTED_WORKER_DEADLINE_MS,
  resolveHostedRemainingMs
} from '../services/ai/hosted-provider-budget'
import {
  completeWithHostedRetry,
  toHostedCompleteFailureFields
} from '../services/ai/hosted-provider-retry'
import { error as logErrorLevel, info as logInfo } from '../utils/logger'
import { isTimeoutAbortError, raceWithTimeout } from '../utils/race-with-timeout'
import { WORKER_ROUTES } from '@yiveno/types'

type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string }

/** client 已 Abort：禁止 commit 配额（上游若已成功亦不记账）。 */
function throwIfRequestAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new AiProviderError({
      kind: 'timeout',
      providerId: 'hosted-complete',
      causeMessage: 'hosted_complete_client_aborted_before_commit'
    })
  }
}

/** 试用令牌路径：配额读令牌记录（无 userId） */
export type HostedTrialAuthContext = {
  isTrial: true
  trialToken: string
  trialRecord: TrialTokenRecord
}

/**
 * 获取托管 LLM 配额信息（须登录或试用令牌；不要求 Pro）。
 */
export async function handleHostedQuota(
  request: Request,
  env: Env,
  userId: string,
  trial?: HostedTrialAuthContext
): Promise<Response> {
  const origin = request.headers.get('origin')

  if (!env.AI_USAGE_KV) {
    return errorJson({ error: 'kv_not_configured' }, 503, origin)
  }

  // 安装级试用令牌：无 userId；tier=trial；附 embed 终身剩余
  if (trial?.isTrial) {
    const snapshot = trialHostedSnapshotFromRecord(env, trial.trialRecord)
    const embed = trialEmbedSnapshotFromRecord(env, trial.trialRecord)
    return okJson(
      toTrialHostedQuotaPublicSummary({
        model: resolveHostedQuotaModelName(env),
        llm: {
          tier: 'trial',
          used: snapshot.used,
          limit: snapshot.limit,
          remaining: snapshot.remaining,
          dailyUsed: snapshot.dailyUsed,
          dailyLimit: snapshot.dailyLimit,
          dailyRemaining: snapshot.dailyRemaining,
          resetsAt: snapshot.resetsAt
        },
        embed: {
          used: embed.used,
          limit: embed.limit,
          remaining: embed.remaining
        }
      }),
      origin
    )
  }

  // 订阅查询基础设施失败 → 503；禁止折成 Free 限额展示
  let quotaOpts: {
    isPro: boolean
    currentPeriodStart: string | null
    currentPeriodEnd: string | null
  }
  try {
    const access = await resolveActiveProAccess(env, userId)
    quotaOpts = {
      isPro: access.isPro,
      currentPeriodStart: access.currentPeriodStart,
      currentPeriodEnd: access.currentPeriodEnd
    }
  } catch (err) {
    if (isSupabaseDataAccessError(err)) {
      return errorJson(subscriptionStatusFailedBody(err), 503, origin)
    }
    throw err
  }
  const snapshot = await getHostedQuotaSnapshot(env, userId, quotaOpts)

  return okJson(toHostedQuotaPublicSummary(snapshot, resolveHostedQuotaModelName(env)), origin)
}

/** 过滤后 messages 摘要（绝不记内容）。 */
function summarizeMessageShape(messages: ChatMessage[] | undefined): {
  messageCount: number
  roles: string
} {
  if (!messages || messages.length === 0) {
    return { messageCount: 0, roles: '' }
  }
  return {
    messageCount: messages.length,
    roles: messages.map(m => m.role).join(',')
  }
}

/**
 * 在扣配额前校验 taskKind / messages 形状 / system 指纹。
 * 失败返回 Response；成功返回规范化后的 messages 与 taskKind。
 */
function validateHostedCompleteBody(
  body: AIHostedCompleteRequest,
  userId: string,
  origin: string | null
):
  | { ok: true; taskKind: HostedCompleteTaskKind; messages: ChatMessage[] }
  | { ok: false; response: Response } {
  const taskKind = parseHostedCompleteTaskKind(body.taskKind)
  if (taskKind === null) {
    logInfo('hosted_complete_rejected', {
      reason: 'invalid_task_kind',
      userId,
      taskKind: typeof body.taskKind === 'string' ? body.taskKind : typeof body.taskKind,
      ...summarizeMessageShape(body.messages)
    })
    return {
      ok: false,
      response: errorJson({ error: 'invalid_task_kind' }, 400, origin)
    }
  }

  // bare prompt（无 messages）一律 400；拒掉的请求不扣配额
  if (!body.messages || !Array.isArray(body.messages)) {
    logInfo('hosted_complete_rejected', {
      reason: 'missing_messages',
      userId,
      taskKind,
      hasPrompt: Boolean(body.prompt?.trim())
    })
    return {
      ok: false,
      response: errorJson({ error: 'missing_messages' }, 400, origin)
    }
  }

  const messages = body.messages.filter(
    m =>
      m.content.trim().length > 0 &&
      (m.role === 'system' || m.role === 'user' || m.role === 'assistant')
  )

  if (messages.length !== 2 || messages[0]?.role !== 'system' || messages[1]?.role !== 'user') {
    logInfo('hosted_complete_rejected', {
      reason: 'invalid_messages',
      userId,
      taskKind,
      ...summarizeMessageShape(messages)
    })
    return {
      ok: false,
      response: errorJson({ error: 'invalid_messages' }, 400, origin)
    }
  }

  const systemContent = messages[0]!.content
  if (!validateHostedSystemPrompt(taskKind, systemContent)) {
    logInfo('hosted_complete_rejected', {
      reason: 'invalid_system_prompt',
      userId,
      taskKind,
      systemLength: systemContent.length,
      ...summarizeMessageShape(messages)
    })
    return {
      ok: false,
      response: errorJson({ error: 'invalid_system_prompt' }, 400, origin)
    }
  }

  return { ok: true, taskKind, messages }
}

/**
 * 处理托管 LLM 文本补全（须登录或试用令牌；Free/Pro/匿名/试用配额分档）。
 */
export async function handleHostedComplete(
  request: Request,
  env: Env,
  userId: string,
  trial?: HostedTrialAuthContext
): Promise<Response> {
  const origin = request.headers.get('origin')
  const startedAt = Date.now()
  const subjectId = trial?.isTrial ? trial.trialRecord.installId : userId

  if (!isAiChatProviderConfigured(env)) {
    logInfo('hosted_complete_rejected', {
      reason: 'ai_provider_not_configured',
      userId: subjectId,
      isTrial: Boolean(trial?.isTrial)
    })
    return errorJson({ error: 'ai_provider_not_configured' }, 503, origin)
  }

  let body: AIHostedCompleteRequest = {}
  if (request.method === 'POST') {
    body = (await request.json().catch(() => ({}))) as AIHostedCompleteRequest
  }

  const validated = validateHostedCompleteBody(body, subjectId, origin)
  if (!validated.ok) {
    return validated.response
  }
  const { taskKind, messages } = validated

  const model = resolveHostedModelForTask(env, taskKind)
  const maxTokens = resolveHostedMaxTokensForTask(taskKind, body.maxTokens)

  // 试用令牌：peek/commit 走令牌记录终身档
  if (trial?.isTrial) {
    if (!env.AI_USAGE_KV) {
      return errorJson({ error: 'kv_not_configured' }, 503, origin)
    }
    const quotaPeek = peekTrialHostedQuota(env, trial.trialRecord)
    if (!quotaPeek.allowed) {
      logInfo('hosted_complete_quota_exceeded', {
        installId: trial.trialRecord.installId,
        taskKind,
        model,
        reason: 'quota_exceeded',
        tier: 'trial',
        used: quotaPeek.snapshot.used,
        limit: quotaPeek.snapshot.limit
      })
      // 与成功路径对齐：429 附带 embed 摘要，回填不擦除 embedUsed/Limit/Remaining
      const embed = trialEmbedSnapshotFromRecord(env, trial.trialRecord)
      const exceeded = toTrialHostedQuotaPublicSummary({
        model: resolveHostedQuotaModelName(env),
        llm: {
          tier: 'trial',
          used: quotaPeek.snapshot.used,
          limit: quotaPeek.snapshot.limit,
          remaining: quotaPeek.snapshot.remaining,
          dailyUsed: quotaPeek.snapshot.dailyUsed,
          dailyLimit: quotaPeek.snapshot.dailyLimit,
          dailyRemaining: quotaPeek.snapshot.dailyRemaining,
          resetsAt: null
        },
        embed: {
          used: embed.used,
          limit: embed.limit,
          remaining: embed.remaining
        }
      })
      return errorJson(
        {
          error: 'quota_exceeded',
          ...exceeded
        },
        429,
        origin
      )
    }

    logInfo('hosted_complete_start', {
      installId: trial.trialRecord.installId,
      isTrial: true,
      taskKind,
      model,
      hasMessages: true,
      messageCount: messages.length,
      maxTokens,
      requestedMaxTokens: body.maxTokens ?? null
    })

    try {
      const completer = resolveAiChatCompleter(env)
      // deadline 从 handler startedAt 起算（含鉴权/校验/peek 前置）
      const deadlineAt = startedAt + HOSTED_WORKER_DEADLINE_MS
      const result = await completeWithHostedRetry(
        attemptTimeoutMs =>
          completer.complete(env, {
            messages,
            maxTokens,
            ...(body.temperature !== undefined ? { temperature: body.temperature } : {}),
            model,
            disableThinking: true,
            taskKind,
            priority: 'interactive',
            upstreamTimeoutMs: attemptTimeoutMs,
            signal: request.signal
          }),
        {
          taskKind,
          model,
          subjectId: trial.trialRecord.installId,
          isTrial: true
        },
        { deadlineAt, signal: request.signal }
      )

      throwIfRequestAborted(request.signal)
      // 回包两侧均用 commit 合并后的最新 record（禁鉴权陈旧 trialRecord 倒回 embed）
      const committed = await commitTrialHostedQuota(env, trial.trialToken, trial.trialRecord)
      const snapshot = committed.snapshot
      const embed = trialEmbedSnapshotFromRecord(env, committed.record)

      logInfo('hosted_complete_ok', {
        installId: trial.trialRecord.installId,
        isTrial: true,
        taskKind,
        model: result.model,
        providerId: result.providerId,
        latencyMs: Date.now() - startedAt,
        tokensUsed: result.tokensUsed ?? null,
        promptTokens: result.promptTokens ?? null,
        completionTokens: result.completionTokens ?? null,
        promptCacheHitTokens: result.promptCacheHitTokens ?? null,
        promptCacheMissTokens: result.promptCacheMissTokens ?? null,
        textLength: result.text.length,
        outcome: 'ok'
      })

      return okJson(
        {
          text: result.text,
          provider: 'hosted',
          providerId: result.providerId,
          model: result.model,
          taskKind,
          tokensUsed: result.tokensUsed,
          promptTokens: result.promptTokens,
          completionTokens: result.completionTokens,
          quota: toTrialHostedQuotaPublicSummary({
            model: result.model,
            llm: {
              tier: 'trial',
              used: snapshot.used,
              limit: snapshot.limit,
              remaining: snapshot.remaining,
              dailyUsed: snapshot.dailyUsed,
              dailyLimit: snapshot.dailyLimit,
              dailyRemaining: snapshot.dailyRemaining,
              resetsAt: snapshot.resetsAt
            },
            embed: {
              used: embed.used,
              limit: embed.limit,
              remaining: embed.remaining
            }
          })
        },
        origin
      )
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      const stack = err instanceof Error ? err.stack : undefined
      const failure = toHostedCompleteFailureFields(err)
      const latencyMs = Date.now() - startedAt
      // outcome = 真实失败类（timeout/network/upstream_5xx…）；不再一律 provider_error
      logErrorLevel('hosted_complete_failed', {
        path: WORKER_ROUTES.AI_HOSTED_COMPLETE,
        installId: trial.trialRecord.installId,
        isTrial: true,
        taskKind,
        model,
        kind: failure.failureKind,
        latencyMs,
        outcome: failure.failureKind,
        retryable: failure.retryable,
        ...(failure.providerStatus !== undefined ? { providerStatus: failure.providerStatus } : {}),
        ...(failure.vendorCode !== undefined ? { vendorCode: failure.vendorCode } : {}),
        detail: message,
        ...(stack ? { stack } : {})
      })
      return errorJson(
        {
          error: 'hosted_complete_failed',
          failureKind: failure.failureKind,
          retryable: failure.retryable,
          latencyMs,
          ...(failure.providerStatus !== undefined
            ? { providerStatus: failure.providerStatus }
            : {}),
          ...(failure.vendorCode !== undefined ? { vendorCode: failure.vendorCode } : {})
        },
        500,
        origin
      )
    }
  }

  // 总 deadline 从 startedAt 起算；订阅 / peek 前置 IO 计入预算并各自带超时
  const deadlineAt = startedAt + HOSTED_WORKER_DEADLINE_MS

  // 订阅查询基础设施失败 / 超时 → 503；禁止折 Free 限额并 peek/扣配额；不进 provider_error
  let quotaOpts: {
    isPro: boolean
    currentPeriodStart: string | null
    currentPeriodEnd: string | null
  }
  try {
    const remainingForPro = resolveHostedRemainingMs(deadlineAt, Date.now())
    const access = await raceWithTimeout(resolveActiveProAccess(env, userId), remainingForPro)
    quotaOpts = {
      isPro: access.isPro,
      currentPeriodStart: access.currentPeriodStart,
      currentPeriodEnd: access.currentPeriodEnd
    }
  } catch (err) {
    if (isSupabaseDataAccessError(err) || isTimeoutAbortError(err)) {
      const failedBody = subscriptionStatusFailedBody(err)
      logInfo('hosted_complete_rejected', {
        reason: 'subscription_status_failed',
        reasonCode: failedBody.reasonCode,
        userId,
        taskKind,
        model,
        ...(isTimeoutAbortError(err) ? { timedOut: true } : {})
      })
      return errorJson(failedBody, 503, origin)
    }
    throw err
  }
  // peek-then-commit：不足仍 429/503；KV/超时 → 503 基础设施类（不进 hosted_complete_failed / provider_error）
  let quotaPeek: Awaited<ReturnType<typeof peekHostedQuota>>
  try {
    const remainingForPeek = resolveHostedRemainingMs(deadlineAt, Date.now())
    quotaPeek = await raceWithTimeout(peekHostedQuota(env, userId, quotaOpts), remainingForPeek)
  } catch (err) {
    logInfo('hosted_complete_rejected', {
      reason: 'kv_unavailable',
      userId,
      taskKind,
      model,
      ...(isTimeoutAbortError(err) ? { timedOut: true } : {})
    })
    return errorJson({ error: 'kv_unavailable' }, 503, origin)
  }
  if (!quotaPeek.allowed) {
    logInfo('hosted_complete_quota_exceeded', {
      userId,
      taskKind,
      model,
      reason: quotaPeek.reason ?? 'quota_exceeded',
      tier: quotaPeek.snapshot.tier,
      used: quotaPeek.snapshot.used,
      limit: quotaPeek.snapshot.limit
    })
    if (quotaPeek.reason === 'kv_not_configured') {
      return errorJson({ error: 'kv_not_configured' }, 503, origin)
    }
    return errorJson(
      {
        error: quotaPeek.reason ?? 'quota_exceeded',
        ...toHostedQuotaPublicSummary(quotaPeek.snapshot, resolveHostedQuotaModelName(env))
      },
      429,
      origin
    )
  }

  logInfo('hosted_complete_start', {
    userId,
    taskKind,
    model,
    hasMessages: true,
    messageCount: messages.length,
    maxTokens,
    requestedMaxTokens: body.maxTokens ?? null
  })

  try {
    const completer = resolveAiChatCompleter(env)
    const result = await completeWithHostedRetry(
      attemptTimeoutMs =>
        completer.complete(env, {
          messages,
          maxTokens,
          ...(body.temperature !== undefined ? { temperature: body.temperature } : {}),
          model,
          disableThinking: true,
          taskKind,
          priority: 'interactive',
          upstreamTimeoutMs: attemptTimeoutMs,
          signal: request.signal
        }),
      { taskKind, model, subjectId: userId },
      { deadlineAt, signal: request.signal }
    )

    throwIfRequestAborted(request.signal)
    const snapshot = await commitHostedQuota(env, userId, quotaPeek.snapshot, quotaOpts)

    logInfo('hosted_complete_ok', {
      userId,
      taskKind,
      model: result.model,
      providerId: result.providerId,
      latencyMs: Date.now() - startedAt,
      tokensUsed: result.tokensUsed ?? null,
      promptTokens: result.promptTokens ?? null,
      completionTokens: result.completionTokens ?? null,
      promptCacheHitTokens: result.promptCacheHitTokens ?? null,
      promptCacheMissTokens: result.promptCacheMissTokens ?? null,
      textLength: result.text.length,
      outcome: 'ok'
    })

    return okJson(
      {
        text: result.text,
        provider: 'hosted',
        providerId: result.providerId,
        model: result.model,
        taskKind,
        tokensUsed: result.tokensUsed,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        quota: toHostedQuotaPublicSummary(snapshot, result.model)
      },
      origin
    )
  } catch (err) {
    // provider 失败不扣（peek-then-commit）；重试亦在 commit 前，配额至多扣一次
    const message = err instanceof Error ? err.message : String(err)
    const stack = err instanceof Error ? err.stack : undefined
    const failure = toHostedCompleteFailureFields(err)
    const latencyMs = Date.now() - startedAt
    logErrorLevel('hosted_complete_failed', {
      path: WORKER_ROUTES.AI_HOSTED_COMPLETE,
      userId,
      taskKind,
      model,
      kind: failure.failureKind,
      latencyMs,
      outcome: failure.failureKind,
      retryable: failure.retryable,
      ...(failure.providerStatus !== undefined ? { providerStatus: failure.providerStatus } : {}),
      ...(failure.vendorCode !== undefined ? { vendorCode: failure.vendorCode } : {}),
      detail: message,
      ...(stack ? { stack } : {})
    })
    return errorJson(
      {
        error: 'hosted_complete_failed',
        failureKind: failure.failureKind,
        retryable: failure.retryable,
        latencyMs,
        ...(failure.providerStatus !== undefined ? { providerStatus: failure.providerStatus } : {}),
        ...(failure.vendorCode !== undefined ? { vendorCode: failure.vendorCode } : {})
      },
      500,
      origin
    )
  }
}
