/**
 * account.context 服务：协调核 + 信封落盘 + 旧快照兼容迁移。
 * 三条读路径（AUTH / SUBSCRIPTION / PREFERRED_NAME）共用，过期刷新合并为一次请求。
 */

import { z } from 'zod'

import {
  AccountContextDataSchema,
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
import { enqueueDeviceInvalidRemap } from '@/infrastructure/auth/device-invalid-remap'
import { markAuthValidatedNow } from '@/infrastructure/auth/auth-validation-timestamp'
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
  clearCacheEnvelope,
  readMatchingLocalEnvelope,
  writeCacheEnvelope
} from '@/infrastructure/data-service/cache-envelope-storage'
import { ResourceCoordinator } from '@/infrastructure/data-service/resource-coordinator'
import {
  readChromeStorageLocal,
  removeChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'
import {
  readChromeStorageSession,
  removeChromeStorageSession,
  writeChromeStorageSession
} from '@/infrastructure/storage/chrome-storage-session'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'
import { logger } from '@/infrastructure/logging/logger'

const MAX_GET_RETRIES = 2
const RETRY_BASE_MS = 200

/** session 级退避：连续 500 / 断网不每次重试三连 */
export const ACCOUNT_CONTEXT_BACKOFF_STORAGE_KEY = 'yiveno:account_context_backoff' as const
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
 * 仅在存在真实旧数据时迁入对应派生键；无 legacySub 时不得合成 account.context。
 * 残缺迁移信封 fetchedAtMs 置 0 永不命中 fresh。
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
    // binding.accountId 与 device.userId 必须一致，否则跳过迁移
    if (binding && device && binding.accountId !== device.userId) {
      logger.warn('DataService', '旧快照迁移跳过：binding 与 device 账号不一致', {
        bindingAccountId: binding.accountId,
        deviceUserId: device.userId
      })
      return
    }
    if (!isSessionEpochCurrent(epochAtStart)) {
      return
    }
    const scopeKey = binding?.accountId ?? 'signed_out'
    const existingContext = await readMatchingLocalEnvelope({
      resourceKey: 'account.context',
      dataSchema: AccountContextDataSchema,
      scopeKey,
      apiEnv
    })

    if (!existingContext) {
      const legacySub = await readChromeStorageLocal(
        SUBSCRIPTION_SNAPSHOT_STORAGE_KEY,
        SubscriptionSnapshotSchema
      )
      // 无 legacySub → 不得合成 account.context 信封
      if (legacySub) {
        const parsedFetched = Date.parse(legacySub.fetchedAt)
        // 残缺 / 非法 fetchedAt → 0，永不命中 fresh
        const safeFetchedAt = Number.isFinite(parsedFetched) ? parsedFetched : 0
        const data: AccountContextData = {
          identity: {
            valid: Boolean(device),
            ...(device?.userId ? { userId: device.userId } : {})
          },
          subscription: {
            isPro: legacySub.isPro,
            tier: legacySub.tier,
            status: legacySub.status,
            currentPeriodEnd: legacySub.currentPeriodEnd,
            cancelAtPeriodEnd: legacySub.cancelAtPeriodEnd,
            planId: legacySub.planId ?? null
          },
          subscriptionError: null,
          preferredName: null,
          preferredNameError: 'legacy_missing'
        }
        if (!isSessionEpochCurrent(epochAtStart)) {
          return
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
        await writeCacheEnvelope(
          makeCacheEnvelope({
            resourceKey: 'account.subscription',
            scopeKey,
            apiEnv,
            fetchedAtMs: safeFetchedAt,
            data: data.subscription!
          })
        )
      }
    }

    // 称呼：仅在 device 确含 preferredName 属性时迁移，禁止假空串占位
    if (device && Object.prototype.hasOwnProperty.call(device, 'preferredName')) {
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
      await writeChromeStorageLocal(SUBSCRIPTION_SNAPSHOT_STORAGE_KEY, snap)
      const { enforceSyncRequiresPro, notifySubscriptionChanged } =
        await import('@/infrastructure/identity/subscription-service')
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

/** 处理 401 错误。 */
async function handleContext401(
  error: AccountContextHttpError,
  epochAtStart: number
): Promise<never> {
  // 清账号信封
  await clearAllAccountDataEnvelopes()
  await removeChromeStorageLocal(SUBSCRIPTION_SNAPSHOT_STORAGE_KEY)
  const device = await getDeviceSession()
  const binding = await getAccountBinding()
  if (device && binding && isSessionEpochCurrent(epochAtStart)) {
    try {
      // 串行队列 + token 复核；与 handoff 不交错；await 避免调用方二次入队竞态
      await enqueueDeviceInvalidRemap({
        deviceSession: device,
        accountId: binding.accountId,
        reason: error.code
      })
    } catch (remapError) {
      logger.warn('DataService', 'context 401 触发 device_invalid 回迁失败', {
        error: remapError instanceof Error ? remapError.message : String(remapError)
      })
    }
  }
  throw error
}

/** 拉取并持久化上下文信封。 */
async function fetchAndPersist(input: {
  force: boolean
  forceReason: ForceFreshReason | null
  params: { reconcile?: boolean; authRevalidate?: boolean }
  epochAtStart: number
}): Promise<CacheEnvelope<AccountContextData>> {
  void input.force
  void input.forceReason
  const authRevalidate = input.params.authRevalidate === true
  const sessionCtx = await captureAccountSessionContext()
  if (!isSessionEpochCurrent(input.epochAtStart)) {
    throw new Error('session_generation_invalidated')
  }

  // session 退避：连续 500/断网不每次三连
  if (!input.force) {
    const backoff = await readContextBackoff()
    if (backoff && Date.now() < backoff.nextRetryAtMs) {
      const existing = await readLocalContextEnvelope()
      if (existing && !authRevalidate) {
        logger.info('DataService', 'account.context 退避窗内沿用本地信封', {
          nextRetryAtMs: backoff.nextRetryAtMs
        })
        return existing
      }
      if (authRevalidate) {
        throw new AccountContextHttpError(503, 'account_context_backoff')
      }
    }
  }

  const accessToken = await getWorkerApiAccessToken()
  const binding = await getAccountBinding()
  const previousEnvelope = await readLocalContextEnvelope()
  const previous = previousEnvelope?.data ?? null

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
      throw new AccountContextHttpError(401, 'identity_invalid')
    }
    await clearAccountContextBackoff()
    const envelope = await persistContextEnvelopes(remote, sessionCtx, previous)
    if (authRevalidate) {
      await markAuthValidatedNow()
    }
    return envelope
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

    // AUTH 路径：网络不确定抛错，不清登录
    if (authRevalidate) {
      throw error
    }

    // 普通路径：异 scope/apiEnv 不得返还；匹配才回落
    const existing = await readLocalContextEnvelope()
    if (existing) {
      const entry = getDataResourceCatalogEntry('account.context')
      const freshness = classifyCacheEnvelope(existing, {
        resourceKey: 'account.context',
        scopeKey: sessionCtx.accountId ?? 'signed_out',
        apiEnv: getDataServiceApiEnv(),
        ...(entry ? { schemaVersion: entry.schemaVersion } : {})
      })
      if (freshness !== 'miss' && freshness !== 'expired') {
        logger.warn('DataService', '拉取失败，沿用本地信封', {
          fetchedAtMs: existing.fetchedAtMs
        })
        return existing
      }
    }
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
    params: {
      reconcile: options?.reconcile === true,
      ...(options?.authRevalidate ? { authRevalidate: true } : {})
    },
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
