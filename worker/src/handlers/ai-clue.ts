/**
 * Recall 线索理解：扩展侧调用的聊天补全代理（key 仅在 Worker Secret）。
 * 上游厂商由 AiChatProvider + AI_PROVIDER 选择；M1 暂不强制 Pro；按 IP 日配额防刷。
 */

import type { Env } from '../types/env'
import { resolveHostedLlmViaAiGatewayForLog, resolveHostedModel } from '../config/ai-hosted'
import {
  parseAiChatTaskKind,
  resolveHostedMaxTokensForTask,
  resolveHostedModelForTask,
  type AiChatTaskKind
} from '../config/ai-task-kind'
import { isAiChatProviderConfigured, resolveAiChatProvider } from '../services/ai/ai-chat-provider'
import { resolveAiChatCompleter } from '../services/ai/ai-chat-router'
import { okJson, errorJson } from '../utils/response'
import { info as logInfo, logError } from '../utils/logger'
import { throwIfRequestAborted } from '../utils/throw-if-request-aborted'
import { WORKER_ROUTES } from '@yiveno/types'

const DEFAULT_DAILY_LIMIT = 200

export interface ClueCompleteRequestBody {
  prompt?: string
  messages?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
  maxTokens?: number
  temperature?: number
  /** 任务种类（闭集；缺省 nlu） */
  taskKind?: string
}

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

function clueDailyLimit(env: Env): number {
  const limit = Number.parseInt(env.AI_CLUE_DAILY_LIMIT ?? '', 10)
  return Number.isFinite(limit) && limit > 0 ? limit : DEFAULT_DAILY_LIMIT
}

function clueQuotaKey(ip: string): string {
  return `clue_ai:${ip}:${utcDayKey()}`
}

async function consumeClueDailyQuota(
  env: Env,
  ip: string
): Promise<
  | { allowed: true; used: number; limit: number; key: string }
  | {
      allowed: false
      used: number
      limit: number
      reason: 'quota_exceeded' | 'kv_not_configured'
    }
> {
  const dailyLimit = clueDailyLimit(env)
  const kv = env.AI_USAGE_KV
  if (!kv) {
    return { allowed: false, used: 0, limit: dailyLimit, reason: 'kv_not_configured' }
  }

  const key = clueQuotaKey(ip)
  const raw = await kv.get(key)
  const used = raw ? Number.parseInt(raw, 10) || 0 : 0
  if (used >= dailyLimit) {
    return { allowed: false, used, limit: dailyLimit, reason: 'quota_exceeded' }
  }

  await kv.put(key, String(used + 1), { expirationTtl: 60 * 60 * 48 })
  return { allowed: true, used: used + 1, limit: dailyLimit, key }
}

/** 预扣后 provider/abort 失败 → 退还 1 次（不低于 0）。 */
async function refundClueDailyQuota(env: Env, key: string): Promise<void> {
  const kv = env.AI_USAGE_KV
  if (!kv) return
  const raw = await kv.get(key)
  const used = raw ? Number.parseInt(raw, 10) || 0 : 0
  const next = Math.max(0, used - 1)
  await kv.put(key, String(next), { expirationTtl: 60 * 60 * 48 })
}

/**
 * POST /api/ai/clue/complete
 */
