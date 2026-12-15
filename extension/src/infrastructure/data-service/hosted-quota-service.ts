/**
 * ai.hosted_quota 服务：协调核 + 信封落盘 + AI 动作响应原地回填。
 * 热快照零网络；过期合并 ≤1；失败保留旧快照、不猜 0。
 * 401/403 直接上抛；仅 matching scope/apiEnv 且未超 maxStale 时回落旧信封。
 */

import {
  extractHostedQuotaSummary,
  HostedQuotaSnapshotSchema,
  type HostedQuotaSnapshotData
} from '@/core/data-service/hosted-quota'
import {
  classifyCacheEnvelope,
  makeCacheEnvelope,
  type CacheEnvelope
} from '@/core/data-service/cache-envelope'
import type { ForceFreshReason } from '@/core/data-service/force-fresh-reason'
import { getDataResourceCatalogEntry } from '@/core/data-service/resource-catalog'
import { getSessionEpoch, isSessionEpochCurrent } from '@/core/identity/session-epoch'
import {
  captureAccountSessionContext,
  shouldDiscardStaleEpochWrite,
  shouldDiscardStaleSessionWrite
} from '@/infrastructure/auth/session-epoch-guard'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import {
  fetchHostedQuota,
  HostedQuotaFetchError,
  type HostedQuotaSnapshot
} from '@/infrastructure/ai/hosted-quota-api-client'
import { WorkerApiError } from '@/infrastructure/ai/worker-api-error'
import { getDataServiceApiEnv } from '@/infrastructure/data-service/api-env'
import {
  readMatchingLocalEnvelope,
  writeCacheEnvelope
} from '@/infrastructure/data-service/cache-envelope-storage'
import { ResourceCoordinator } from '@/infrastructure/data-service/resource-coordinator'
import { logger } from '@/infrastructure/logging/logger'

export type HostedQuotaResolveOptions = {
  force?: boolean
  forceReason?: ForceFreshReason
  hasVisibleSubscriber?: boolean
}

async function resolveScopeKey(): Promise<string> {
  const binding = await getAccountBinding()
  return binding?.accountId ?? 'signed_out'
}

function toEnvelopeData(snapshot: HostedQuotaSnapshot): HostedQuotaSnapshotData {
  return HostedQuotaSnapshotSchema.parse(snapshot)
}

/**
 * 信封 data → API / 消息侧快照（exactOptionalPropertyTypes：缺省键不写 undefined）。
 */
export function toHostedQuotaClientSnapshot(data: HostedQuotaSnapshotData): HostedQuotaSnapshot {
  return {
    model: data.model,
    tier: data.tier,
    used: data.used,
    limit: data.limit,
    remaining: data.remaining,
    dailyUsed: data.dailyUsed,
    dailyLimit: data.dailyLimit,
    dailyRemaining: data.dailyRemaining,
    monthKey: data.monthKey,
    ...(data.resetsAt !== undefined ? { resetsAt: data.resetsAt } : {}),
    ...(data.embedUsed !== undefined ? { embedUsed: data.embedUsed } : {}),
    ...(data.embedLimit !== undefined ? { embedLimit: data.embedLimit } : {}),
    ...(data.embedRemaining !== undefined ? { embedRemaining: data.embedRemaining } : {})
  }
}

async function readLocalQuotaEnvelope(): Promise<CacheEnvelope<HostedQuotaSnapshotData> | null> {
  const scopeKey = await resolveScopeKey()
  return readMatchingLocalEnvelope({
    resourceKey: 'ai.hosted_quota',
    dataSchema: HostedQuotaSnapshotSchema,
    scopeKey
  })
}

async function persistQuotaEnvelope(
  data: HostedQuotaSnapshotData,
  sessionCtx: Awaited<ReturnType<typeof captureAccountSessionContext>>,
  fetchedAtMs: number = Date.now()
): Promise<CacheEnvelope<HostedQuotaSnapshotData>> {
  if (await shouldDiscardStaleSessionWrite('hosted_quota_envelope', sessionCtx)) {
    throw new Error('session_generation_invalidated')
  }
  const scopeKey = sessionCtx.accountId ?? 'signed_out'
  const envelope = makeCacheEnvelope({
    resourceKey: 'ai.hosted_quota',
    scopeKey,
    apiEnv: getDataServiceApiEnv(),
    fetchedAtMs,
    data
  })
  await writeCacheEnvelope(envelope)
  if (await shouldDiscardStaleSessionWrite('hosted_quota_post_write', sessionCtx)) {
    throw new Error('session_generation_invalidated')
  }
  return envelope
}

function isAuthStatusError(error: unknown): boolean {
  if (error instanceof WorkerApiError && (error.status === 401 || error.status === 403)) {
    return true
  }
  if (error instanceof HostedQuotaFetchError && (error.status === 401 || error.status === 403)) {
    return true
  }
  return false
}

