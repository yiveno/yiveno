/**
 * DeepSeek Chat Completions adapter（第一个 AiChatProvider 实现）。
 *
 * 经 Cloudflare AI Gateway BYOK 转发：Worker 不持有 DeepSeek 钥匙。
 * 鉴权头仅 `cf-aig-authorization`（Bearer `CF_AIG_RUN_TOKEN`）与
 * `cf-aig-byok-alias: yiveno-gateway-byok`；不含 `Authorization`。
 * 恒发 `cf-aig-collect-log-payload: false` 与 `cf-aig-skip-cache: true`。
 * Gateway 非 2xx / 网络失败诚实报错，不回退直连、不静默降级。
 */

import {
  resolveDeepSeekChatCompletionsUrl,
  isDeepSeekAiGatewayEnabled,
  resolveHostedModel,
  clampCompletionMaxTokens
} from '../../config/ai-hosted'
import { resolveCompletionTokensHardCap } from '../../config/ai-task-kind'
import type { Env } from '../../types/env'
import type {
  AiChatCompleteRequest,
  AiChatCompleteResult,
  AiChatMessage,
  AiChatProvider
} from './ai-chat-provider'
import {
  AiProviderError,
  classifyAiProviderError,
  classifyFetchFailure,
  normalizeVendorCode,
  parseRetryAfterMs,
  pickRateLimitHeaders,
  sanitizeAiProviderDetails
} from './ai-provider-error'
import { resolveUpstreamFetchSignal } from './upstream-fetch-signal'

const PROVIDER_ID = 'deepseek'

/** AI Gateway BYOK 别名（Dashboard 录入；非默认别名，请求必须带此头） */
const CF_AIG_BYOK_ALIAS = 'yiveno-gateway-byok'

/** Gateway / DeepSeek 错误体；code 2009 = BYOK 侧 key 被拒（可能是 number 或 string） */
interface DeepSeekChatResponse {
  choices?: Array<{
    finish_reason?: string
    message?: {
      content?: string
      reasoning_content?: string
    }
  }>
  usage?: {
    prompt_tokens?: number
    completion_tokens?: number
    total_tokens?: number
    prompt_cache_hit_tokens?: number
    prompt_cache_miss_tokens?: number
  }
  error?: {
    message?: string
    code?: number | string
    type?: string
    details?: unknown
  }
}

function buildChatBody(
  model: string,
  messages: AiChatMessage[],
  maxTokens: number,
  temperature: number,
  disableThinking: boolean
): string {
  return JSON.stringify({
    model,
    messages,
    max_tokens: maxTokens,
    temperature,
    thinking: { type: disableThinking ? 'disabled' : 'enabled' }
  })
}

/**
 * Gateway BYOK 请求头：不得含 Authorization，不得引用 DeepSeek 钥匙。
 */
function buildGatewayByokHeaders(runToken: string): Record<string, string> {
  return {
    'content-type': 'application/json',
    'user-agent': 'yiveno-worker/deepseek-via-aigateway',
    'cf-aig-authorization': `Bearer ${runToken}`,
    'cf-aig-byok-alias': CF_AIG_BYOK_ALIAS,
    // 只关 payload 正文日志；token/费用/延迟等元数据仍由 Gateway 采集
    'cf-aig-collect-log-payload': 'false',
    'cf-aig-skip-cache': 'true'
  }
}

function formatUpstreamError(status: number, message: string, errorCode?: number | string): string {
  if (status === 401 && String(errorCode) === '2009') {
    return (
      'deepseek_byok_key_rejected: Gateway BYOK 侧 DeepSeek key 被拒（错误码 2009）。' +
      '请检查 AI Gateway 别名 yiveno-gateway-byok 录入的钥匙或账户余额。'
    )
  }
  if (status === 401) {
    return `ai_gateway_unauthorized: ${message || 'Unauthorized'}（检查 CF_AIG_RUN_TOKEN 与 cf-aig-byok-alias）`
  }
  return message || 'deepseek_request_failed'
}

function resolveMessages(request: AiChatCompleteRequest): AiChatMessage[] {
  if (request.messages && request.messages.length > 0) {
    return request.messages
  }
  const prompt = request.prompt?.trim() ?? ''
  return [{ role: 'user', content: prompt || ' ' }]
}

async function readJsonPayload(
  response: Response
): Promise<
  { ok: true; payload: DeepSeekChatResponse } | { ok: false; responseBodyLength: number }
> {
  const raw = await response.text()
  try {
    return { ok: true, payload: JSON.parse(raw) as DeepSeekChatResponse }
  } catch {
    return { ok: false, responseBodyLength: raw.length }
  }
}

