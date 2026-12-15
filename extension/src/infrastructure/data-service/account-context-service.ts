/**
 * account.context 服务：协调核 + 信封落盘 + 旧快照兼容迁移。
 * 三条读路径（AUTH / SUBSCRIPTION / PREFERRED_NAME）共用，过期刷新合并为一次请求。
 */

import {
  AccountContextDataSchema,
  PreferredNameSnapshotSchema,
  type AccountContextData,
  type AccountContextSubscription,
  type PreferredNameSnapshot
} from '@/core/data-service/account-context'
import { makeCacheEnvelope, type CacheEnvelope } from '@/core/data-service/cache-envelope'
import type { ForceFreshReason } from '@/core/data-service/force-fresh-reason'
import { isSessionEpochCurrent } from '@/core/identity/session-epoch'
import {
  createFreeSubscriptionSnapshot,
  SUBSCRIPTION_SNAPSHOT_STORAGE_KEY,
  SubscriptionSnapshotSchema,
  type SubscriptionSnapshot
} from '@/core/identity/subscription-snapshot'
import { normalizePreferredName } from '@/core/identity/preferred-name'
import {
  captureAccountSessionContext,
  shouldDiscardStaleEpochWrite,
  shouldDiscardStaleSessionWrite
} from '@/infrastructure/auth/session-epoch-guard'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import {
  getDeviceSession,
  setDeviceSession
} from '@/infrastructure/identity/device-session-service'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import {
  AccountContextHttpError,
  fetchAccountContext
} from '@/infrastructure/data-service/account-context-api-client'
import { getDataServiceApiEnv } from '@/infrastructure/data-service/api-env'
import {
  clearAllAccountDataEnvelopes,
  readCacheEnvelope,
  writeCacheEnvelope
} from '@/infrastructure/data-service/cache-envelope-storage'
import { ResourceCoordinator } from '@/infrastructure/data-service/resource-coordinator'
import {
  readChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'
import { logger } from '@/infrastructure/logging/logger'

const MAX_GET_RETRIES = 2
const RETRY_BASE_MS = 200

export type AccountContextResolveOptions = {
  force?: boolean
  forceReason?: ForceFreshReason
  /** 与订阅读 reconcile 对齐；仅 force/显式时有意义 */
  reconcile?: boolean
  hasVisibleSubscriber?: boolean
}

let legacyMigrationDone = false

async function resolveScopeKey(): Promise<string> {
  const binding = await getAccountBinding()
  return binding?.accountId ?? 'signed_out'
}

/**
 * 一次性：旧订阅快照 / device_session.preferredName → 新信封。
 * 失败按 cache miss；不得丢登录态。
 */
export async function migrateLegacyAccountSnapshotsOnce(): Promise<void> {
  if (legacyMigrationDone) {
    return
  }
  legacyMigrationDone = true
  try {
    const apiEnv = getDataServiceApiEnv()
    const scopeKey = await resolveScopeKey()
    const existingContext = await readCacheEnvelope('account.context', AccountContextDataSchema)
    if (!existingContext) {
      const legacySub = await readChromeStorageLocal(
        SUBSCRIPTION_SNAPSHOT_STORAGE_KEY,
        SubscriptionSnapshotSchema
      )
      const device = await getDeviceSession()
      const preferredFromDevice = normalizePreferredName(device?.preferredName ?? '')
      if (legacySub || preferredFromDevice || device) {
        const fetchedAtMs = legacySub ? Date.parse(legacySub.fetchedAt) : Date.now()
        const safeFetchedAt = Number.isFinite(fetchedAtMs) ? fetchedAtMs : Date.now()
        const data: AccountContextData = {
          identity: {
            valid: Boolean(device),
            ...(device?.userId ? { userId: device.userId } : {})
          },
          subscription: legacySub
            ? {
                isPro: legacySub.isPro,
                tier: legacySub.tier,
                status: legacySub.status,
                currentPeriodEnd: legacySub.currentPeriodEnd,
                cancelAtPeriodEnd: legacySub.cancelAtPeriodEnd,
                planId: legacySub.planId ?? null
              }
            : null,
          subscriptionError: legacySub ? null : 'legacy_missing',
          preferredName: device ? preferredFromDevice : null,
          preferredNameError: device ? null : 'legacy_missing'
        }
        await writeCacheEnvelope(
          makeCacheEnvelope({
            resourceKey: 'account.context',
            scopeKey,
            apiEnv,
            fetchedAtMs: safeFetchedAt,
            data
          })
        )
        if (legacySub && data.subscription) {
          await writeCacheEnvelope(
            makeCacheEnvelope({
              resourceKey: 'account.subscription',
              scopeKey,
              apiEnv,
              fetchedAtMs: safeFetchedAt,
              data: data.subscription
            })
          )
        }
        if (device) {
          await writeCacheEnvelope(
            makeCacheEnvelope({
              resourceKey: 'account.preferred_name',
              scopeKey,
              apiEnv,
              fetchedAtMs: safeFetchedAt,
              data: { preferredName: preferredFromDevice } satisfies PreferredNameSnapshot
            })
          )
        }
      }
    }

    // preferredName 拆出 device_session：有独立信封后剥离会话字段
    const device = await getDeviceSession()
    if (device && Object.prototype.hasOwnProperty.call(device, 'preferredName')) {
      const preferredEnvelope = await readCacheEnvelope(
        'account.preferred_name',
        PreferredNameSnapshotSchema
      )
      if (!preferredEnvelope) {
        const name = normalizePreferredName(device.preferredName ?? '')
        await writeCacheEnvelope(
          makeCacheEnvelope({
            resourceKey: 'account.preferred_name',
            scopeKey,
            apiEnv,
            fetchedAtMs: Date.now(),
            data: { preferredName: name }
          })
        )
      }
      const { preferredName: _ignored, ...rest } = device
      await setDeviceSession(rest)
    }
  } catch (error) {
    logger.warn('DataService', '旧快照迁移失败（按 cache miss，保留登录态）', {
      error: error instanceof Error ? error.message : String(error)
    })
  }
}

/** 测试复位迁移哨兵。 */
export function resetLegacyAccountSnapshotMigrationForTests(): void {
  legacyMigrationDone = false
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, ms)
  })
}

