/**
 * 偏好正文改写：POST /api/ai/preference/optimize（计 1 次配额；失败不扣）。
 */

import { z } from 'zod'

import {
  PREFERENCE_OPTIMIZE_TEXT_MAX,
  resolvePreferenceOptimizeMaxTokens
} from '@/core/preferences/preference-optimize-limit'
import { USER_PREFERENCE_TEXT_MAX } from '@/core/preferences/user-preference'
import { getSessionEpoch } from '@/core/identity/session-epoch'
import { scheduleHostedQuotaActionBackfill } from '@/infrastructure/data-service/schedule-hosted-quota-backfill'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import { classifyFetchFailureKind } from '@/infrastructure/logging/fetch-failure'
import { logger } from '@/infrastructure/logging/logger'
import { WORKER_ROUTES } from '@yiveno/types'

function resolveApiBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL?.trim()
  if (fromEnv) {
    return fromEnv.replace(/\/$/, '')
  }
  return 'http://localhost:8787'
}

const PreferenceOptimizeProposalSchema = z.object({
  optimizedText: z.string().min(1).max(USER_PREFERENCE_TEXT_MAX)
})

const PreferenceOptimizeHttpSchema = z.object({
  proposal: PreferenceOptimizeProposalSchema,
  model: z.string().optional()
})

export type PreferenceOptimizeErrorCode =
  | 'no_token'
  | 'network_error'
  | 'provider_failed'
  | 'schema_failed'
  | 'quota_exceeded'
  | 'invalid_body'
  | 'input_too_long'
  | 'ai_provider_not_configured'
  | 'kv_not_configured'
  | string

export type PreferenceOptimizeClientResult =
  { ok: true; optimizedText: string } | { ok: false; errorCode: PreferenceOptimizeErrorCode }

/**
 * 请求偏好改写。无票 / 网络 / 非 2xx / schema → ok:false（调用方诚实归因；失败通常未计配额）。
 * 超 PREFERENCE_OPTIMIZE_TEXT_MAX 时本机直接拒，不发请求。
 */
export async function requestPreferenceOptimize(input: {
  text: string
  locale: 'en' | 'zh_CN'
  /** 可选；缺省按输入长度缩放 */
  maxTokens?: number
}): Promise<PreferenceOptimizeClientResult> {
  if (input.text.length > PREFERENCE_OPTIMIZE_TEXT_MAX) {
    logger.warn('Preferences', '偏好改写输入超可优化上限', {
      textLength: input.text.length,
      max: PREFERENCE_OPTIMIZE_TEXT_MAX
    })
    return { ok: false, errorCode: 'input_too_long' }
  }

  const accessToken = await getWorkerApiAccessToken()
  if (!accessToken) {
    logger.warn('Preferences', '偏好改写无 accessToken')
    return { ok: false, errorCode: 'no_token' }
  }

  const url = `${resolveApiBaseUrl()}${WORKER_ROUTES.AI_PREFERENCE_OPTIMIZE}`
  const maxTokens = input.maxTokens ?? resolvePreferenceOptimizeMaxTokens(input.text.length)
  const epochAtStart = getSessionEpoch()
  logger.info('Preferences', '偏好改写开始', {
    textLength: input.text.length,
    locale: input.locale,
    maxTokens
  })

  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({
        text: input.text.slice(0, PREFERENCE_OPTIMIZE_TEXT_MAX),
        locale: input.locale,
        maxTokens
      }),
      signal: AbortSignal.timeout(60_000)
    })
  } catch (error) {
    logger.warn('Preferences', '偏好改写网络失败', {
      failureKind: classifyFetchFailureKind(error),
      error: error instanceof Error ? error.message : String(error)
    })
    return { ok: false, errorCode: 'network_error' }
  }

  const raw = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) {
    const errorCode = typeof raw.error === 'string' ? raw.error : `http_${response.status}`
    logger.warn('Preferences', '偏好改写 HTTP 失败', {
      status: response.status,
      errorCode
    })
    if (errorCode === 'input_too_long') {
      return { ok: false, errorCode: 'input_too_long' }
    }
    // 仅 429 / 明确配额 error 码 → quota；禁 includes('quota')（会把 quota_commit_failed 误折）
    if (
      response.status === 429 ||
      errorCode === 'quota_exceeded' ||
      errorCode === 'daily_cap_exceeded' ||
      errorCode === 'daily_limit' ||
      errorCode === 'monthly_limit' ||
      errorCode === 'lifetime_limit'
    ) {
      if (response.status === 429) {
        scheduleHostedQuotaActionBackfill(raw, epochAtStart)
      }
      return { ok: false, errorCode: 'quota_exceeded' }
    }
    // commit 失败属基础设施：不折配额耗尽
    if (errorCode === 'quota_commit_failed') {
      return { ok: false, errorCode: 'provider_failed' }
    }
    if (errorCode === 'provider_failed' || errorCode === 'ai_provider_not_configured') {
      return { ok: false, errorCode: 'provider_failed' }
    }
    if (errorCode === 'schema_failed' || errorCode === 'json_failed') {
      return { ok: false, errorCode: 'schema_failed' }
    }
    return { ok: false, errorCode }
  }

  const parsed = PreferenceOptimizeHttpSchema.safeParse(raw)
  if (!parsed.success) {
    logger.warn('Preferences', '偏好改写响应 schema 失败')
    return { ok: false, errorCode: 'schema_failed' }
  }
  scheduleHostedQuotaActionBackfill(raw, epochAtStart)
  return { ok: true, optimizedText: parsed.data.proposal.optimizedText }
}
