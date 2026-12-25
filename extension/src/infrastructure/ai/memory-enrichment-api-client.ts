/**
 * Capture enrichment：经 Cloudflare Worker 拉取结构化提议（扩展不持有 API Key）。
 * 调用方负责 mergeMemoryClueEnrichment 后写 IndexedDB；本模块不落库。
 * 须 Bearer（device token / 迁移窗 access）；无 token → enrichment_missing_auth，调用方降级规则-only。
 */

import {
  parseMemoryEnrichmentProposal,
  type MemoryEnrichmentProposal
} from '@/core/memory/memory-enrichment-proposal'
import type { MemoryClueEnrichment } from '@/core/memory/enrich-memory-clues'
import { resolveApiBaseUrl } from '@/infrastructure/ai/clue-understand-api-client'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import { logger } from '@/infrastructure/logging/logger'
import { WORKER_ROUTES } from '@yiveno/types'

export type MemoryEnrichmentCompleteInput = {
  title?: string
  text?: string
  url?: string
  domain?: string
  note?: string
  /** 手动摘录待生成标题时传 true；缺省/false 不要求 Worker 产出 title。 */
  wantTitle?: boolean
  ruleHints?: Pick<MemoryClueEnrichment, 'tags' | 'keywords' | 'entities'>
}

export type MemoryEnrichmentCompleteResult = {
  proposal: MemoryEnrichmentProposal
  model?: string
  providerId?: string
  tokensUsed?: number
}

type EnrichmentApiResponse = {
  proposal?: unknown
  error?: string
  model?: string
  providerId?: string
  tokensUsed?: number
}

/**
 * 请求 WORKER_ROUTES.AI_ENRICHMENT_COMPLETE；失败抛错，由调用方降级规则-only。
 */
export async function requestMemoryEnrichmentProposal(
  input: MemoryEnrichmentCompleteInput,
  apiBaseUrl: string = resolveApiBaseUrl()
): Promise<MemoryEnrichmentCompleteResult> {
  const accessToken = await getWorkerApiAccessToken()
  if (!accessToken) {
    throw new Error('enrichment_missing_auth')
  }

  const base = apiBaseUrl.replace(/\/$/, '')
  const url = `${base}${WORKER_ROUTES.AI_ENRICHMENT_COMPLETE}`

  logger.info('MemoryEnrichment', '提议请求开始', {
    url,
    titlePreview: input.title?.slice(0, 48),
    wantTitle: Boolean(input.wantTitle),
    hasRuleHints: Boolean(input.ruleHints)
  })
  const startedAt = Date.now()

  // 缺超时会挂死 body；AbortSignal.timeout 覆盖 fetch+读 body
  const signal = AbortSignal.timeout(60_000)
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify(input),
      signal
    })
  } catch (error) {
    logger.error('MemoryEnrichment', '提议请求网络失败', {
      url,
      failureKind: 'network',
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error)
    })
    throw error
  }

  let payload: EnrichmentApiResponse
  try {
    payload = (await response.json()) as EnrichmentApiResponse
  } catch (error) {
    // 禁 .catch 吞 Abort/超时；空 body 仍按 {} 走校验
    if (signal.aborted) {
      throw error
    }
    payload = {}
  }
  if (!response.ok) {
    logger.warn('MemoryEnrichment', '提议请求非 2xx', {
      url,
      failureKind: 'http',
      status: response.status,
      durationMs: Date.now() - startedAt,
      error: payload.error ?? response.statusText
    })
    throw new Error(payload.error || response.statusText || 'enrichment_complete_failed')
  }

  const proposal = parseMemoryEnrichmentProposal(payload.proposal)
  if (!proposal) {
    logger.warn('MemoryEnrichment', '提议响应未通过 Zod', {
      url,
      failureKind: 'invalid_response',
      durationMs: Date.now() - startedAt,
      model: payload.model
    })
    throw new Error('enrichment_proposal_invalid')
  }

  logger.info('MemoryEnrichment', '提议请求成功', {
    url,
    status: response.status,
    durationMs: Date.now() - startedAt,
    model: payload.model,
    providerId: payload.providerId,
    tokensUsed: payload.tokensUsed,
    keywordCount: proposal.keywords?.length ?? 0,
    entityCount: proposal.entities?.length ?? 0,
    hasSummary: Boolean(proposal.summary)
  })

  return {
    proposal,
    ...(payload.model !== undefined ? { model: payload.model } : {}),
    ...(payload.providerId !== undefined ? { providerId: payload.providerId } : {}),
    ...(payload.tokensUsed !== undefined ? { tokensUsed: payload.tokensUsed } : {})
  }
}
