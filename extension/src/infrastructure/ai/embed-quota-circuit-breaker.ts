/**
 * Worker embed 配额熔断器（Recall + 异步调度器共用）。
 *
 * - 持久化到 chrome.storage.local，SW 挂起重启仍生效。
 * - 内存镜像供调度器同步入队门控（不可 await storage）。
 * - 仅 quota_exceeded / http_429 触发；预查 embedRemaining===0 也可 trip。
 * - Free/Pro 无 embedRemaining → 预查 fail-open；匿名明确为 0 → fail-closed。
 * - SW 冷启动：mirror 未加载前同步门控 fail-closed（挡入队，不绕过）。
 * - trial（ytt_）：sealUntilCleared，午夜不解封。
 * - Free/Pro：暂停到期后半开探活一次，再闭合或由 trip/clear 接管。
 */

import { z } from 'zod'

import { type HostedQuotaSnapshot } from '@/infrastructure/ai/hosted-quota-api-client'
import {
  resolveHostedQuota,
  toHostedQuotaClientSnapshot
} from '@/infrastructure/data-service/hosted-quota-service'
import { getSessionEpoch, isSessionEpochCurrent } from '@/core/identity/session-epoch'
import { shouldDiscardStaleEpochWrite } from '@/infrastructure/auth/session-epoch-guard'
import { formatFlowError } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'
import { STORAGE_KEYS } from '@yiveno/types'
import {
  readChromeStorageLocal,
  removeChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'

/** 与扩展 storage 既有 `yiveno.*` key 同族。 */
export const EMBED_QUOTA_BREAKER_STORAGE_KEY = STORAGE_KEYS.EMBED_QUOTA_BREAKER

/** 配额快照 TTL：与 A2 embed 缓存对齐（5 分钟）。 */
const QUOTA_SNAPSHOT_TTL_MS = 5 * 60 * 1000

/** trial 封存：无墙钟解封（仅 clear / 换身份）。 */
const TRIAL_SEAL_UNTIL_MS = Number.MAX_SAFE_INTEGER

const EmbedQuotaBreakerStateSchema = z.object({
  /** trip 时刻（epoch ms） */
  trippedAtMs: z.number().finite().nonnegative(),
  /** trip 时 accessToken 末 16 字符（与 A2 tokenKey 同款） */
  trippedTokenFingerprint: z.string().min(1),
  /** 暂停至此时刻（epoch ms）；trial 用极大值 */
  pausedUntilMs: z.number().finite().nonnegative(),
  /** trial 终身额度：午夜不解封 */
  sealUntilCleared: z.boolean().optional(),
  /** Free/Pro 半开：已放行探活一次 */
  halfOpenProbeUsed: z.boolean().optional()
})

export type EmbedQuotaBreakerState = z.infer<typeof EmbedQuotaBreakerStateSchema>

export type EmbedQuotaGateDenyReason = 'circuit_open' | 'precheck_zero'

export type EmbedQuotaGateDecision =
  { allow: true } | { allow: false; reason: EmbedQuotaGateDenyReason }

/** 内存镜像；加载完成前同步门控视为开启（fail-closed）。 */
let mirror: EmbedQuotaBreakerState | null = null
let mirrorLoaded = false
let mirrorLoadPromise: Promise<void> | null = null
/** 清理 / 新 load 递增，使在途 loadMirror 结果失效。 */
let mirrorLoadGeneration = 0

/** 配额快照内存缓存（按 token 指纹隔离）。 */
let quotaSnapshotCache: {
  tokenFingerprint: string
  snapshot: HostedQuotaSnapshot
  fetchedAtMs: number
} | null = null

/** accessToken 末 16 字符指纹（与 A2 同款）。 */
export function embedTokenFingerprint(token: string): string {
  return token.length > 16 ? token.slice(-16) : token
}

/** 试用令牌（ytt_）：终身 embed 额度，午夜不解封。 */
export function isTrialEmbedAccessToken(token: string): boolean {
  return token.startsWith('ytt_')
}

/** 下一个 UTC 午夜（epoch ms）。Free/Pro 暂停窗。 */
export function nextUtcMidnightMs(nowMs: number): number {
  const d = new Date(nowMs)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0)
}

/** Worker embed 配额错误：与 embed-api-client 抛出的 `quota_exceeded` / `http_429` 对齐。 */
export function isWorkerQuotaEmbedError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return (
    message === 'quota_exceeded' || message === 'http_429' || message.includes('quota_exceeded')
  )
}

function persistMirror(state: EmbedQuotaBreakerState | null): void {
  if (!state) {
    void removeChromeStorageLocal(EMBED_QUOTA_BREAKER_STORAGE_KEY).catch(() => {
      // 清理失败不挡读路径
    })
    return
  }
  void writeChromeStorageLocal(EMBED_QUOTA_BREAKER_STORAGE_KEY, state).catch(error => {
    logger.warn('Embed', 'embed 熔断态写入 storage 失败', {
      error: error instanceof Error ? error.message : String(error)
    })
  })
}

