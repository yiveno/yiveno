/**
 * 增量同步兜底触发：摘录写后防抖、SW 启动 catch-up、online 恢复。
 * 全部入既有 memorySyncLifecycle 串行队列；过开关 / Pro / 隐私 ack / 退避门。
 */

import { hasAckedBaseSyncPrivacy } from '@/core/identity/privacy-prefs'
import { isPushBackoffActive } from '@/core/identity/sync-push-backoff'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import { getPrivacyPrefs } from '@/infrastructure/identity/privacy-prefs-service'
import { getSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import { getSyncRuntime } from '@/infrastructure/identity/sync-runtime-service'
import { isProActiveFromSnapshot } from '@/infrastructure/identity/subscription-service'
import { logger } from '@/infrastructure/logging/logger'

/**
 * 摘录 create/update/delete 后防抖窗口。
 * 无既有同步防抖常量；30s 合并连写/批量导入尖峰，且远短于 15min 闹钟，补新鲜度不刷屏。
 */
export const MEMORY_SYNC_EXCERPT_WRITE_DEBOUNCE_MS = 30_000 as const

/**
 * catch-up：距上次成功同步超过一个闹钟周期才在 SW 启动时补跑。
 * 与 `MEMORY_CLOUD_SYNC_PERIOD_MINUTES`（15）对齐；此处写死毫秒，避免 trigger→alarm 循环依赖。
 */
export const MEMORY_SYNC_CATCHUP_AFTER_MS = 15 * 60 * 1000

type IncrementalRunner = () => Promise<{ ok: boolean; errorCode?: string; error?: string }>

let excerptWriteTimer: ReturnType<typeof setTimeout> | null = null
let runner: IncrementalRunner | null = null
let onlineSubscribed = false
/** runner 未就绪时挂起的兜底 reason；setRunner(非 null) 时按序 flush，禁止静默丢同步。 */
const pendingReasons = new Set<string>()

async function flushPendingReasons(): Promise<void> {
  if (!runner || pendingReasons.size === 0) {
    return
  }
  const reasons = [...pendingReasons]
  pendingReasons.clear()
  for (const reason of reasons) {
    await invokeIncremental(reason)
  }
}

/** 注入增量入口（避免 trigger ↔ handler 循环依赖；测试可替身）。 */
export function setMemoryCloudSyncIncrementalRunner(next: IncrementalRunner | null): void {
  runner = next
  if (next) {
    void flushPendingReasons()
  }
}

/** 测试用：清防抖定时器与 runner。 */
export function resetMemoryCloudSyncTriggerForTests(): void {
  if (excerptWriteTimer != null) {
    clearTimeout(excerptWriteTimer)
    excerptWriteTimer = null
  }
  runner = null
  onlineSubscribed = false
  pendingReasons.clear()
}

/**
 * 门禁：同步开 + 已登录绑定 + Pro + 隐私 ack + 退避未锁。
 * 任一不满足 → 零网络。
 */
export async function canTriggerIncrementalMemorySync(nowMs: number = Date.now()): Promise<{
  ok: boolean
  reason?: string
}> {
  const syncPrefs = await getSyncPrefs()
  if (!syncPrefs.enabled) {
    return { ok: false, reason: 'sync_disabled' }
  }
  if (isPushBackoffActive(syncPrefs.pushBackoff, nowMs)) {
    return { ok: false, reason: 'push_backoff' }
  }
  const binding = await getAccountBinding()
  if (!binding) {
    return { ok: false, reason: 'not_authenticated' }
  }
  if (!(await isProActiveFromSnapshot())) {
    return { ok: false, reason: 'pro_required' }
  }
  const privacy = await getPrivacyPrefs()
  if (!hasAckedBaseSyncPrivacy(privacy)) {
    return { ok: false, reason: 'privacy_not_acked' }
  }
  return { ok: true }
}

async function invokeIncremental(reason: string): Promise<void> {
  if (!runner) {
    // 机制：挂起待 setRunner flush；禁止 warn+跳过导致同步丢失（HMR/注册竞态）
    pendingReasons.add(reason)
    logger.info('MemorySync', '兜底触发 runner 未就绪，已挂起待 flush', { reason })
    return
  }
  const gate = await canTriggerIncrementalMemorySync()
  if (!gate.ok) {
    logger.info('MemorySync', '兜底触发被门禁挡住', { reason, gate: gate.reason ?? null })
    return
  }
  try {
    const result = await runner()
    if (!result.ok) {
      if (result.error === 'generation_invalidated') {
        logger.info('MemorySync', '兜底增量代际已失效', { reason })
        return
      }
      logger.warn('MemorySync', '兜底增量未成功', {
        reason,
        errorCode: result.errorCode ?? null,
        ...(result.error ? { error: result.error } : {})
      })
    }
  } catch (error) {
    logger.error('MemorySync', '兜底增量异常', error)
  }
}

/** 摘录写后防抖调度（多次写合并为一次）。 */
export function scheduleDebouncedExcerptCloudSync(): void {
  if (excerptWriteTimer != null) {
    clearTimeout(excerptWriteTimer)
  }
  excerptWriteTimer = setTimeout(() => {
    excerptWriteTimer = null
    void invokeIncremental('excerpt_write_debounce')
  }, MEMORY_SYNC_EXCERPT_WRITE_DEBOUNCE_MS)
}

/**
 * SW 启动 catch-up：仅当距上次成功同步超过一个闹钟周期。
 * 成功时间优先 sync_runtime.lastCompletedAt，否则 max(lastPulledAt, lastPushedAt)。
 */
export async function maybeCatchUpIncrementalOnStartup(
  nowMs: number = Date.now()
): Promise<boolean> {
  const gate = await canTriggerIncrementalMemorySync(nowMs)
  if (!gate.ok) {
    logger.info('MemorySync', '启动 catch-up 被门禁挡住', { gate: gate.reason ?? null })
    return false
  }

  const [runtime, syncPrefs] = await Promise.all([getSyncRuntime(), getSyncPrefs()])
  const candidates: number[] = []
  if (runtime.lastCompletedAt) {
    const ms = Date.parse(runtime.lastCompletedAt)
    if (Number.isFinite(ms)) {
      candidates.push(ms)
    }
  }
  for (const iso of [syncPrefs.lastPulledAt, syncPrefs.lastPushedAt]) {
    if (!iso) continue
    const ms = Date.parse(iso)
    if (Number.isFinite(ms)) {
      candidates.push(ms)
    }
  }

  // 从未成功同步：视为超期，补跑一轮
  const lastSuccessMs = candidates.length > 0 ? Math.max(...candidates) : 0
  const overdue = nowMs - lastSuccessMs >= MEMORY_SYNC_CATCHUP_AFTER_MS
  if (!overdue) {
    logger.info('MemorySync', '启动 catch-up 未超期，跳过', {
      lastSuccessMs: lastSuccessMs || null,
      catchUpAfterMs: MEMORY_SYNC_CATCHUP_AFTER_MS
    })
    return false
  }

  void invokeIncremental('sw_startup_catchup')
  return true
}

/** online 恢复：立即尝试一轮（仍过门禁与串行队列）。 */
export function scheduleIncrementalOnBrowserOnline(): void {
  void invokeIncremental('browser_online')
}

/** 注册 SW 侧 online 监听（幂等）。 */
export function registerMemoryCloudSyncOnlineListener(): void {
  if (onlineSubscribed) {
    return
  }
  const onOnline = (): void => {
    scheduleIncrementalOnBrowserOnline()
  }
  globalThis.addEventListener('online', onOnline)
  onlineSubscribed = true
  logger.info('MemorySync', 'online 恢复触发已注册')
}