function isRetryableFetchError(error: unknown): boolean {
  if (error instanceof AccountContextHttpError) {
    return error.status >= 500
  }
  if (error instanceof FetchFailureError) {
    const msg = error.message
    return (
      msg.includes('network') ||
      msg.includes('timeout') ||
      msg.includes('Failed to fetch') ||
      /http_5\d\d/.test(msg)
    )
  }
  return false
}

function isDeterministicClientError(error: unknown): boolean {
  if (error instanceof AccountContextHttpError) {
    return error.status >= 400 && error.status < 500 && error.status !== 401
  }
  return false
}

async function fetchWithRetry(
  accessToken: string,
  reconcile: boolean,
  epochAtStart: number
): Promise<AccountContextData> {
  let attempt = 0
  for (;;) {
    if (!isSessionEpochCurrent(epochAtStart)) {
      throw new Error('session_generation_invalidated')
    }
    try {
      return await fetchAccountContext(accessToken, { reconcile })
    } catch (error) {
      if (error instanceof AccountContextHttpError && error.status === 401) {
        throw error
      }
      if (isDeterministicClientError(error)) {
        throw error
      }
      if (!isRetryableFetchError(error) || attempt >= MAX_GET_RETRIES) {
        throw error
      }
      attempt += 1
      await sleep(RETRY_BASE_MS * attempt)
    }
  }
}

function subscriptionToSnapshot(
  sub: AccountContextSubscription,
  fetchedAtIso: string
): SubscriptionSnapshot {
  return {
    isPro: sub.isPro,
    tier: sub.tier,
    status: sub.status,
    currentPeriodEnd: sub.currentPeriodEnd,
    cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
    fetchedAt: fetchedAtIso,
    planId: sub.planId ?? null
  }
}

