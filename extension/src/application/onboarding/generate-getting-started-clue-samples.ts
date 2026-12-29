/**
 * Getting Started：挑一条真实书签 → LLM 一次 4 条口语 clue（失败回退标题模板）。
 */

import type { BookmarkVaultIndexNode } from '@/core/memory/bookmark-vault-index'
import type { GsClueSamplesOrigin } from '@/core/onboarding/gs-clue-samples'
import { resolveGettingStartedSampleSuggestions } from '@/core/onboarding/pick-getting-started-bookmark-sample'
import { ensureTrialToken } from '@/infrastructure/auth/ensure-trial-token'
import { requestGettingStartedClueSamples } from '@/infrastructure/ai/gs-clue-samples-api-client'
import { WorkerApiError } from '@/infrastructure/ai/worker-api-error'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import { t } from '@/infrastructure/i18n/t'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'
import {
  buildGsClueSamplesCacheKey,
  readGsClueSamplesCache,
  writeGsClueSamplesCache
} from '@/infrastructure/storage/gs-clue-samples-storage'

/** 鉴权/试用未就绪类失败：回退模板但禁永久缓存（可重试）。 */
const GS_AUTH_RETRYABLE_MESSAGES = new Set([
  'gs_missing_auth',
  'trial_token_not_allowed',
  'device_token_unauthorized',
  'anonymous_not_allowed',
  'unauthorized',
  'missing_authorization'
])

function isRetryableGsAuthFailure(error: unknown): boolean {
  if (error instanceof WorkerApiError) {
    return error.status === 401 || error.status === 403
  }
  if (error instanceof FetchFailureError) {
    return error.status === 401 || error.status === 403
  }
  if (!(error instanceof Error)) {
    return false
  }
  return GS_AUTH_RETRYABLE_MESSAGES.has(error.message.trim())
}

export type GenerateGettingStartedClueSamplesResult = {
  clues: string[]
  origin: GsClueSamplesOrigin
  chromeId: string
  title: string
  url?: string
  fromCache: boolean
}

function pickBookmarkSource(
  nodes: readonly BookmarkVaultIndexNode[]
): BookmarkVaultIndexNode | null {
  const bookmarks = nodes
    .filter(node => node.kind === 'bookmark' && node.title.trim().length > 0)
    .sort((a, b) => {
      const aTime = a.savedAt ? Date.parse(a.savedAt) : Number.NaN
      const bTime = b.savedAt ? Date.parse(b.savedAt) : Number.NaN
      const aOk = Number.isFinite(aTime)
      const bOk = Number.isFinite(bTime)
      if (aOk && bOk) {
        return bTime - aTime
      }
      if (aOk) {
        return -1
      }
      if (bOk) {
        return 1
      }
      return 0
    })
  return bookmarks[0] ?? null
}

function templateCluesFromNodes(
  nodes: readonly BookmarkVaultIndexNode[],
  fallbackClue: string
): string[] {
  const samples = resolveGettingStartedSampleSuggestions(nodes, fallbackClue, t)
  return samples.map(sample => sample.clue).filter(Boolean)
}

/**
 * 生成示意 clue：缓存命中直接返回；关 AI / 失败 → 标题模板。
 */
