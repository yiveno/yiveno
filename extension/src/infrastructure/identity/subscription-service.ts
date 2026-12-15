/**
 * 本机订阅快照读写 + 刷新（Background 唯一写入口）。
 * 订阅变更事件由 Background 层监听并处理（避免 infrastructure → application 跨层依赖）。
 */

import {
  SUBSCRIPTION_SNAPSHOT_STORAGE_KEY,
  SubscriptionRefreshError,
  SubscriptionSnapshotSchema,
  createFreeSubscriptionSnapshot,
  isSubscriptionSnapshotFresh,
  isSubscriptionSnapshotSoftFresh,
  type SubscriptionSnapshot
} from '@/core/identity/subscription-snapshot'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import { fetchRemoteSubscriptionStatus } from '@/infrastructure/identity/subscription-api-client'
import { getSyncPrefs, patchSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import { ensureMemoryCloudSyncAlarm } from '@/infrastructure/sync/memory-cloud-sync-alarm'
import {
  captureAccountSessionContext,
  shouldDiscardStaleSessionWrite
} from '@/infrastructure/auth/session-epoch-guard'
import {
  readChromeStorageLocal,
  removeChromeStorageLocal,
  writeChromeStorageLocal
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

/** 触发订阅变更事件（由 subscription-service 在刷新成功后调用）。 */
function emitSubscriptionChanged(event: SubscriptionChangedEvent): void {
  for (const listener of listeners) {
    try {
      void listener(event)
    } catch {
      // 静默，不阻塞其他监听器
    }
  }
}

/** 读本地缓存；损坏则 null。 */
export async function getSubscriptionSnapshot(): Promise<SubscriptionSnapshot | null> {
  return readChromeStorageLocal(SUBSCRIPTION_SNAPSHOT_STORAGE_KEY, SubscriptionSnapshotSchema)
}

export async function setSubscriptionSnapshot(snapshot: SubscriptionSnapshot): Promise<void> {
  await writeChromeStorageLocal(SUBSCRIPTION_SNAPSHOT_STORAGE_KEY, snapshot)
}

export async function clearSubscriptionSnapshot(): Promise<void> {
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
      snapshot = await refreshSubscriptionSnapshot({ force: true })
    } catch {
      return false
    }
    // 网络失败路径会沿用旧快照；仍不新鲜则按未知 → Free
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
 */
export async function enforceSyncRequiresPro(): Promise<void> {
  const syncPrefs = await getSyncPrefs()
  if (!syncPrefs.enabled) {
    return
  }
  const snapshot = await getSubscriptionSnapshot()
  if (!snapshot) {
    // 无本地快照：可能尚未拉取成功，勿因 unknown 误关同步
    return
  }
  if (await isProActiveFromSnapshot()) {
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
 */
type SubscriptionRefreshInflight = {
  promise: Promise<SubscriptionSnapshot>
  forceRequested: boolean
}

let refreshSubscriptionInflight: SubscriptionRefreshInflight | null = null

export async function refreshSubscriptionSnapshot(options?: {
  force?: boolean
}): Promise<SubscriptionSnapshot> {
  if (refreshSubscriptionInflight) {
    if (options?.force) {
      refreshSubscriptionInflight.forceRequested = true
    }
    return refreshSubscriptionInflight.promise
  }

  const state: SubscriptionRefreshInflight = {
    forceRequested: Boolean(options?.force),
    promise: null as unknown as Promise<SubscriptionSnapshot>
  }

  // 先占位在途，再做软窗判断，避免 await 间隙双开网络
  const run = (async () => {
    if (!state.forceRequested) {
      const existing = await getSubscriptionSnapshot()
      // await 后复检：并发 force 可能已置位 → 不得软窗短路
      if (!state.forceRequested && existing && isSubscriptionSnapshotSoftFresh(existing)) {
        return existing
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
      const existing = await getSubscriptionSnapshot()
      return existing ?? free
    }
    await setSubscriptionSnapshot(free)
    await enforceSyncRequiresPro()
    flowOk('Subscription', '刷新订阅快照', startedAt, { reason: 'signed_out', isPro: false })
    // 通过事件通知 Background 层（由其调用 refreshClueLlmCompleterFromDevConfig）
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
      const existing = await getSubscriptionSnapshot()
      return existing ?? snapshot
    }
    await setSubscriptionSnapshot(snapshot)
    await enforceSyncRequiresPro()
    flowOk('Subscription', '刷新订阅快照', startedAt, {
      isPro: snapshot.isPro,
      tier: snapshot.tier,
      force: Boolean(options?.force)
    })
    // 通过事件通知 Background 层（由其调用 refreshClueLlmCompleterFromDevConfig）
    emitSubscriptionChanged({ snapshot, reason: options?.force ? 'forced' : 'refreshed' })
    return snapshot
  } catch (error) {
    flowFail('Subscription', '刷新订阅快照', startedAt, error)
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