function throwDeepSeekUpstreamFailure(args: {
  model: string
  status: number
  statusText: string
  headers: Headers
  payload: DeepSeekChatResponse | null
  nonJsonBodyLength?: number
}): never {
  const err = args.payload?.error
  const failMessage = err?.message || args.statusText || 'deepseek_request_failed'
  const vendorCode = normalizeVendorCode(err?.code)
  const causeMessage = formatUpstreamError(args.status, failMessage, err?.code)

  const detailsSource = {
    path: 'gateway' as const,
    ...(err?.type !== undefined ? { type: err.type } : {}),
    ...(err?.details !== undefined ? { vendorDetails: err.details } : {}),
    ...(args.nonJsonBodyLength !== undefined
      ? { responseBodyLength: args.nonJsonBodyLength, jsonParseFailed: true as const }
      : {})
  }
  const details = sanitizeAiProviderDetails(detailsSource)
  const rateLimitHeaders = pickRateLimitHeaders(args.headers)
  const retryAfterMs = parseRetryAfterMs(args.headers, err?.details)
  const classifyDetails = err?.details ?? detailsSource
  const kind = classifyAiProviderError({
    status: args.status,
    message: causeMessage,
    headers: args.headers,
    ...(vendorCode !== undefined ? { vendorCode } : {}),
    ...(classifyDetails !== undefined ? { details: classifyDetails } : {})
  })

  throw new AiProviderError({
    kind,
    providerId: PROVIDER_ID,
    vendor: 'deepseek',
    model: args.model,
    status: args.status,
    causeMessage,
    ...(vendorCode !== undefined ? { vendorCode } : {}),
    ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
    ...(rateLimitHeaders !== undefined ? { rateLimitHeaders } : {}),
    ...(details !== undefined ? { details } : {})
  })
}