async function persistContextEnvelopes(
  data: AccountContextData,
  sessionCtx: Awaited<ReturnType<typeof captureAccountSessionContext>>,
  previous: AccountContextData | null
): Promise<CacheEnvelope<AccountContextData>> {
  // 字段级部分失败：保留本地已确认字段
  const merged: AccountContextData = {
    identity: data.identity,
    subscription: data.subscription !== null ? data.subscription : (previous?.subscription ?? null),
    subscriptionError: data.subscriptionError,
    preferredName:
      data.preferredName !== null ? data.preferredName : (previous?.preferredName ?? null),
    preferredNameError: data.preferredNameError
  }

  if (await shouldDiscardStaleSessionWrite('account_context_envelope', sessionCtx)) {
    throw new Error('session_generation_invalidated')
  }

  const scopeKey = sessionCtx.accountId ?? 'signed_out'
  const apiEnv = getDataServiceApiEnv()
  const fetchedAtMs = Date.now()
  const envelope = makeCacheEnvelope({
    resourceKey: 'account.context',
    scopeKey,
    apiEnv,
    fetchedAtMs,
    data: merged
  })
  await writeCacheEnvelope(envelope)

  if (merged.subscription) {
    const snap = subscriptionToSnapshot(merged.subscription, new Date(fetchedAtMs).toISOString())
    await writeCacheEnvelope(
      makeCacheEnvelope({
        resourceKey: 'account.subscription',
        scopeKey,
        apiEnv,
        fetchedAtMs,
        data: merged.subscription
      })
    )
    if (
      !(await shouldDiscardStaleSessionWrite('account_context_subscription_compat', sessionCtx))
    ) {
      // 直写兼容键，避免与 subscription-service 循环依赖
      await writeChromeStorageLocal(SUBSCRIPTION_SNAPSHOT_STORAGE_KEY, snap)
      const { enforceSyncRequiresPro } =
        await import('@/infrastructure/identity/subscription-service')
      await enforceSyncRequiresPro()
    }
  }

  if (merged.preferredName !== null) {
    await writeCacheEnvelope(
      makeCacheEnvelope({
        resourceKey: 'account.preferred_name',
        scopeKey,
        apiEnv,
        fetchedAtMs,
        data: { preferredName: normalizePreferredName(merged.preferredName) }
      })
    )
  }

  if (await shouldDiscardStaleSessionWrite('account_context_post_write', sessionCtx)) {
    throw new Error('session_generation_invalidated')
  }
  return envelope
}

async function readLocalContextEnvelope(): Promise<CacheEnvelope<AccountContextData> | null> {
  await migrateLegacyAccountSnapshotsOnce()
  return readCacheEnvelope('account.context', AccountContextDataSchema)
}

async function fetchAndPersist(input: {
  force: boolean
  forceReason: ForceFreshReason | null
  params: { reconcile?: boolean }
  epochAtStart: number
}): Promise<CacheEnvelope<AccountContextData>> {
  const sessionCtx = await captureAccountSessionContext()
  if (!isSessionEpochCurrent(input.epochAtStart)) {
    throw new Error('session_generation_invalidated')
  }

  const accessToken = await getWorkerApiAccessToken()
  const binding = await getAccountBinding()
  const previous = (await readLocalContextEnvelope())?.data ?? null

  if (!binding || !accessToken) {
    const free = createFreeSubscriptionSnapshot()
    const signedOut: AccountContextData = {
      identity: { valid: false },
      subscription: {
        isPro: false,
        tier: 'free',
        status: 'inactive',
        currentPeriodEnd: null,
        cancelAtPeriodEnd: false,
        planId: null
      },
      subscriptionError: null,
      preferredName: '',
      preferredNameError: null
    }
    if (await shouldDiscardStaleSessionWrite('account_context_signed_out', sessionCtx)) {
      throw new Error('session_generation_invalidated')
    }
    await writeChromeStorageLocal(SUBSCRIPTION_SNAPSHOT_STORAGE_KEY, free)
    return persistContextEnvelopes(signedOut, sessionCtx, previous)
  }

  const reconcile = input.params.reconcile === true
  try {
    const remote = await fetchWithRetry(accessToken, reconcile, input.epochAtStart)
    if (!remote.identity.valid) {
      // Worker 不应在 200 里回 invalid；防御
      throw new AccountContextHttpError(401, 'identity_invalid')
    }
    return await persistContextEnvelopes(remote, sessionCtx, previous)
  } catch (error) {
    if (error instanceof AccountContextHttpError && error.status === 401) {
      throw error
    }
    if (error instanceof AccountContextHttpError && error.status === 403) {
      // 403：只校准权益，不踢登录——保留身份与称呼，订阅置未知
      logger.warn('DataService', '403 权益校准：保留登录与称呼，订阅字段未知', {
        code: error.code
      })
      if (previous) {
        const calibrated: AccountContextData = {
          ...previous,
          subscription: null,
          subscriptionError: error.code
        }
        return persistContextEnvelopes(calibrated, sessionCtx, previous)
      }
    }
    // 网络不确定：不清登录；有本地则返回本地
    if (shouldDiscardStaleEpochWrite('account_context_error', input.epochAtStart)) {
      throw new Error('session_generation_invalidated')
    }
    const existing = await readLocalContextEnvelope()
    if (existing) {
      logger.warn('DataService', '拉取失败，沿用本地信封', {
        fetchedAtMs: existing.fetchedAtMs
      })
      return existing
    }
    throw error
  }
}