/**
 * 是否仍开闸拒绝。
 * - sealUntilCleared：一直开直到 clear
 * - 未到 pausedUntilMs：开
 * - 到期且未探活：半开放行一次（返回 false）并记 halfOpenProbeUsed
 * - 到期且已探活：闭合清理（返回 false）
 */
function isOpenFromState(state: EmbedQuotaBreakerState | null, nowMs: number): boolean {
  if (!state) {
    return false
  }
  if (state.sealUntilCleared) {
    return true
  }
  if (nowMs < state.pausedUntilMs) {
    return true
  }
  // 暂停到期：半开探活
  if (!state.halfOpenProbeUsed) {
    const halfOpen: EmbedQuotaBreakerState = { ...state, halfOpenProbeUsed: true }
    mirror = halfOpen
    persistMirror(halfOpen)
    logger.info('Embed', 'embed 配额熔断半开探活', {
      trippedTokenFingerprint: state.trippedTokenFingerprint
    })
    return false
  }
  // 探活已用且未再 trip/clear → 闭合
  mirror = null
  persistMirror(null)
  return false
}

async function loadMirrorFromStorage(): Promise<void> {
  const epochAtStart = getSessionEpoch()
  const generationAtStart = mirrorLoadGeneration
  const stored = await readChromeStorageLocal(
    EMBED_QUOTA_BREAKER_STORAGE_KEY,
    EmbedQuotaBreakerStateSchema
  )
  // 代际已变或清理/新 load 已置位 → 丢弃，不得复活旧熔断态
  if (!isSessionEpochCurrent(epochAtStart) || generationAtStart !== mirrorLoadGeneration) {
    return
  }
  mirror = stored
  mirrorLoaded = true
}

function ensureMirrorLoaded(): Promise<void> {
  if (mirrorLoaded) {
    return Promise.resolve()
  }
  if (!mirrorLoadPromise) {
    mirrorLoadPromise = loadMirrorFromStorage()
      .catch(error => {
        logger.warn('Embed', 'embed 熔断态从 storage 加载失败（视为闭合）', {
          error: error instanceof Error ? error.message : String(error)
        })
        if (mirrorLoaded) {
          return
        }
        mirror = null
        mirrorLoaded = true
      })
      .finally(() => {
        mirrorLoadPromise = null
      })
  }
  return mirrorLoadPromise
}

/** 模块加载即种子化内存镜像（失败则保持闭合）。 */
void ensureMirrorLoaded()

/**
 * 同步：调度器入队门控用。
 * 加载完成前 fail-closed（视为开启，挡入队；禁绕过）。
 */
export function isEmbedQuotaBreakerOpenSync(nowMs = Date.now()): boolean {
  if (!mirrorLoaded) {
    return true
  }
  return isOpenFromState(mirror, nowMs)
}

/** 异步：Recall 路径可读 storage。 */
export async function isEmbedQuotaBreakerOpen(nowMs = Date.now()): Promise<boolean> {
  await ensureMirrorLoaded()
  return isOpenFromState(mirror, nowMs)
}

/**
 * trip：仅 quota 错误或预查明确剩余 0 时调用。
 * `epochAtStart` 须在发起对应网络请求前捕获并透传；写前同步校验，失效直接丢弃。
 */
export function tripEmbedQuotaBreaker(
  accessToken: string,
  epochAtStart: number,
  nowMs = Date.now()
): void {
  if (shouldDiscardStaleEpochWrite('embed_quota_breaker', epochAtStart)) {
    return
  }
  const trial = isTrialEmbedAccessToken(accessToken)
  const state: EmbedQuotaBreakerState = {
    trippedAtMs: nowMs,
    trippedTokenFingerprint: embedTokenFingerprint(accessToken),
    pausedUntilMs: trial ? TRIAL_SEAL_UNTIL_MS : nextUtcMidnightMs(nowMs),
    ...(trial ? { sealUntilCleared: true } : {})
  }
  mirror = state
  mirrorLoaded = true
  logger.warn('Embed', 'embed 配额熔断已开启', {
    trippedTokenFingerprint: state.trippedTokenFingerprint,
    pausedUntilMs: state.pausedUntilMs,
    sealUntilCleared: Boolean(state.sealUntilCleared)
  })
  if (shouldDiscardStaleEpochWrite('embed_quota_breaker_pre_storage', epochAtStart)) {
    mirror = null
    return
  }
  persistMirror(state)
}

/** 若 error 为配额类则 trip；返回是否已 trip。 */
export function tripEmbedQuotaBreakerFromError(
  accessToken: string,
  error: unknown,
  epochAtStart: number
): boolean {
  if (!isWorkerQuotaEmbedError(error)) {
    return false
  }
  tripEmbedQuotaBreaker(accessToken, epochAtStart)
  return true
}

/**
 * 清除熔断（持久态 + 镜像）。
 * 合法路径：(a) 维护预查 remaining > 0；(b) auth 身份变化。
 * 返回 Promise：注册表须 await storage 删除完成。
 */
