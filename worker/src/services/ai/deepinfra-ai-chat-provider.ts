/**
 * DeepInfra Chat Completions adapter（OpenAI 兼容）。
 *
 * 直连 `api.deepinfra.com`；鉴权 `Authorization: Bearer DEEPINFRA_API_KEY`。
 * 结构化 JSON 场景默认 `reasoning_effort=none`（关思考链）；只读 `content`，禁回退 `reasoning_content`。
 */

import {
  DEEPINFRA_OPENAI_CHAT_COMPLETIONS_URL,
  resolveHostedModel,
  clampCompletionMaxTokens
} from '../../config/ai-hosted'
import { resolveCompletionTokensHardCap, type AiChatTaskKind } from '../../config/ai-task-kind'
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

const PROVIDER_ID = 'deepinfra'

interface DeepInfraChatResponse {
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
    cached_tokens?: number
    prompt_cache_hit_tokens?: number
    prompt_cache_miss_tokens?: number
    prompt_tokens_details?: {
      cached_tokens?: number
    }
  }
  error?: {
    message?: string
    code?: number | string
    type?: string
    details?: unknown
  }
}

/** FNV-1a 32 位 → 8 位小写 hex（prompt_cache_key 派生；纯函数可测）。 */
export function fnv1a32Hex(input: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/**
 * 首条 system 且 content ≥ 1000 chars 时派生 prompt_cache_key。
 * 格式：yiveno:{taskKind|hosted}:{fnv1a32Hex(system)}
 */
export function resolveDeepInfraPromptCacheKey(
  messages: AiChatMessage[],
  taskKind: AiChatTaskKind | undefined
): string | undefined {
  const first = messages[0]
  if (!first || first.role !== 'system') return undefined
  if (first.content.length < 1000) return undefined
  const kindSeg = taskKind ?? 'hosted'
  return `yiveno:${kindSeg}:${fnv1a32Hex(first.content)}`
}

function resolveMessages(request: AiChatCompleteRequest): AiChatMessage[] {
  if (request.messages && request.messages.length > 0) {
    return request.messages
  }
  const prompt = request.prompt?.trim() ?? ''
  return [{ role: 'user', content: prompt || ' ' }]
}

export function buildChatBody(
  model: string,
  messages: AiChatMessage[],
  maxTokens: number,
  temperature: number,
  disableThinking: boolean,
  taskKind?: AiChatTaskKind
): string {
  const payload: Record<string, unknown> = {
    model,
    messages,
    max_tokens: maxTokens,
    temperature
  }
  if (disableThinking) {
    payload.reasoning_effort = 'none'
  }
  const promptCacheKey = resolveDeepInfraPromptCacheKey(messages, taskKind)
  if (promptCacheKey !== undefined) {
    payload.prompt_cache_key = promptCacheKey
  }
  return JSON.stringify(payload)
}

function mapDeepInfraPromptCacheHitTokens(
  usage: DeepInfraChatResponse['usage']
): number | undefined {
  if (!usage) return undefined
  if (
    typeof usage.prompt_cache_hit_tokens === 'number' &&
    Number.isFinite(usage.prompt_cache_hit_tokens)
  ) {
    return usage.prompt_cache_hit_tokens
  }
  if (typeof usage.cached_tokens === 'number' && Number.isFinite(usage.cached_tokens)) {
    return usage.cached_tokens
  }
  const nested = usage.prompt_tokens_details?.cached_tokens
  if (typeof nested === 'number' && Number.isFinite(nested)) {
    return nested
  }
  return undefined
}

/**
 * miss：优先上游 prompt_cache_miss_tokens；否则 prompt_tokens − hit（皆有限数字时）；否则不填。
 */
export function mapDeepInfraPromptCacheMissTokens(
  usage: DeepInfraChatResponse['usage'],
  promptCacheHitTokens: number | undefined
): number | undefined {
  if (!usage) return undefined
  if (
    typeof usage.prompt_cache_miss_tokens === 'number' &&
    Number.isFinite(usage.prompt_cache_miss_tokens)
  ) {
    return usage.prompt_cache_miss_tokens
  }
  const promptTokens = usage.prompt_tokens
  if (
    typeof promptTokens === 'number' &&
    Number.isFinite(promptTokens) &&
    typeof promptCacheHitTokens === 'number' &&
    Number.isFinite(promptCacheHitTokens)
  ) {
    return Math.max(0, promptTokens - promptCacheHitTokens)
  }
  return undefined
}

async function readJsonPayload(
  response: Response
): Promise<
  { ok: true; payload: DeepInfraChatResponse } | { ok: false; responseBodyLength: number }
> {
  const raw = await response.text()
  try {
    return { ok: true, payload: JSON.parse(raw) as DeepInfraChatResponse }
  } catch {
    return { ok: false, responseBodyLength: raw.length }
  }
}

function throwDeepInfraUpstreamFailure(args: {
  model: string
  status: number
  statusText: string
  headers: Headers
  payload: DeepInfraChatResponse | null
  nonJsonBodyLength?: number
}): never {
  const err = args.payload?.error
  const failMessage = err?.message || args.statusText || 'deepinfra_request_failed'
  const vendorCode = normalizeVendorCode(err?.code)
  const detailsSource = {
    path: 'deepinfra' as const,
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
    message: failMessage,
    headers: args.headers,
    ...(vendorCode !== undefined ? { vendorCode } : {}),
    ...(classifyDetails !== undefined ? { details: classifyDetails } : {})
  })

  throw new AiProviderError({
    kind,
    providerId: PROVIDER_ID,
    vendor: 'deepinfra',
    model: args.model,
    status: args.status,
    causeMessage: failMessage,
    ...(vendorCode !== undefined ? { vendorCode } : {}),
    ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
    ...(rateLimitHeaders !== undefined ? { rateLimitHeaders } : {}),
    ...(details !== undefined ? { details } : {})
  })
}