export async function handleClueComplete(request: Request, env: Env): Promise<Response> {
  const origin = request.headers.get('origin')
  const startedAt = Date.now()
  const ip = clientIp(request)

  let providerId = 'unknown'
  try {
    providerId = resolveAiChatProvider(env).id
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    logInfo('clue_complete_rejected', { reason: 'ai_provider_unsupported', ip, detail: message })
    return errorJson({ error: 'ai_provider_unsupported' }, 503, origin)
  }

  if (!isAiChatProviderConfigured(env)) {
    logInfo('clue_complete_rejected', {
      reason: 'ai_provider_not_configured',
      ip,
      providerId
    })
    return errorJson({ error: 'ai_provider_not_configured' }, 503, origin)
  }

  // 显式关闭：AI_CLUE_PROXY_ENABLED=false
  if (env.AI_CLUE_PROXY_ENABLED?.trim() === 'false') {
    logInfo('clue_complete_rejected', { reason: 'clue_proxy_disabled', ip })
    return errorJson({ error: 'clue_proxy_disabled' }, 403, origin)
  }

  let body: ClueCompleteRequestBody = {}
  if (request.method === 'POST') {
    body = (await request.json().catch(() => ({}))) as ClueCompleteRequestBody
  }

  const taskKind: AiChatTaskKind = parseAiChatTaskKind(body.taskKind)
  const model = resolveHostedModelForTask(env, taskKind)
  const maxTokens = resolveHostedMaxTokensForTask(taskKind, body.maxTokens)

  const hasMessages = Array.isArray(body.messages) && body.messages.length > 0
  const prompt = body.prompt?.trim() ?? ''
  if (!hasMessages && !prompt) {
    logInfo('clue_complete_rejected', {
      reason: 'missing_prompt_or_messages',
      ip,
      taskKind,
      model
    })
    return errorJson({ error: 'missing_prompt_or_messages' }, 400, origin)
  }

  const viaAiGateway = resolveHostedLlmViaAiGatewayForLog(env)
  logInfo('clue_complete_start', {
    ip,
    providerId,
    taskKind,
    model,
    hasMessages,
    messageCount: hasMessages ? body.messages!.length : 0,
    promptLength: prompt.length,
    maxTokens,
    requestedMaxTokens: body.maxTokens ?? null,
    viaAiGateway
  })

  const quota = await consumeClueDailyQuota(env, ip)
  if (!quota.allowed) {
    if (quota.reason === 'kv_not_configured') {
      logInfo('clue_complete_rejected', { reason: 'kv_not_configured', ip, taskKind, model })
      return errorJson({ error: 'kv_not_configured' }, 503, origin)
    }
    logInfo('clue_complete_quota_exceeded', {
      ip,
      taskKind,
      model,
      used: quota.used,
      limit: quota.limit,
      outcome: 'quota'
    })
    return errorJson(
      {
        error: 'quota_exceeded',
        used: quota.used,
        limit: quota.limit
      },
      429,
      origin
    )
  }

  try {
    throwIfRequestAborted(request.signal, 'clue_complete_client_aborted_before_provider')
    const completer = resolveAiChatCompleter(env)
    const result = await completer.complete(env, {
      prompt: prompt || ' ',
      maxTokens,
      temperature: body.temperature ?? 0,
      disableThinking: true,
      model,
      ...(hasMessages ? { messages: body.messages } : {}),
      taskKind,
      priority: 'interactive',
      signal: request.signal
    })

    throwIfRequestAborted(request.signal, 'clue_complete_client_aborted_before_ok')
    logInfo('clue_complete_ok', {
      ip,
      taskKind,
      latencyMs: Date.now() - startedAt,
      providerId: result.providerId,
      model: result.model || resolveHostedModel(env),
      tokensUsed: result.tokensUsed,
      promptTokens: result.promptTokens ?? null,
      completionTokens: result.completionTokens ?? null,
      textLength: result.text.length,
      quotaUsed: quota.used,
      quotaLimit: quota.limit,
      viaAiGateway,
      outcome: 'ok'
    })

    return okJson(
      {
        text: result.text,
        provider: 'clue',
        providerId: result.providerId,
        model: result.model || resolveHostedModel(env),
        taskKind,
        tokensUsed: result.tokensUsed,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        quota: {
          used: quota.used,
          limit: quota.limit,
          remaining: Math.max(0, quota.limit - quota.used)
        }
      },
      origin
    )
  } catch (err) {
    // 预扣失败路径退还，避免 abort/上游失败仍占额度
    await refundClueDailyQuota(env, quota.key).catch(() => {
      // 退还失败 fail-open：不掩盖原错误
    })
    const message = err instanceof Error ? err.message : String(err)
    logError(err, {
      path: WORKER_ROUTES.AI_CLUE_COMPLETE,
      ip,
      taskKind,
      model,
      latencyMs: Date.now() - startedAt,
      providerId,
      outcome: 'provider_error',
      detail: message
    })
    return errorJson({ error: 'clue_complete_failed' }, 500, origin)
  }
}