export async function generateGettingStartedClueSamples(input: {
  nodes: readonly BookmarkVaultIndexNode[]
  fallbackClue: string
}): Promise<GenerateGettingStartedClueSamplesResult | null> {
  const startedAt = flowStart('Onboarding', 'GS 示意 clue 生成')
  const source = pickBookmarkSource(input.nodes)
  if (!source) {
    const clues = templateCluesFromNodes(input.nodes, input.fallbackClue)
    if (clues.length === 0) {
      flowOk('Onboarding', 'GS 示意 clue 生成', startedAt, { empty: true })
      return null
    }
    flowOk('Onboarding', 'GS 示意 clue 生成', startedAt, {
      origin: 'template',
      clueCount: clues.length,
      noBookmark: true
    })
    return {
      clues,
      origin: 'template',
      chromeId: 'none',
      title: '',
      fromCache: false
    }
  }

  const cacheKey = buildGsClueSamplesCacheKey({
    chromeId: source.chromeId,
    title: source.title,
    ...(source.url ? { url: source.url } : {})
  })

  const cached = await readGsClueSamplesCache(cacheKey)
  if (cached) {
    flowOk('Onboarding', 'GS 示意 clue 生成', startedAt, {
      origin: cached.origin,
      fromCache: true,
      clueCount: cached.clues.length
    })
    return {
      clues: cached.clues,
      origin: cached.origin,
      chromeId: source.chromeId,
      title: cached.title,
      ...(cached.url ? { url: cached.url } : {}),
      fromCache: true
    }
  }

  const settings = await getUserSettings()
  if (!settings.aiFeaturesEnabled) {
    const clues = templateCluesFromNodes(input.nodes, input.fallbackClue)
    // 关 AI 不写缓存：同会话开 AI 后仍可走一次 LLM（§5.8 一次）
    flowOk('Onboarding', 'GS 示意 clue 生成', startedAt, {
      origin: 'template',
      aiDisabled: true,
      clueCount: clues.length
    })
    return {
      clues,
      origin: 'template',
      chromeId: source.chromeId,
      title: source.title,
      ...(source.url ? { url: source.url } : {}),
      fromCache: false
    }
  }

  try {
    // P1-07：未登录干净试用首轮 — 先 await ensure，消掉与 cold_start fire-and-forget 竞态
    const bearer = await getWorkerApiAccessToken()
    if (!bearer) {
      const ensured = await ensureTrialToken()
      if (ensured.status !== 'ready') {
        logger.info('Onboarding', 'GS 示意 clue：试用令牌未就绪，回退模板不缓存', {
          error: ensured.error,
          chromeId: source.chromeId
        })
        const clues = templateCluesFromNodes(input.nodes, input.fallbackClue)
        flowOk('Onboarding', 'GS 示意 clue 生成', startedAt, {
          origin: 'template',
          clueCount: clues.length,
          trialPending: true,
          cachedFallback: false
        })
        return {
          clues,
          origin: 'template',
          chromeId: source.chromeId,
          title: source.title,
          ...(source.url ? { url: source.url } : {}),
          fromCache: false
        }
      }
    }

    // 仅 title/url；不上传附注（clues.note）或网页正文
    const result = await requestGettingStartedClueSamples({
      title: source.title.trim(),
      ...(source.url ? { url: source.url } : {})
    })
    await writeGsClueSamplesCache({
      cacheKey,
      title: source.title,
      ...(source.url ? { url: source.url } : {}),
      clues: result.clues,
      origin: 'llm'
    })
    flowOk('Onboarding', 'GS 示意 clue 生成', startedAt, {
      origin: 'llm',
      clueCount: result.clues.length,
      model: result.model ?? null
    })
    return {
      clues: result.clues,
      origin: 'llm',
      chromeId: source.chromeId,
      title: source.title,
      ...(source.url ? { url: source.url } : {}),
      fromCache: false
    }
  } catch (error) {
    logger.warn('Onboarding', 'GS 示意 clue LLM 失败，回退模板', {
      error: error instanceof Error ? error.message : String(error),
      chromeId: source.chromeId
    })
    const clues = templateCluesFromNodes(input.nodes, input.fallbackClue)
    const authRetryable = isRetryableGsAuthFailure(error)
    // 鉴权/试用 403 等可重试：禁永久缓存模板；其它失败仍写缓存防二次烧配额
    if (!authRetryable) {
      await writeGsClueSamplesCache({
        cacheKey,
        title: source.title,
        ...(source.url ? { url: source.url } : {}),
        clues,
        origin: 'template'
      })
    }
    flowFail('Onboarding', 'GS 示意 clue 生成', startedAt, error, {
      fallback: 'template',
      clueCount: clues.length,
      cachedFallback: !authRetryable,
      authRetryable
    })
    return {
      clues,
      origin: 'template',
      chromeId: source.chromeId,
      title: source.title,
      ...(source.url ? { url: source.url } : {}),
      fromCache: false
    }
  }
}