async function fetchAndPersist(input: {
  force: boolean
  forceReason: ForceFreshReason | null
  params: { reconcile?: boolean }
  epochAtStart: number
}): Promise<CacheEnvelope<HostedQuotaSnapshotData>> {
  void input.force
  void input.forceReason
  void input.params
  const sessionCtx = await captureAccountSessionContext()
  if (!isSessionEpochCurrent(input.epochAtStart)) {
    throw new Error('session_generation_invalidated')
  }

  const accessToken = await getWorkerApiAccessToken()
  if (!accessToken) {
    throw new Error('hosted_quota_auth_required')
  }

  try {
    const remote = await fetchHostedQuota(accessToken)
    if (shouldDiscardStaleEpochWrite('hosted_quota_fetch', input.epochAtStart)) {
      throw new Error('session_generation_invalidated')
    }
    return await persistQuotaEnvelope(toEnvelopeData(remote), sessionCtx)
  } catch (error) {
    // 401 / 403 直接上抛，不回落旧信封
    if (isAuthStatusError(error)) {
      throw error
    }
    if (shouldDiscardStaleEpochWrite('hosted_quota_error', input.epochAtStart)) {
      throw new Error('session_generation_invalidated')
    }
    // 仅 existing 匹配 scope/apiEnv 且未超 maxStale 时回落
    const existing = await readLocalQuotaEnvelope()
    if (existing) {
      const entry = getDataResourceCatalogEntry('ai.hosted_quota')
      const freshness = classifyCacheEnvelope(existing, {
        resourceKey: 'ai.hosted_quota',
        scopeKey: sessionCtx.accountId ?? 'signed_out',
        apiEnv: getDataServiceApiEnv(),
        ...(entry ? { schemaVersion: entry.schemaVersion } : {})
      })
      if (freshness === 'fresh' || freshness === 'stale_ok') {
        logger.warn('DataService', '托管配额拉取失败，沿用本地信封', {
          fetchedAtMs: existing.fetchedAtMs,
          error: error instanceof Error ? error.message : String(error)
        })
        return existing
      }
    }
    throw error
  }
}

let hostedQuotaCoordinator: ResourceCoordinator<HostedQuotaSnapshotData> | null = null

function getHostedQuotaCoordinator(): ResourceCoordinator<HostedQuotaSnapshotData> {
  if (!hostedQuotaCoordinator) {
    hostedQuotaCoordinator = new ResourceCoordinator<HostedQuotaSnapshotData>({
      resourceKey: 'ai.hosted_quota',
      readLocal: readLocalQuotaEnvelope,
      fetchRemote: fetchAndPersist,
      scopeKeyResolver: resolveScopeKey
    })
  }
  return hostedQuotaCoordinator
}

/** 统一读取 / 刷新托管配额（过期合并为一次网络）。 */
export async function resolveHostedQuota(options?: HostedQuotaResolveOptions): Promise<{
  data: HostedQuotaSnapshotData
  networked: boolean
  envelope: CacheEnvelope<HostedQuotaSnapshotData>
  backgroundRefreshScheduled: boolean
}> {
  const result = await getHostedQuotaCoordinator().get({
    ...(options?.force ? { force: true as const } : {}),
    ...(options?.forceReason ? { forceReason: options.forceReason } : {}),
    ...(options?.hasVisibleSubscriber !== undefined
      ? { hasVisibleSubscriber: options.hasVisibleSubscriber }
      : {})
  })
  return {
    data: result.envelope.data,
    networked: result.networked,
    envelope: result.envelope,
    backgroundRefreshScheduled: result.backgroundRefreshScheduled
  }
}

/**
 * AI 动作响应原地校准配额信封。
 * - 字段齐全 → 写信封并刷新 fetchedAt
 * - 字段不全 → 保留旧快照；旧信封新鲜时零网络；仅过 freshTtl 且同 epoch 时非 force 后台刷新
 * - epoch 不匹配 → 丢弃，不污染新账号
 */
export async function applyHostedQuotaActionBackfill(
  body: unknown,
  epochAtStart: number = getSessionEpoch()
): Promise<'applied' | 'kept_old' | 'discarded_epoch' | 'no_snapshot'> {
  if (!isSessionEpochCurrent(epochAtStart)) {
    logger.info('DataService', '动作配额回填丢弃：epoch 已变', { epochAtStart })
    return 'discarded_epoch'
  }
  const summary = extractHostedQuotaSummary(body)
  const sessionCtx = await captureAccountSessionContext()
  if (!isSessionEpochCurrent(epochAtStart)) {
    return 'discarded_epoch'
  }
  if (!summary) {
    logger.info('DataService', '动作配额回填字段不全，保留旧快照', {})
    const existing = await readLocalQuotaEnvelope()
    if (!existing) {
      return 'no_snapshot'
    }
    // 旧信封新鲜 → 零网络
    const entry = getDataResourceCatalogEntry('ai.hosted_quota')
    const scopeKey = sessionCtx.accountId ?? 'signed_out'
    const freshness = classifyCacheEnvelope(existing, {
      resourceKey: 'ai.hosted_quota',
      scopeKey,
      apiEnv: getDataServiceApiEnv(),
      ...(entry ? { schemaVersion: entry.schemaVersion } : {})
    })
    if (freshness === 'fresh') {
      return 'kept_old'
    }
    // 仅过 freshTtl 且同 epoch：非 force 后台刷新（删除无条件 force）
    if (
      (freshness === 'stale_ok' || freshness === 'expired') &&
      isSessionEpochCurrent(epochAtStart)
    ) {
      void getHostedQuotaCoordinator()
        .get({
          hasVisibleSubscriber: true
        })
        .catch(error => {
          logger.warn('DataService', '动作回填缺失后的后台刷新失败', {
            error: error instanceof Error ? error.message : String(error)
          })
        })
    }
    return 'kept_old'
  }

  try {
    await persistQuotaEnvelope(summary, sessionCtx, Date.now())
    logger.info('DataService', '动作配额回填已校准信封', {
      tier: summary.tier,
      used: summary.used,
      limit: summary.limit,
      remaining: summary.remaining
    })
    return 'applied'
  } catch (error) {
    if (error instanceof Error && error.message === 'session_generation_invalidated') {
      return 'discarded_epoch'
    }
    throw error
  }
}

/** 测试用。 */
export function resetHostedQuotaCoordinatorForTests(): void {
  hostedQuotaCoordinator?.resetInflightForTests()
  hostedQuotaCoordinator = null
}