/** 懒创建：避免模块加载时注册 epoch 监听，拖垮仅 mock 部分 session-epoch 的单测。 */
let accountContextCoordinator: ResourceCoordinator<AccountContextData> | null = null

function getAccountContextCoordinator(): ResourceCoordinator<AccountContextData> {
  if (!accountContextCoordinator) {
    accountContextCoordinator = new ResourceCoordinator<AccountContextData>({
      resourceKey: 'account.context',
      readLocal: readLocalContextEnvelope,
      fetchRemote: fetchAndPersist,
      scopeKeyResolver: resolveScopeKey
    })
  }
  return accountContextCoordinator
}

/** 统一读取 / 刷新账号上下文（过期合并为一次网络）。 */
export async function resolveAccountContext(options?: AccountContextResolveOptions): Promise<{
  data: AccountContextData
  networked: boolean
  envelope: CacheEnvelope<AccountContextData>
  backgroundRefreshScheduled: boolean
}> {
  const result = await getAccountContextCoordinator().get({
    ...(options?.force ? { force: true as const } : {}),
    ...(options?.forceReason ? { forceReason: options.forceReason } : {}),
    params: { reconcile: options?.reconcile === true },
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

/** 读称呼信封（兼容迁移后）。 */
export async function getPreferredNameSnapshot(): Promise<string> {
  await migrateLegacyAccountSnapshotsOnce()
  const envelope = await readCacheEnvelope('account.preferred_name', PreferredNameSnapshotSchema)
  if (envelope) {
    return normalizePreferredName(envelope.data.preferredName)
  }
  const context = await readCacheEnvelope('account.context', AccountContextDataSchema)
  if (context?.data.preferredName !== null && context?.data.preferredName !== undefined) {
    return normalizePreferredName(context.data.preferredName)
  }
  return ''
}

/** 写称呼信封（UPDATE 成功后）。 */
export async function setPreferredNameSnapshot(preferredName: string): Promise<void> {
  const sessionCtx = await captureAccountSessionContext()
  if (await shouldDiscardStaleSessionWrite('preferred_name_envelope', sessionCtx)) {
    return
  }
  const scopeKey = sessionCtx.accountId ?? 'signed_out'
  const name = normalizePreferredName(preferredName)
  const fetchedAtMs = Date.now()
  const apiEnv = getDataServiceApiEnv()
  await writeCacheEnvelope(
    makeCacheEnvelope({
      resourceKey: 'account.preferred_name',
      scopeKey,
      apiEnv,
      fetchedAtMs,
      data: { preferredName: name }
    })
  )
  const context = await readCacheEnvelope('account.context', AccountContextDataSchema)
  if (context) {
    await writeCacheEnvelope({
      ...context,
      fetchedAtMs,
      data: {
        ...context.data,
        preferredName: name,
        preferredNameError: null
      }
    })
  }
}

/** 退登清理入口（注册表）。 */
export async function clearAccountContextCaches(): Promise<void> {
  await clearAllAccountDataEnvelopes()
}

/** 测试用。 */
export function resetAccountContextCoordinatorForTests(): void {
  accountContextCoordinator?.resetInflightForTests()
  accountContextCoordinator = null
  resetLegacyAccountSnapshotMigrationForTests()
}
