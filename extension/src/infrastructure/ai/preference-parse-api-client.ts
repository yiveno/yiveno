/**
 * 偏好自由文本解析：POST /api/ai/preference/parse（计 1 次配额）。
 */

import { z } from 'zod'

import { PreferenceAiParseProposalSchema } from '@/core/preferences/parse-preference-import'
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

const PreferenceParseHttpSchema = z.object({
  proposal: PreferenceAiParseProposalSchema,
  model: z.string().optional()
})

export type PreferenceAiParseClientResult =
  | { ok: true; proposal: z.infer<typeof PreferenceAiParseProposalSchema> }
  | { ok: false; errorCode: string }

/**
 * 请求自由文本解析。无票 / 网络 / 非 2xx → ok:false（调用方回退整段亲写）。
 */
export async function requestPreferenceAiParse(input: {
  text: string
  locale: 'en' | 'zh_CN'
}): Promise<PreferenceAiParseClientResult> {
  const accessToken = await getWorkerApiAccessToken()
  if (!accessToken) {
    logger.warn('Preferences', '偏好 AI 解析无 accessToken')
    return { ok: false, errorCode: 'no_token' }
  }

  const url = `${resolveApiBaseUrl()}${WORKER_ROUTES.AI_PREFERENCE_PARSE}`
  const epochAtStart = getSessionEpoch()
  logger.info('Preferences', '偏好 AI 解析开始', {
    textLength: input.text.length,
    locale: input.locale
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
        text: input.text.slice(0, 12_000),
        locale: input.locale
      }),
      signal: AbortSignal.timeout(60_000)
    })
  } catch (error) {
    logger.warn('Preferences', '偏好 AI 解析网络失败', {
      failureKind: classifyFetchFailureKind(error),
      error: error instanceof Error ? error.message : String(error)
    })
    return { ok: false, errorCode: 'network_error' }
  }

  const raw = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) {
    const errorCode = typeof raw.error === 'string' ? raw.error : `http_${response.status}`
    logger.warn('Preferences', '偏好 AI 解析 HTTP 失败', {
      status: response.status,
      errorCode
    })
    if (response.status === 429) {
      scheduleHostedQuotaActionBackfill(raw, epochAtStart)
    }
    return { ok: false, errorCode }
  }

  const parsed = PreferenceParseHttpSchema.safeParse(raw)
  if (!parsed.success) {
    logger.warn('Preferences', '偏好 AI 解析响应 schema 失败')
    return { ok: false, errorCode: 'schema_failed' }
  }
  scheduleHostedQuotaActionBackfill(raw, epochAtStart)
  return { ok: true, proposal: parsed.data.proposal }
}
