/**
 * 手动摘录轻量命题标题：经 Worker `POST /api/ai/enrichment/title`。
 * 复用 enrichment 鉴权与日配额池；失败由调用方静默降级。
 */

import { combineAbortSignals } from '@/core/recall/sane/combine-abort-signals'
import { resolveApiBaseUrl } from '@/infrastructure/ai/clue-understand-api-client'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import { logger } from '@/infrastructure/logging/logger'
import { WORKER_ROUTES } from '@yiveno/types'

export type MemoryTitleCompleteInput = {
  text: string
  url?: string
  domain?: string
  sourceLabel?: string
  signal?: AbortSignal
}

export type MemoryTitleCompleteResult = {
  title: string
  model?: string
  providerId?: string
  tokensUsed?: number
}

type TitleApiResponse = {
  title?: unknown
  error?: string
  model?: string
  providerId?: string
  tokensUsed?: number
}

/**
 * 请求轻量标题；无 token / 非 2xx / 无效响应均抛错，由弹窗静默恢复。
 */
export async function requestMemoryTitleComplete(
  input: MemoryTitleCompleteInput,
  apiBaseUrl: string = resolveApiBaseUrl()
): Promise<MemoryTitleCompleteResult> {
  const accessToken = await getWorkerApiAccessToken()
  if (!accessToken) {
    throw new Error('enrichment_title_missing_auth')
  }

  const base = apiBaseUrl.replace(/\/$/, '')
  const url = `${base}${WORKER_ROUTES.AI_ENRICHMENT_TITLE}`
  const text = input.text.trim()
  if (!text) {
    throw new Error('enrichment_title_missing_text')
  }

  logger.info('MemoryEnrichment', '轻量标题请求开始', {
    url,
    textLength: text.length,
    hasSourceLabel: Boolean(input.sourceLabel?.trim())
  })
  const startedAt = Date.now()

  const signal =
    combineAbortSignals([AbortSignal.timeout(60_000), input.signal]) ?? AbortSignal.timeout(60_000)
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({
        text,
        ...(input.url?.trim() ? { url: input.url.trim() } : {}),
        ...(input.domain?.trim() ? { domain: input.domain.trim() } : {}),
        ...(input.sourceLabel?.trim() ? { sourceLabel: input.sourceLabel.trim() } : {})
      }),
      signal
    })
  } catch (error) {
    if (signal.aborted) {
      throw error
    }
    logger.error('MemoryEnrichment', '轻量标题网络失败', {
      url,
      failureKind: 'network',
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error)
    })
    throw error
  }

  let payload: TitleApiResponse
  try {
    payload = (await response.json()) as TitleApiResponse
  } catch (error) {
    if (signal.aborted) {
      throw error
    }
    payload = {}
  }
  if (!response.ok) {
    logger.warn('MemoryEnrichment', '轻量标题非 2xx', {
      url,
      failureKind: 'http',
      status: response.status,
      durationMs: Date.now() - startedAt,
      error: payload.error ?? response.statusText
    })
    throw new Error(payload.error || response.statusText || 'enrichment_title_failed')
  }

  const title = typeof payload.title === 'string' ? payload.title.trim() : ''
  if (!title) {
    logger.warn('MemoryEnrichment', '轻量标题响应无 title', {
      url,
      failureKind: 'invalid_response',
      durationMs: Date.now() - startedAt
    })
    throw new Error('enrichment_title_invalid')
  }

  logger.info('MemoryEnrichment', '轻量标题成功', {
    url,
    status: response.status,
    durationMs: Date.now() - startedAt,
    model: payload.model,
    providerId: payload.providerId,
    titlePreview: title.slice(0, 48)
  })

  return {
    title,
    ...(payload.model !== undefined ? { model: payload.model } : {}),
    ...(payload.providerId !== undefined ? { providerId: payload.providerId } : {}),
    ...(payload.tokensUsed !== undefined ? { tokensUsed: payload.tokensUsed } : {})
  }
}