export async function clearEmbedQuotaBreaker(reason: string): Promise<void> {
  const hadTrip = mirror !== null
  mirrorLoadGeneration += 1
  mirror = null
  mirrorLoaded = true
  quotaSnapshotCache = null
  if (hadTrip) {
    logger.info('Embed', 'embed 配额熔断已清除', { reason })
  }
  await removeChromeStorageLocal(EMBED_QUOTA_BREAKER_STORAGE_KEY)
}

/**
 * 当前 token 指纹与 trip 时不同 → 清熔断。
 * 无 trip 态或同身份 → 不动。无 token 时无法判定身份变化，不动熔断。
 */
export async function clearEmbedQuotaBreakerIfIdentityChanged(
  currentAccessToken: string | null | undefined
): Promise<boolean> {
  await ensureMirrorLoaded()
  if (!mirror) {
    return false
  }
  if (!currentAccessToken) {
    return false
  }
  const fp = embedTokenFingerprint(currentAccessToken)
  if (fp === mirror.trippedTokenFingerprint) {
    return false
  }
  await clearEmbedQuotaBreaker('auth_identity_changed')
  return true
}

function invalidateQuotaSnapshotIfTokenChanged(tokenFingerprint: string): void {
  if (quotaSnapshotCache && quotaSnapshotCache.tokenFingerprint !== tokenFingerprint) {
    quotaSnapshotCache = null
  }
}

/**
 * Recall 门控：本地熔断 +（可选）联网预查。
 * Omnibox：`allowNetworkPrecheck: false`（ADR-007 不联网）。
 */
export async function gateWorkerEmbedRequest(input: {
  accessToken: string
  allowNetworkPrecheck: boolean
  nowMs?: number
}): Promise<EmbedQuotaGateDecision> {
  const nowMs = input.nowMs ?? Date.now()
  if (await isEmbedQuotaBreakerOpen(nowMs)) {
    return { allow: false, reason: 'circuit_open' }
  }

  if (!input.allowNetworkPrecheck) {
    return { allow: true }
  }

  const tokenFingerprint = embedTokenFingerprint(input.accessToken)
  invalidateQuotaSnapshotIfTokenChanged(tokenFingerprint)

  let snapshot: HostedQuotaSnapshot | null = null
  const epochAtStart = getSessionEpoch()
  if (
    quotaSnapshotCache &&
    quotaSnapshotCache.tokenFingerprint === tokenFingerprint &&
    nowMs - quotaSnapshotCache.fetchedAtMs < QUOTA_SNAPSHOT_TTL_MS
  ) {
    snapshot = quotaSnapshotCache.snapshot
  } else {
    try {
      // 经 ai.hosted_quota 协调核：热快照零网络、过期合并、epoch 隔离
      const resolved = await resolveHostedQuota({ hasVisibleSubscriber: false })
      if (shouldDiscardStaleEpochWrite('embed_quota_snapshot_cache', epochAtStart)) {
        return { allow: true }
      }
      const nextSnapshot = toHostedQuotaClientSnapshot(resolved.data)
      snapshot = nextSnapshot
      quotaSnapshotCache = {
        tokenFingerprint,
        snapshot: nextSnapshot,
        fetchedAtMs: nowMs
      }
    } catch (error) {
      // 配额请求失败 → fail-open
      logger.info('Embed', 'embed 预查配额失败（fail-open）', {
        error: formatFlowError(error)
      })
      return { allow: true }
    }
  }

  if (!snapshot) {
    return { allow: true }
  }

  // Free/Pro：embedRemaining 未定义 → fail-open
  if (typeof snapshot.embedRemaining !== 'number' || !Number.isFinite(snapshot.embedRemaining)) {
    return { allow: true }
  }

  if (snapshot.embedRemaining <= 0) {
    tripEmbedQuotaBreaker(input.accessToken, epochAtStart, nowMs)
    return { allow: false, reason: 'precheck_zero' }
  }

  return { allow: true }
}

/** 测试用：重置镜像、缓存与 storage。 */
export function resetEmbedQuotaCircuitBreakerForTests(): void {
  mirrorLoadGeneration += 1
  mirror = null
  mirrorLoaded = true
  mirrorLoadPromise = null
  quotaSnapshotCache = null
  void removeChromeStorageLocal(EMBED_QUOTA_BREAKER_STORAGE_KEY)
}

/** 测试用：模拟 SW 冷启动——镜像未加载（同步门控应挡）。 */
export function markEmbedQuotaBreakerMirrorUnloadedForTests(): void {
  mirrorLoadGeneration += 1
  mirror = null
  mirrorLoaded = false
  mirrorLoadPromise = null
  quotaSnapshotCache = null
}

/** 测试用：模拟 SW 重启——清空镜像后从 storage 重新种子化。 */
export async function reloadEmbedQuotaCircuitBreakerFromStorageForTests(): Promise<void> {
  mirrorLoadGeneration += 1
  mirror = null
  mirrorLoaded = false
  mirrorLoadPromise = null
  quotaSnapshotCache = null
  await ensureMirrorLoaded()
}
