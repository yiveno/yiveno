/**
 * 本机订阅快照读写 + 刷新（Background 唯一写入口）。
 * 订阅变更事件由 Background 层监听并处理（避免 infrastructure → application 跨层依赖）。
 */

import {
  AccountContextDataSchema,
  AccountContextSubscriptionSchema,
  type AccountContextSubscription
} from '@/core/data-service/account-context'
import { makeCacheEnvelope } from '@/core/data-service/cache-envelope'
import {
  SUBSCRIPTION_SNAPSHOT_STORAGE_KEY,
  SubscriptionRefreshError,
  SubscriptionSnapshotSchema,
  createFreeSubscriptionSnapshot,
  isSubscriptionSnapshotFresh,
  isSubscriptionSnapshotSoftFresh,
  type SubscriptionSnapshot
} from '@/core/identity/subscription-snapshot'
import {
  getSessionEpoch,
  isSessionEpochCurrent,
  onSessionEpochBump
} from '@/core/identity/session-epoch'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import { fetchRemoteSubscriptionStatus } from '@/infrastructure/identity/subscription-api-client'
import { getSyncPrefs, patchSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import { ensureMemoryCloudSyncAlarm } from '@/infrastructure/sync/memory-cloud-sync-alarm'
import {
  captureAccountSessionContext,
  shouldDiscardStaleSessionWrite
} from '@/infrastructure/auth/session-epoch-guard'
import { resolveAccountContext } from '@/infrastructure/data-service/account-context-service'
import { getDataServiceApiEnv } from '@/infrastructure/data-service/api-env'
import {
  clearCacheEnvelope,
  readMatchingLocalEnvelope,
  writeCacheEnvelope
} from '@/infrastructure/data-service/cache-envelope-storage'
import {
  readChromeStorageLocal,
  removeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

/**
 * 订阅变更事件：基础设施层发出，Background 层处理。
 * 避免 infrastructure → application 跨层依赖（Phase 1 审计 P0-1 修复）。
 */
export interface SubscriptionChangedEvent {
  /** 刷新后的快照。 */
  snapshot: SubscriptionSnapshot
  /** 触发原因。 */
  reason: 'signed_out' | 'refreshed' | 'forced'
}

/** 订阅变更事件监听器。 */
export type SubscriptionChangedListener = (event: SubscriptionChangedEvent) => void | Promise<void>

const listeners = new Set<SubscriptionChangedListener>()

/** 注册订阅变更监听器（Background 唯一合法消费者）。 */
export function onSubscriptionChanged(listener: SubscriptionChangedListener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** 触发订阅变更事件（由 subscription-service / account.context 落盘后调用）。 */
function emitSubscriptionChanged(event: SubscriptionChangedEvent): void {
  for (const listener of listeners) {
    try {
      void listener(event)
    } catch {
      // 静默，不阻塞其他监听器
    }
  }
}

/** 外部落盘新订阅快照后通知（account.context persist 用）。 */
export function notifySubscriptionChanged(event: SubscriptionChangedEvent): void {
  emitSubscriptionChanged(event)
}

function subscriptionFieldsToSnapshot(
  sub: AccountContextSubscription,
  fetchedAtMs: number
): SubscriptionSnapshot {
  return {
    isPro: sub.isPro,
    tier: sub.tier,
    status: sub.status,
    currentPeriodEnd: sub.currentPeriodEnd,
    cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
    fetchedAt: new Date(fetchedAtMs).toISOString(),
    planId: sub.planId ?? null
  }
}

function snapshotToSubscriptionFields(snapshot: SubscriptionSnapshot): AccountContextSubscription {
  return {
    isPro: snapshot.isPro,
    tier: snapshot.tier,
    status: snapshot.status,
    currentPeriodEnd: snapshot.currentPeriodEnd,
    cancelAtPeriodEnd: snapshot.cancelAtPeriodEnd,
    planId: snapshot.planId ?? null
  }
}

async function resolveSubscriptionScopeKey(): Promise<string> {
  const binding = await getAccountBinding()
  return binding?.accountId ?? 'signed_out'
}

/**
 * 读本地订阅快照：scoped 信封（account.subscription；独立 fetchedAt）。
 * 裸 key 仅一次性迁入信封后废弃直读（不留双读）。
 */
export async function getSubscriptionSnapshot(): Promise<SubscriptionSnapshot | null> {
  const scopeKey = await resolveSubscriptionScopeKey()
  const apiEnv = getDataServiceApiEnv()

  const subEnvelope = await readMatchingLocalEnvelope({
    resourceKey: 'account.subscription',
    dataSchema: AccountContextSubscriptionSchema,
    scopeKey,
    apiEnv
  })
  if (subEnvelope) {
    return subscriptionFieldsToSnapshot(subEnvelope.data, subEnvelope.fetchedAtMs)
  }

  // 对齐 getPreferredNameSnapshot：派生键 miss 时回落 account.context 字段
  const context = await readMatchingLocalEnvelope({
    resourceKey: 'account.context',
    dataSchema: AccountContextDataSchema,
    scopeKey,
    apiEnv
  })
  if (context?.data.subscription) {
    // 订阅新鲜度以独立订阅信封为准；此处仅无 context 字段补洞，fetchedAt 取 context
    return subscriptionFieldsToSnapshot(context.data.subscription, context.fetchedAtMs)
  }

  // 一次性兼容：裸 key → 写信封并删裸键（仅当前已绑定 scope）
  if (scopeKey === 'signed_out') {
    return null
  }
  const legacy = await readChromeStorageLocal(
    SUBSCRIPTION_SNAPSHOT_STORAGE_KEY,
    SubscriptionSnapshotSchema
  )
  if (!legacy) {
    return null
  }
  const parsedFetched = Date.parse(legacy.fetchedAt)
  const fetchedAtMs = Number.isFinite(parsedFetched) ? parsedFetched : 0
  const data = snapshotToSubscriptionFields(legacy)
  await writeCacheEnvelope(
    makeCacheEnvelope({
      resourceKey: 'account.subscription',
      scopeKey,
      apiEnv,
      fetchedAtMs,
      data
    })
  )
  await removeChromeStorageLocal(SUBSCRIPTION_SNAPSHOT_STORAGE_KEY)
  return legacy
}

/** 写订阅派生信封；同步补丁 account.context.subscription（若有）。不再写裸 key。 */
export async function setSubscriptionSnapshot(snapshot: SubscriptionSnapshot): Promise<void> {
  const scopeKey = await resolveSubscriptionScopeKey()
  const apiEnv = getDataServiceApiEnv()
  const parsedFetched = Date.parse(snapshot.fetchedAt)
  const fetchedAtMs = Number.isFinite(parsedFetched) ? parsedFetched : Date.now()
  const data = snapshotToSubscriptionFields(snapshot)
  await writeCacheEnvelope(
    makeCacheEnvelope({
      resourceKey: 'account.subscription',
      scopeKey,
      apiEnv,
      fetchedAtMs,
      data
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
      data: {
        ...context.data,
        subscription: data,
        subscriptionError: null
      }
    })
  }
}

/** 清订阅派生信封 + 遗留裸 key。 */
export async function clearSubscriptionSnapshot(): Promise<void> {
  await clearCacheEnvelope('account.subscription')
  await removeChromeStorageLocal(SUBSCRIPTION_SNAPSHOT_STORAGE_KEY)
}

/**
 * 是否有效 Pro（本地快照；过期按 currentPeriodEnd 再判一次）。
 * `fetchedAt` 超过 `SUBSCRIPTION_SNAPSHOT_MAX_AGE_MS`（7 天，或缺失）→ 强制刷新一次；
 * 刷新失败或仍不新鲜 → 保守 Free（不放行 Pro 门禁）。
 */
export async function isProActiveFromSnapshot(): Promise<boolean> {
  let snapshot = await getSubscriptionSnapshot()
  if (!snapshot) {
    return false
  }

  if (!isSubscriptionSnapshotFresh(snapshot)) {
    try {
      // 敏感门禁：不认 maxStale 旧值；经 account.context 强制刷新（闭集 reason）
      // 静态 import：破环靠 account-context → subscription 单向副作用；禁动态 import（SW preload-helper）
      const resolved = await resolveAccountContext({
        force: true,
        forceReason: 'sensitive_gate_check',
        hasVisibleSubscriber: false
      })
      // 订阅字段失败 → 不冒充新鲜 Pro
      if (resolved.data.subscriptionError != null) {
        return false
      }
      if (!resolved.data.subscription) {
        return false
      }
      // 只认持久化订阅快照自身的 fetchedAt，禁止用 context envelope 的 fetchedAtMs 冒充
      const persisted = await getSubscriptionSnapshot()
      if (!persisted) {
        return false
      }
      snapshot = persisted
    } catch {
      return false
    }
    // 字段失败保留旧订阅时 fetchedAt 仍旧 → 不新鲜则保守 Free
    if (!isSubscriptionSnapshotFresh(snapshot)) {
      return false
    }
  }

  if (!snapshot.isPro) {
    return false
  }
  if (snapshot.currentPeriodEnd) {
    const endMs = Date.parse(snapshot.currentPeriodEnd)
    if (!Number.isNaN(endMs) && endMs <= Date.now()) {
      return false
    }
  }
  return snapshot.status === 'active' && snapshot.tier === 'pro'
}

/**
 * Pro 失效时关闭云同步（Normative：同步 = Pro + 登录 + 开关）。
 *
 * - `serverProRequired`：Worker 已明示 403 `pro_required` → 不信 7 天本地缓存，立刻写 Free 并关同步。
 * - 默认路径：仅在已确认非 Pro 时关同步；离线 / 刷新失败不得永久关（恢复联网后重验）。
 */
export async function enforceSyncRequiresPro(options?: {
  serverProRequired?: boolean
}): Promise<void> {
  const syncPrefs = await getSyncPrefs()
  if (!syncPrefs.enabled) {
    return
  }

  if (options?.serverProRequired === true) {
    const free = createFreeSubscriptionSnapshot()
    await setSubscriptionSnapshot(free)
    logger.info('Subscription', '服务端 pro_required：关闭云同步并写 Free 快照')
    await patchSyncPrefs({ enabled: false })
    await ensureMemoryCloudSyncAlarm(false)
    emitSubscriptionChanged({ snapshot: free, reason: 'forced' })
    return
  }

  const snapshot = await getSubscriptionSnapshot()
  if (!snapshot) {
    // 无本地快照：可能尚未拉取成功，勿因 unknown 误关同步
    return
  }

  // 超 7 天：先强制刷新；失败 / 字段失败 = 未确认降级 → 不永久关
  if (!isSubscriptionSnapshotFresh(snapshot)) {
    try {
      const resolved = await resolveAccountContext({
        force: true,
        forceReason: 'sensitive_gate_check',
        hasVisibleSubscriber: false
      })
      if (resolved.data.subscriptionError != null || !resolved.data.subscription) {
        logger.info('Subscription', '订阅快照过期且刷新未确认，保持同步开（待联网重验）', {
          subscriptionError: resolved.data.subscriptionError
        })
        return
      }
      const persisted = await getSubscriptionSnapshot()
      if (!persisted || !isSubscriptionSnapshotFresh(persisted)) {
        logger.info('Subscription', '订阅快照过期刷新后仍不新鲜，保持同步开')
        return
      }
      if (await isProActiveFromSnapshot()) {
        return
      }
    } catch {
      logger.info('Subscription', '订阅快照过期且离线/刷新失败，保持同步开（待联网重验）')
      return
    }
  } else if (await isProActiveFromSnapshot()) {
    return
  }

  logger.info('Subscription', 'Pro 失效，关闭云同步')
  await patchSyncPrefs({ enabled: false })
  await ensureMemoryCloudSyncAlarm(false)
}

/**
 * 从 Worker 刷新订阅快照。
 * 未登录 → 写 Free；网络失败 → 保留旧快照（若有），否则抛错（不写 Free）。
 * 订阅变更通过事件机制通知 Background 层（避免 infrastructure → application 跨层）。
 * 软新鲜窗内非 force → 零网络；并发（含 force）合并为同一在途请求。
 * 非 force 在途时 force 加入会置 forceRequested，软窗判断后不得短路。
 * single-flight 绑定捕获 epoch：换号后不 join 旧 Promise。
 */
type SubscriptionRefreshInflight = {
  promise: Promise<SubscriptionSnapshot>
  forceRequested: boolean
  /** 启动时捕获的会话代际 */
  epoch: number
}

let refreshSubscriptionInflight: SubscriptionRefreshInflight | null = null

// 代际递增时作废旧 inflight 引用，避免新账号 join 旧 Promise
onSessionEpochBump(() => {
  refreshSubscriptionInflight = null
})

/** 丢弃后恢复刷新互斥：最多一层，防止代际连跳时无限递归。 */
let staleDiscardRecovering = false

/**
 * 守卫丢弃后：仅在 epoch 仍稳定且快照归属当前账号时返回现存快照；
 * post_write 失效不得读回刚写入的旧快照。
 */
async function resolveAfterStaleDiscard(
  reason: string,
  options?: { allowExistingSnapshot?: boolean }
): Promise<SubscriptionSnapshot> {
  const allowExisting = options?.allowExistingSnapshot !== false
  if (allowExisting) {
    const existing = await getSubscriptionSnapshot()
    const binding = await getAccountBinding()
    // 快照无账号标签时：仅当仍有绑定且 epoch 已在调用方复检时才可能放行；此处保守：有绑定才返回
    if (existing && binding) {
      logger.info('Subscription', '代际失效丢弃后返回现存快照', { reason })
      return existing
    }
  }
  const binding = await getAccountBinding()
  const accessToken = await getWorkerApiAccessToken()
  if (binding && accessToken && !staleDiscardRecovering) {
    logger.info('Subscription', '代际失效丢弃后触发当前代际刷新', { reason })
    staleDiscardRecovering = true
    try {
      return await refreshSubscriptionSnapshot({ force: true })
    } finally {
      staleDiscardRecovering = false
    }
  }
  throw new SubscriptionRefreshError('session_generation_invalidated')
}

export async function refreshSubscriptionSnapshot(options?: {
  force?: boolean
}): Promise<SubscriptionSnapshot> {
  const currentEpoch = getSessionEpoch()
  if (refreshSubscriptionInflight) {
    if (refreshSubscriptionInflight.epoch === currentEpoch) {
      if (options?.force) {
        refreshSubscriptionInflight.forceRequested = true
      }
      return refreshSubscriptionInflight.promise
    }
    // 旧代际 inflight：不 join，为新代际另起 single-flight
    refreshSubscriptionInflight = null
  }

  const state: SubscriptionRefreshInflight = {
    forceRequested: Boolean(options?.force),
    epoch: currentEpoch,
    promise: null as unknown as Promise<SubscriptionSnapshot>
  }

  // 先占位在途，再做软窗判断，避免 await 间隙双开网络
  const run = (async () => {
    if (!state.forceRequested) {
      const existing = await getSubscriptionSnapshot()
      // await 后复检：并发 force 可能已置位 → 不得软窗短路
      // 绑定清理窗口内代际已变 → 不返回旧快照
      if (
        !state.forceRequested &&
        existing &&
        isSubscriptionSnapshotSoftFresh(existing) &&
        isSessionEpochCurrent(state.epoch)
      ) {
        return existing
      }
      if (!isSessionEpochCurrent(state.epoch)) {
        return resolveAfterStaleDiscard('soft_fresh_epoch_invalidated', {
          allowExistingSnapshot: false
        })
      }
    }
    return doRefreshSubscriptionSnapshot({ force: state.forceRequested })
  })().finally(() => {
    if (refreshSubscriptionInflight === state) {
      refreshSubscriptionInflight = null
    }
  })
  state.promise = run
  refreshSubscriptionInflight = state
  return run
}

async function doRefreshSubscriptionSnapshot(options?: {
  force?: boolean
}): Promise<SubscriptionSnapshot> {
  const startedAt = flowStart('Subscription', '刷新订阅快照')
  const sessionCtx = await captureAccountSessionContext()
  const binding = await getAccountBinding()
  const accessToken = await getWorkerApiAccessToken()
  if (!binding || !accessToken) {
    const free = createFreeSubscriptionSnapshot()
    if (await shouldDiscardStaleSessionWrite('subscription_snapshot', sessionCtx)) {
      // 未登录路径写前失效：禁止读回旧 Pro / 旧账号快照
      return resolveAfterStaleDiscard('signed_out_path', { allowExistingSnapshot: false })
    }
    await setSubscriptionSnapshot(free)
    if (await shouldDiscardStaleSessionWrite('subscription_snapshot_post_write', sessionCtx)) {
      // post_write 失效：禁止读回刚写入的旧快照
      return resolveAfterStaleDiscard('signed_out_post_write', { allowExistingSnapshot: false })
    }
    await enforceSyncRequiresPro()
    flowOk('Subscription', '刷新订阅快照', startedAt, { reason: 'signed_out', isPro: false })
    emitSubscriptionChanged({ snapshot: free, reason: 'signed_out' })
    return free
  }

  try {
    const remote = await fetchRemoteSubscriptionStatus(accessToken)
    const snapshot: SubscriptionSnapshot = {
      ...remote,
      fetchedAt: new Date().toISOString()
    }
    if (await shouldDiscardStaleSessionWrite('subscription_snapshot', sessionCtx)) {
      return resolveAfterStaleDiscard('remote_path', { allowExistingSnapshot: false })
    }
    await setSubscriptionSnapshot(snapshot)
    // 写后二次复检：失效时不关新账号同步、不发旧事件、不读回刚写旧快照
    if (await shouldDiscardStaleSessionWrite('subscription_snapshot_post_write', sessionCtx)) {
      return resolveAfterStaleDiscard('remote_post_write', { allowExistingSnapshot: false })
    }
    await enforceSyncRequiresPro()
    flowOk('Subscription', '刷新订阅快照', startedAt, {
      isPro: snapshot.isPro,
      tier: snapshot.tier,
      force: Boolean(options?.force)
    })
    emitSubscriptionChanged({ snapshot, reason: options?.force ? 'forced' : 'refreshed' })
    return snapshot
  } catch (error) {
    flowFail('Subscription', '刷新订阅快照', startedAt, error)
    if (await shouldDiscardStaleSessionWrite('subscription_snapshot_error', sessionCtx)) {
      // 错误回落路径失效：禁止读回旧账号快照冒充当前代际
      return resolveAfterStaleDiscard('error_path', { allowExistingSnapshot: false })
    }
    const existing = await getSubscriptionSnapshot()
    if (existing) {
      logger.warn('Subscription', '拉取失败，沿用本地快照', {
        isPro: existing.isPro,
        fetchedAt: existing.fetchedAt
      })
      return existing
    }
    const code = error instanceof Error ? error.message : 'subscription_fetch_failed'
    throw new SubscriptionRefreshError(code)
  }
}
