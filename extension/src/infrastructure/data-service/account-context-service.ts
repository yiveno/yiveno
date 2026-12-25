/**
 * account.context 服务：协调核 + 信封落盘 + 旧快照兼容迁移。
 * 三条读路径（AUTH / SUBSCRIPTION / PREFERRED_NAME）共用，过期刷新合并为一次请求。
 */

import { z } from 'zod'

import {
  AccountContextDataSchema,
  AccountContextSubscriptionSchema,
  PreferredNameSnapshotSchema,
  type AccountContextData,
  type AccountContextSubscription,
  type PreferredNameSnapshot
} from '@/core/data-service/account-context'
import {
  classifyCacheEnvelope,
  makeCacheEnvelope,
  type CacheEnvelope
} from '@/core/data-service/cache-envelope'
import type { ForceFreshReason } from '@/core/data-service/force-fresh-reason'
import { getDataResourceCatalogEntry } from '@/core/data-service/resource-catalog'
import { getSessionEpoch, isSessionEpochCurrent } from '@/core/identity/session-epoch'
import {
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
import { requestDeviceInvalidRemap } from '@/infrastructure/auth/device-invalid-remap-port'
import { markAuthValidatedNow } from '@/infrastructure/auth/auth-validation-timestamp'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import {
  getDeviceSession,
  setDeviceSession
} from '@/infrastructure/identity/device-session-service'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import {
  enforceSyncRequiresPro,
  notifySubscriptionChanged
} from '@/infrastructure/identity/subscription-service'
import {
  AccountContextHttpError,
  fetchAccountContext
} from '@/infrastructure/data-service/account-context-api-client'
import { getDataServiceApiEnv } from '@/infrastructure/data-service/api-env'
import {
  clearAllAccountDataEnvelopes,
  clearCacheEnvelope,
  readMatchingLocalEnvelope,
  writeCacheEnvelope
} from '@/infrastructure/data-service/cache-envelope-storage'
import { ResourceCoordinator } from '@/infrastructure/data-service/resource-coordinator'
import {
  readChromeStorageLocal,
  removeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'
import {
  readChromeStorageSession,
  removeChromeStorageSession,
  writeChromeStorageSession
} from '@/infrastructure/storage/chrome-storage-session'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'
import { logger } from '@/infrastructure/logging/logger'
import { STORAGE_KEYS } from '@yiveno/types'

const MAX_GET_RETRIES = 2
const RETRY_BASE_MS = 200

/** session 级退避：连续 500 / 断网不每次重试三连 */
export const ACCOUNT_CONTEXT_BACKOFF_STORAGE_KEY = STORAGE_KEYS.ACCOUNT_CONTEXT_BACKOFF
const CONTEXT_BACKOFF_BASE_MS = 30_000
const CONTEXT_BACKOFF_CAP_MS = 300_000

const AccountContextBackoffSchema = z.object({
  consecutiveFailures: z.number().int().positive(),
  nextRetryAtMs: z.number(),
  reason: z.string()
})

export type AccountContextResolveOptions = {
  force?: boolean
  forceReason?: ForceFreshReason
  /** 与订阅读 reconcile 对齐；仅 force/显式时有意义 */
  reconcile?: boolean
  hasVisibleSubscriber?: boolean
  /**
   * AUTH 路径：成功刷新 AUTH_LAST_VALIDATED_AT；
   * 网络不确定抛错（不清登录），不回落旧信封冒充 valid。
   */
  authRevalidate?: boolean
}

let legacyMigrationDone = false

async function resolveScopeKey(): Promise<string> {
  const binding = await getAccountBinding()
  return binding?.accountId ?? 'signed_out'
}
/** 计算 session 退避。 */
function computeContextBackoffMs(consecutiveFailures: number): number {
  const exponent = Math.max(0, consecutiveFailures - 1)
  return Math.min(CONTEXT_BACKOFF_BASE_MS * 2 ** exponent, CONTEXT_BACKOFF_CAP_MS)
}

/** 清 account.context session 退避（退登注册表）。 */
export async function clearAccountContextBackoff(): Promise<void> {
  await removeChromeStorageSession(ACCOUNT_CONTEXT_BACKOFF_STORAGE_KEY)
}
/** 读取 session 退避。 */
async function readContextBackoff(): Promise<z.infer<typeof AccountContextBackoffSchema> | null> {
  return readChromeStorageSession(ACCOUNT_CONTEXT_BACKOFF_STORAGE_KEY, AccountContextBackoffSchema)
}
/** 写入 session 退避。 */
async function writeContextBackoff(
  state: z.infer<typeof AccountContextBackoffSchema>
): Promise<void> {
  await writeChromeStorageSession(ACCOUNT_CONTEXT_BACKOFF_STORAGE_KEY, state)
}

/**
 * 一次性：旧订阅快照 / device_session.preferredName → 新信封。
 * 仅当 binding 与 device 均存在且 accountId === userId 时迁移；
 * 只迁入 account.subscription（及称呼派生键），不得合成残缺 account.context。
 */
export async function migrateLegacyAccountSnapshotsOnce(): Promise<void> {
  if (legacyMigrationDone) {
    return
  }
  legacyMigrationDone = true
  const epochAtStart = getSessionEpoch()
  try {
    if (!isSessionEpochCurrent(epochAtStart)) {
      return
    }
    const apiEnv = getDataServiceApiEnv()
    const binding = await getAccountBinding()
    const device = await getDeviceSession()
    // 单侧缺失 / 双空 / 账号不一致 → 整段跳过，不写入当前 scope
    if (!binding || !device) {
      return
    }
    if (binding.accountId !== device.userId) {
      logger.warn('DataService', '旧快照迁移跳过：binding 与 device 账号不一致', {
        bindingAccountId: binding.accountId,
        deviceUserId: device.userId
      })
      return
    }
    if (!isSessionEpochCurrent(epochAtStart)) {
      return
    }
    const scopeKey = binding.accountId
    const existingSub = await readMatchingLocalEnvelope({
      resourceKey: 'account.subscription',
      dataSchema: AccountContextSubscriptionSchema,
      scopeKey,
      apiEnv
    })

    if (!existingSub) {
      const legacySub = await readChromeStorageLocal(
        SUBSCRIPTION_SNAPSHOT_STORAGE_KEY,
        SubscriptionSnapshotSchema
      )
      if (legacySub) {
        const parsedFetched = Date.parse(legacySub.fetchedAt)
        const safeFetchedAt = Number.isFinite(parsedFetched) ? parsedFetched : 0
        const subscription = {
          isPro: legacySub.isPro,
          tier: legacySub.tier,
          status: legacySub.status,
          currentPeriodEnd: legacySub.currentPeriodEnd,
          cancelAtPeriodEnd: legacySub.cancelAtPeriodEnd,
          planId: legacySub.planId ?? null
        }
        if (!isSessionEpochCurrent(epochAtStart)) {
          return
        }
        // 只迁订阅派生键；禁止合成 preferredNameError=legacy_missing 的残缺 context
        await writeCacheEnvelope(
          makeCacheEnvelope({
            resourceKey: 'account.subscription',
            scopeKey,
            apiEnv,
            fetchedAtMs: safeFetchedAt,
            data: subscription
          })
        )
      }
    }

    // 称呼：仅在 device 确含 preferredName 属性时迁移，禁止假空串占位
    if (Object.prototype.hasOwnProperty.call(device, 'preferredName')) {
      if (!isSessionEpochCurrent(epochAtStart)) {
        return
      }
      const preferredEnvelope = await readMatchingLocalEnvelope({
        resourceKey: 'account.preferred_name',
        dataSchema: PreferredNameSnapshotSchema,
        scopeKey,
        apiEnv
      })
      if (!preferredEnvelope) {
        const name = normalizePreferredName(
          typeof device.preferredName === 'string' ? device.preferredName : ''
        )
        await writeCacheEnvelope(
          makeCacheEnvelope({
            resourceKey: 'account.preferred_name',
            scopeKey,
            apiEnv,
            fetchedAtMs: 0,
            data: { preferredName: name } satisfies PreferredNameSnapshot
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
/** 确定性客户端错误。 */
function isDeterministicClientError(error: unknown): boolean {
  if (error instanceof AccountContextHttpError) {
    return error.status >= 400 && error.status < 500 && error.status !== 401
  }
  return false
}

/** 带重试的 fetch。 */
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
      if (error instanceof AccountContextHttpError && error.status === 403) {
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

/**
 * 落盘上下文信封。
 * 仅当 data.subscription 非空时更新订阅信封与兼容键及 fetchedAt；
 * 字段失败保留旧订阅时不得刷新订阅 fetchedAt。
 */
async function persistContextEnvelopes(
  data: AccountContextData,
  sessionCtx: Awaited<ReturnType<typeof captureAccountSessionContext>>,
  previous: AccountContextData | null,
  options?: {
    /** 403 真校准：禁止 previous 回填订阅 */
    disallowPreviousSubscription?: boolean
  }
): Promise<CacheEnvelope<AccountContextData>> {
  const remoteSubscriptionProvided = data.subscription !== null
  const merged: AccountContextData = {
    identity: data.identity,
    subscription: remoteSubscriptionProvided
      ? data.subscription
      : options?.disallowPreviousSubscription
        ? null
        : (previous?.subscription ?? null),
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

  // 仅远端真给了订阅才刷新订阅信封 / 兼容键 / fetchedAt（7 天门禁不被字段失败绕过）
  if (remoteSubscriptionProvided && merged.subscription) {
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
      // 裸 key 已废弃直读；订阅以 account.subscription 信封为准（上方已写）
      await removeChromeStorageLocal(SUBSCRIPTION_SNAPSHOT_STORAGE_KEY)
      // 静态 import subscription-service（与 isProActiveFromSnapshot→resolve 反向依赖成环但仅函数体互调；禁动态 import / preload-helper）
      await enforceSyncRequiresPro()
      // 恢复 Pro/Free 切换后 completer 重挂
      notifySubscriptionChanged({
        snapshot: snap,
        reason: 'refreshed'
      })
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

/** 403：显式清空订阅与兼容键，不经 previous 回填。 */
async function persistAfterEntitlementDenied(
  previous: AccountContextData,
  sessionCtx: Awaited<ReturnType<typeof captureAccountSessionContext>>,
  errorCode: string
): Promise<CacheEnvelope<AccountContextData>> {
  const calibrated: AccountContextData = {
    ...previous,
    subscription: null,
    subscriptionError: errorCode
  }
  if (await shouldDiscardStaleSessionWrite('account_context_403', sessionCtx)) {
    throw new Error('session_generation_invalidated')
  }
  await clearCacheEnvelope('account.subscription')
  await removeChromeStorageLocal(SUBSCRIPTION_SNAPSHOT_STORAGE_KEY)
  return persistContextEnvelopes(calibrated, sessionCtx, previous, {
    disallowPreviousSubscription: true
  })
}

/** 读取本地上下文信封。 */
async function readLocalContextEnvelope(): Promise<CacheEnvelope<AccountContextData> | null> {
  await migrateLegacyAccountSnapshotsOnce()
  const scopeKey = await resolveScopeKey()
  return readMatchingLocalEnvelope({
    resourceKey: 'account.context',
    dataSchema: AccountContextDataSchema,
    scopeKey
  })
}

/** 处理 401 错误：信封清理延后到 remap 队列复核仍是失效旧号之后。 */
async function handleContext401(
  error: AccountContextHttpError,
  epochAtStart: number
): Promise<never> {
  const device = await getDeviceSession()
  const binding = await getAccountBinding()
  if (device && binding && isSessionEpochCurrent(epochAtStart)) {
    try {
      // 串行队列内复核 token/binding；确认仍是旧号后才清信封（含兼容键）
      await requestDeviceInvalidRemap({
        deviceSession: device,
        accountId: binding.accountId,
        reason: error.code
      })
    } catch (remapError) {
      logger.warn('DataService', 'context 401 触发 device_invalid 回迁失败', {
        error: remapError instanceof Error ? remapError.message : String(remapError)
      })
    }
  } else {
    // 无会话可复核：直接清残信封，避免脏缓存
    await clearAllAccountDataEnvelopes()
    await removeChromeStorageLocal(SUBSCRIPTION_SNAPSHOT_STORAGE_KEY)
  }
  throw error
}

/**
 * 拉取并持久化上下文信封（共享底层；不按 authRevalidate 分支）。
 * 软失败一律抛错，由 resolveAccountContext 外层按调用方决定回落或再抛。
 */
async function fetchAndPersist(input: {
  force: boolean
  forceReason: ForceFreshReason | null
  params: { reconcile?: boolean }
  epochAtStart: number
}): Promise<CacheEnvelope<AccountContextData>> {
  void input.force
  void input.forceReason
  const sessionCtx = await captureAccountSessionContext()
  if (!isSessionEpochCurrent(input.epochAtStart)) {
    throw new Error('session_generation_invalidated')
  }

  // session 退避：连续 500/断网不每次三连；抛给外层按调用方回落或再抛
  if (!input.force) {
    const backoff = await readContextBackoff()
    if (backoff && Date.now() < backoff.nextRetryAtMs) {
      throw new AccountContextHttpError(503, 'account_context_backoff')
    }
  }

  const accessToken = await getWorkerApiAccessToken()
  const binding = await getAccountBinding()
  const previousEnvelope = await readLocalContextEnvelope()
  const previous = previousEnvelope?.data ?? null

  if (!binding || !accessToken) {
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
    return persistContextEnvelopes(signedOut, sessionCtx, previous)
  }

  const reconcile = input.params.reconcile === true
  try {
    const remote = await fetchWithRetry(accessToken, reconcile, input.epochAtStart)
    if (!remote.identity.valid) {
      throw new AccountContextHttpError(401, 'identity_invalid')
    }
    await clearAccountContextBackoff()
    return persistContextEnvelopes(remote, sessionCtx, previous)
  } catch (error) {
    if (error instanceof AccountContextHttpError && error.status === 401) {
      await handleContext401(error, input.epochAtStart)
    }
    if (error instanceof AccountContextHttpError && error.status === 403) {
      // anonymous_not_allowed → invalid 路径（整包回迁）
      if (error.code === 'anonymous_not_allowed') {
        await handleContext401(error, input.epochAtStart)
      }
      // 403 真校准：清空订阅，不经 previous 回填
      logger.warn('DataService', '403 权益校准：保留登录与称呼，订阅字段未知', {
        code: error.code
      })
      if (previous) {
        return persistAfterEntitlementDenied(previous, sessionCtx, error.code)
      }
      // 无 previous：落空订阅信封
      const empty: AccountContextData = {
        identity: { valid: true, userId: binding.accountId },
        subscription: null,
        subscriptionError: error.code,
        preferredName: null,
        preferredNameError: null
      }
      await clearCacheEnvelope('account.subscription')
      await removeChromeStorageLocal(SUBSCRIPTION_SNAPSHOT_STORAGE_KEY)
      return persistContextEnvelopes(empty, sessionCtx, null, {
        disallowPreviousSubscription: true
      })
    }
    if (shouldDiscardStaleEpochWrite('account_context_error', input.epochAtStart)) {
      throw new Error('session_generation_invalidated')
    }

    // 记录退避（500 / 断网）
    if (isRetryableFetchError(error)) {
      const previousBackoff = await readContextBackoff()
      const consecutiveFailures = previousBackoff ? previousBackoff.consecutiveFailures + 1 : 1
      await writeContextBackoff({
        consecutiveFailures,
        nextRetryAtMs: Date.now() + computeContextBackoffMs(consecutiveFailures),
        reason: error instanceof Error ? error.message : String(error)
      })
    }

    // 软失败抛给外层：authRevalidate 再抛；普通路径回落本地
    throw error
  }
}

/** 懒创建：避免模块加载时注册 epoch 监听，拖垮仅 mock 部分 session-epoch 的单测。 */
let accountContextCoordinator: ResourceCoordinator<AccountContextData> | null = null

/** 获取账号上下文协调器。 */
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

/**
 * 尝试回落匹配的本地信封（普通路径软失败用；authRevalidate 不得走此分支）。
 */
async function tryFallbackLocalContextEnvelope(
  accountId: string | null
): Promise<CacheEnvelope<AccountContextData> | null> {
  const existing = await readLocalContextEnvelope()
  if (!existing) {
    return null
  }
  const entry = getDataResourceCatalogEntry('account.context')
  const freshness = classifyCacheEnvelope(existing, {
    resourceKey: 'account.context',
    scopeKey: accountId ?? 'signed_out',
    apiEnv: getDataServiceApiEnv(),
    ...(entry ? { schemaVersion: entry.schemaVersion } : {})
  })
  if (freshness === 'miss' || freshness === 'expired') {
    return null
  }
  logger.warn('DataService', '拉取失败，沿用本地信封', {
    fetchedAtMs: existing.fetchedAtMs
  })
  return existing
}

/** 统一读取 / 刷新账号上下文（过期合并为一次网络）。 */
export async function resolveAccountContext(options?: AccountContextResolveOptions): Promise<{
  data: AccountContextData
  networked: boolean
  envelope: CacheEnvelope<AccountContextData>
  backgroundRefreshScheduled: boolean
}> {
  const authRevalidate = options?.authRevalidate === true
  // 入口代际：catch 回落前须判失效，禁止把 B 的信封交给 A 的旧调用方
  const epochAtStart = getSessionEpoch()
  try {
    // authRevalidate 不进 paramKey：与订阅读共享 single-flight
    const result = await getAccountContextCoordinator().get({
      ...(options?.force ? { force: true as const } : {}),
      ...(options?.forceReason ? { forceReason: options.forceReason } : {}),
      params: {
        reconcile: options?.reconcile === true
      },
      ...(options?.hasVisibleSubscriber !== undefined
        ? { hasVisibleSubscriber: options.hasVisibleSubscriber }
        : {})
    })
    // AUTH 路径：成功联网刷新后打校验时间戳（共享 fetch 不负责此语义）
    if (authRevalidate && result.networked) {
      await markAuthValidatedNow()
    }
    return {
      data: result.envelope.data,
      networked: result.networked,
      envelope: result.envelope,
      backgroundRefreshScheduled: result.backgroundRefreshScheduled
    }
  } catch (error) {
    // 非软失败：回落之前显式重抛（换号 / force 契约 / 401 / 403 anonymous）
    if (!isSessionEpochCurrent(epochAtStart)) {
      throw error
    }
    const message = error instanceof Error ? error.message : String(error)
    if (
      message === 'session_generation_invalidated' ||
      message === 'invalid_force_fresh_reason' ||
      message === 'force_reason_not_allowed' ||
      message.startsWith('unregistered_data_resource:')
    ) {
      throw error
    }
    if (
      error instanceof AccountContextHttpError &&
      (error.status === 401 || (error.status === 403 && error.code === 'anonymous_not_allowed'))
    ) {
      throw error
    }

    // AUTH 路径：网络不确定抛错，不清登录、不回落旧信封冒充 valid
    if (authRevalidate) {
      throw error
    }
    // 退避窗：仅 fresh / stale_ok 可沿用；expired 不放行（P1-08）
    if (
      error instanceof AccountContextHttpError &&
      error.status === 503 &&
      error.code === 'account_context_backoff'
    ) {
      const binding = await getAccountBinding()
      const existing = await readLocalContextEnvelope()
      if (existing) {
        const entry = getDataResourceCatalogEntry('account.context')
        const freshness = classifyCacheEnvelope(existing, {
          resourceKey: 'account.context',
          scopeKey: binding?.accountId ?? 'signed_out',
          apiEnv: getDataServiceApiEnv(),
          ...(entry ? { schemaVersion: entry.schemaVersion } : {})
        })
        if (freshness === 'fresh' || freshness === 'stale_ok') {
          // await 后再查代际：换号期间不得把旧信封回落给失效调用方
          if (!isSessionEpochCurrent(epochAtStart)) {
            throw error
          }
          logger.info('DataService', 'account.context 退避窗内沿用未过期本地信封', {
            freshness,
            nextRetryAtMs: Date.now()
          })
          return {
            data: existing.data,
            networked: false,
            envelope: existing,
            backgroundRefreshScheduled: false
          }
        }
      }
    }
    // 普通软失败：匹配才回落（401 已在上方重抛）
    const binding = await getAccountBinding()
    const existing = await tryFallbackLocalContextEnvelope(binding?.accountId ?? null)
    if (existing) {
      // await 后再查代际：换号期间不得把旧信封回落给失效调用方
      if (!isSessionEpochCurrent(epochAtStart)) {
        throw error
      }
      return {
        data: existing.data,
        networked: false,
        envelope: existing,
        backgroundRefreshScheduled: false
      }
    }
    throw error
  }
}

/** 读称呼信封（兼容迁移后）。 */
export async function getPreferredNameSnapshot(): Promise<string> {
  await migrateLegacyAccountSnapshotsOnce()
  const scopeKey = await resolveScopeKey()
  const envelope = await readMatchingLocalEnvelope({
    resourceKey: 'account.preferred_name',
    dataSchema: PreferredNameSnapshotSchema,
    scopeKey
  })
  if (envelope) {
    return normalizePreferredName(envelope.data.preferredName)
  }
  const context = await readMatchingLocalEnvelope({
    resourceKey: 'account.context',
    dataSchema: AccountContextDataSchema,
    scopeKey
  })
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
  const context = await readMatchingLocalEnvelope({
    resourceKey: 'account.context',
    dataSchema: AccountContextDataSchema,
    scopeKey,
    apiEnv
  })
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
  await clearAccountContextBackoff()
}

/** 测试用。 */
export function resetAccountContextCoordinatorForTests(): void {
  accountContextCoordinator?.resetInflightForTests()
  accountContextCoordinator = null
  resetLegacyAccountSnapshotMigrationForTests()
}