export const deepseekAiChatProvider: AiChatProvider = {
  id: PROVIDER_ID,

  isConfigured(env: Env): boolean {
    return Boolean(env.CF_AIG_RUN_TOKEN?.trim())
  },

  async complete(env: Env, request: AiChatCompleteRequest): Promise<AiChatCompleteResult> {
    const runToken = env.CF_AIG_RUN_TOKEN?.trim()
    if (!runToken) {
      throw new AiProviderError({
        kind: 'misconfigured',
        providerId: PROVIDER_ID,
        vendor: 'deepseek',
        causeMessage: 'CF_AIG_RUN_TOKEN 未配置'
      })
    }

    if (!isDeepSeekAiGatewayEnabled(env)) {
      throw new AiProviderError({
        kind: 'misconfigured',
        providerId: PROVIDER_ID,
        vendor: 'deepseek',
        causeMessage:
          'deepseek_gateway_required: DeepSeek 仅经 AI Gateway BYOK；需配置 AI_GATEWAY_ACCOUNT_ID 与 AI_GATEWAY_ID'
      })
    }

    const completionsUrl = resolveDeepSeekChatCompletionsUrl(env)
    // DeepSeek 原生模型名不含斜杠。生产默认 AI_HOSTED_MODEL 已是 DeepInfra 目录名
    //（如 deepseek-ai/DeepSeek-V4.1-Flash-1214）；AI_PROVIDER=deepseek 回滚时若仍沿用该名会上游 400。
    // 含斜杠时回退 deepseek-flash（勿用 AI_HOSTED_DEFAULT_MODEL——其本身亦为 DeepInfra 斜杠名）。
    const rawModel = request.model?.trim() || resolveHostedModel(env)
    const model = rawModel.includes('/') ? 'deepseek-flash' : rawModel
    // 尊重任务天花板（dreaming 可达 3000）；无 taskKind 仍硬顶 1024
    const maxTokens = clampCompletionMaxTokens(
      request.maxTokens,
      256,
      resolveCompletionTokensHardCap(request.taskKind)
    )
    const temperature = request.temperature ?? 0.6
    const disableThinking = request.disableThinking !== false
    const messages = resolveMessages(request)
    const body = buildChatBody(model, messages, maxTokens, temperature, disableThinking)

    const signal = resolveUpstreamFetchSignal(request.upstreamTimeoutMs, request.signal)
    const fetchInit: RequestInit = {
      method: 'POST',
      headers: buildGatewayByokHeaders(runToken),
      body,
      ...(signal ? { signal } : {})
    }

    // fetch + 读 body 同一 try：超时可在响应头后触发，须经 classifyFetchFailure
    try {
      const response = await fetch(completionsUrl, fetchInit)

      if (!response.ok) {
        const parsed = await readJsonPayload(response)
        if (parsed.ok) {
          throwDeepSeekUpstreamFailure({
            model,
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
            payload: parsed.payload
          })
        }
        throwDeepSeekUpstreamFailure({
          model,
          status: response.status,
          statusText: response.statusText,
          headers: response.headers,
          payload: null,
          nonJsonBodyLength: parsed.responseBodyLength
        })
      }

      const parsed = await readJsonPayload(response)
      if (!parsed.ok) {
        throw new AiProviderError({
          kind: 'invalid_response',
          providerId: PROVIDER_ID,
          vendor: 'deepseek',
          model,
          status: response.status,
          causeMessage: 'deepseek_invalid_response:json_parse_failed',
          details: sanitizeAiProviderDetails({
            responseBodyLength: parsed.responseBodyLength,
            jsonParseFailed: true
          })
        })
      }

      const payload = parsed.payload
      const choice = payload.choices?.[0]
      const message = choice?.message
      // P2-04：只用 content；禁回退 reasoning_content（CoT 不进业务结果）
      const text = message?.content?.trim() ?? ''
      if (!text) {
        const finishReason = choice?.finish_reason ?? 'unknown'
        throw new AiProviderError({
          kind: 'empty_response',
          providerId: PROVIDER_ID,
          vendor: 'deepseek',
          model,
          status: response.status,
          causeMessage: `deepseek_empty_response:${finishReason}`,
          details: sanitizeAiProviderDetails({ finishReason })
        })
      }

      const usage = payload.usage
      return {
        text,
        model,
        providerId: PROVIDER_ID,
        ...(usage?.total_tokens !== undefined ? { tokensUsed: usage.total_tokens } : {}),
        ...(usage?.prompt_tokens !== undefined ? { promptTokens: usage.prompt_tokens } : {}),
        ...(usage?.completion_tokens !== undefined
          ? { completionTokens: usage.completion_tokens }
          : {}),
        ...(typeof usage?.prompt_cache_hit_tokens === 'number' &&
        Number.isFinite(usage.prompt_cache_hit_tokens)
          ? { promptCacheHitTokens: usage.prompt_cache_hit_tokens }
          : {}),
        ...(typeof usage?.prompt_cache_miss_tokens === 'number' &&
        Number.isFinite(usage.prompt_cache_miss_tokens)
          ? { promptCacheMissTokens: usage.prompt_cache_miss_tokens }
          : {})
      }
    } catch (err) {
      if (err instanceof AiProviderError) throw err
      const kind = classifyFetchFailure(err)
      const causeMessage =
        err instanceof Error ? err.message : `deepseek_fetch_failed:${String(err)}`
      throw new AiProviderError({
        kind,
        providerId: PROVIDER_ID,
        vendor: 'deepseek',
        model,
        causeMessage
      })
    }
  }
}

/**
 * 兼容旧调用点：委托给 deepseekAiChatProvider。
 * 新代码请优先 resolveAiChatProvider(env).complete(...)。
 */
export async function completeWithDeepSeek(
  env: Env,
  prompt: string,
  options?: {
    maxTokens?: number
    temperature?: number
    disableThinking?: boolean
    messages?: AiChatMessage[]
  }
): Promise<{
  text: string
  model: string
  tokensUsed?: number
  promptTokens?: number
  completionTokens?: number
  promptCacheHitTokens?: number
  promptCacheMissTokens?: number
}> {
  const result = await deepseekAiChatProvider.complete(env, {
    prompt,
    ...(options?.messages ? { messages: options.messages } : {}),
    ...(options?.maxTokens !== undefined ? { maxTokens: options.maxTokens } : {}),
    ...(options?.temperature !== undefined ? { temperature: options.temperature } : {}),
    ...(options?.disableThinking !== undefined ? { disableThinking: options.disableThinking } : {})
  })
  return {
    text: result.text,
    model: result.model,
    ...(result.tokensUsed !== undefined ? { tokensUsed: result.tokensUsed } : {}),
    ...(result.promptTokens !== undefined ? { promptTokens: result.promptTokens } : {}),
    ...(result.completionTokens !== undefined ? { completionTokens: result.completionTokens } : {}),
    ...(result.promptCacheHitTokens !== undefined
      ? { promptCacheHitTokens: result.promptCacheHitTokens }
      : {}),
    ...(result.promptCacheMissTokens !== undefined
      ? { promptCacheMissTokens: result.promptCacheMissTokens }
      : {})
  }
}