export const deepinfraAiChatProvider: AiChatProvider = {
  id: PROVIDER_ID,

  isConfigured(env: Env): boolean {
    return Boolean(env.DEEPINFRA_API_KEY?.trim())
  },

  async complete(env: Env, request: AiChatCompleteRequest): Promise<AiChatCompleteResult> {
    const apiKey = env.DEEPINFRA_API_KEY?.trim()
    if (!apiKey) {
      throw new AiProviderError({
        kind: 'misconfigured',
        providerId: PROVIDER_ID,
        vendor: 'deepinfra',
        causeMessage: 'DEEPINFRA_API_KEY 未配置'
      })
    }

    const model = request.model?.trim() || resolveHostedModel(env)
    const maxTokens = clampCompletionMaxTokens(
      request.maxTokens,
      256,
      resolveCompletionTokensHardCap(request.taskKind)
    )
    const temperature = request.temperature ?? 0.6
    const disableThinking = request.disableThinking !== false
    const messages = resolveMessages(request)
    const body = buildChatBody(
      model,
      messages,
      maxTokens,
      temperature,
      disableThinking,
      request.taskKind
    )

    const signal = resolveUpstreamFetchSignal(request.upstreamTimeoutMs, request.signal)
    const fetchInit: RequestInit = {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
        'user-agent': 'yiveno-worker/deepinfra'
      },
      body,
      ...(signal ? { signal } : {})
    }

    try {
      const response = await fetch(DEEPINFRA_OPENAI_CHAT_COMPLETIONS_URL, fetchInit)

      if (!response.ok) {
        const parsed = await readJsonPayload(response)
        if (parsed.ok) {
          throwDeepInfraUpstreamFailure({
            model,
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
            payload: parsed.payload
          })
        }
        throwDeepInfraUpstreamFailure({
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
          vendor: 'deepinfra',
          model,
          status: response.status,
          causeMessage: 'deepinfra_invalid_response:json_parse_failed',
          details: sanitizeAiProviderDetails({
            responseBodyLength: parsed.responseBodyLength,
            jsonParseFailed: true
          })
        })
      }

      const payload = parsed.payload
      const choice = payload.choices?.[0]
      const message = choice?.message
      const text = message?.content?.trim() ?? ''
      if (!text) {
        const finishReason = choice?.finish_reason ?? 'unknown'
        throw new AiProviderError({
          kind: 'empty_response',
          providerId: PROVIDER_ID,
          vendor: 'deepinfra',
          model,
          status: response.status,
          causeMessage: `deepinfra_empty_response:${finishReason}`,
          details: sanitizeAiProviderDetails({ finishReason })
        })
      }

      const usage = payload.usage
      const promptCacheHitTokens = mapDeepInfraPromptCacheHitTokens(usage)
      const promptCacheMissTokens = mapDeepInfraPromptCacheMissTokens(usage, promptCacheHitTokens)
      return {
        text,
        model,
        providerId: PROVIDER_ID,
        ...(usage?.total_tokens !== undefined ? { tokensUsed: usage.total_tokens } : {}),
        ...(usage?.prompt_tokens !== undefined ? { promptTokens: usage.prompt_tokens } : {}),
        ...(usage?.completion_tokens !== undefined
          ? { completionTokens: usage.completion_tokens }
          : {}),
        ...(promptCacheHitTokens !== undefined ? { promptCacheHitTokens } : {}),
        ...(promptCacheMissTokens !== undefined ? { promptCacheMissTokens } : {})
      }
    } catch (err) {
      if (err instanceof AiProviderError) throw err
      const kind = classifyFetchFailure(err)
      const causeMessage =
        err instanceof Error ? err.message : `deepinfra_fetch_failed:${String(err)}`
      throw new AiProviderError({
        kind,
        providerId: PROVIDER_ID,
        vendor: 'deepinfra',
        model,
        causeMessage
      })
    }
  }
}
