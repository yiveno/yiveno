/**
 * Worker embed 瞬时失败熔断器（仅后台路径：记忆回填 / 命题向量）。
 *
 * - 持久化到 chrome.storage.local，SW 挂起重启仍生效。
 * - 内存镜像供调度器同步入队门控（不可 await storage）。
 * - 仅 timeout / network / embed_failed+ai_run_failed 触发；交互路径不读本熔断。
 * - 退避：15 → 30 → 60 分钟封顶；过期不清 failureCount；成功清零；距上次 trip >6h 重算。
 */

import { z } from 'zod'

import { getSessionEpoch, isSessionEpochCurrent } from '@/core/identity/session-epoch'
import { WorkerApiError } from '@/infrastructure/ai/worker-api-error'
import { shouldDiscardStaleEpochWrite } from '@/infrastructure/auth/session-epoch-guard'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'
import { logger } from '@/infrastructure/logging/logger'
import { STORAGE_KEYS } from '@yiveno/types'
import {
  readChromeStorageLocal,
  removeChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'

/** 与扩展 storage 既有 `yiveno.*` key 同族。 */
export const EMBED_TRANSIENT_BREAKER_STORAGE_KEY = STORAGE_KEYS.EMBED_TRANSIENT_BREAKER

/** 连续失败退避档（ms）：第 1/2/≥3 次。 */
const BACKOFF_MS_BY_FAILURE_COUNT = [15 * 60_000, 30 * 60_000, 60 * 60_000] as const

/** 距上次 trip 超过此时长再失败 → failureCount 从 1 重算。 */
const FAILURE_STREAK_RESET_MS = 6 * 60 * 60_000

export type EmbedTransientReason = 'timeout' | 'network' | 'ai_run_failed'

const EmbedTransientBreakerStateSchema = z.object({
  /** 连续瞬时失败次数（过期不清；成功清零） */
  failureCount: z.number().int().positive(),
  /** 暂停至此时刻（epoch ms） */
  pausedUntilMs: z.number().finite().nonnegative(),
  /** 最近一次 trip 时刻（epoch ms） */
  trippedAtMs: z.number().finite().nonnegative(),
  /** 最近一次瞬时失败原因 */
  lastReason: z.enum(['timeout', 'network', 'ai_run_failed'])
})

export type EmbedTransientBreakerState = z.infer<typeof EmbedTransientBreakerStateSchema>

/** 内存镜像：加载完成前视为闭合（允许调用）。 */
let mirror: EmbedTransientBreakerState | null = null
let mirrorLoaded = false
let mirrorLoadPromise: Promise<void> | null = null
/** 清理 / 新 load 递增，使在途 loadMirror 结果失效。 */
let mirrorLoadGeneration = 0

/**
 * 瞬时失败白名单：按类型与字段判定，不做 message 嗅探。
 * - FetchFailureError.failureKind ∈ {timeout, network}
 * - WorkerApiError：embed_failed+ai_run_failed，或 HTTP 500/503（P2-03）
 */
export function isTransientEmbedError(error: unknown): boolean {
  if (error instanceof FetchFailureError) {
    if (error.failureKind === 'timeout' || error.failureKind === 'network') {
      return true
    }
    // P2-03：HTTP 500/503 进瞬时熔断白名单
    if (error.failureKind === 'http' && (error.status === 500 || error.status === 503)) {
      return true
    }
    return false
  }
  if (error instanceof WorkerApiError) {
    if (error.status === 500 || error.status === 503) {
      return true
    }
    return error.code === 'embed_failed' && error.cause === 'ai_run_failed'
  }
  return false
}

/** 从瞬时错误推导 lastReason；非瞬时返回 null。 */
export function classifyTransientEmbedReason(error: unknown): EmbedTransientReason | null {
  if (error instanceof FetchFailureError) {
    if (error.failureKind === 'timeout') {
      return 'timeout'
    }
    if (error.failureKind === 'network') {
      return 'network'
    }
    if (error.failureKind === 'http' && (error.status === 500 || error.status === 503)) {
      return 'ai_run_failed'
    }
    return null
  }
  if (error instanceof WorkerApiError) {
    if (error.status === 500 || error.status === 503) {
      return 'ai_run_failed'
    }
    if (error.code === 'embed_failed' && error.cause === 'ai_run_failed') {
      return 'ai_run_failed'
    }
    return null
  }
  return null
}

function pauseMsForFailureCount(failureCount: number): number {
  if (failureCount <= 1) {
    return BACKOFF_MS_BY_FAILURE_COUNT[0]
  }
  if (failureCount === 2) {
    return BACKOFF_MS_BY_FAILURE_COUNT[1]
  }
  return BACKOFF_MS_BY_FAILURE_COUNT[2]
}

function isOpenFromState(state: EmbedTransientBreakerState | null, nowMs: number): boolean {
  if (!state) {
    return false
  }
  // 过期放行，但保留 failureCount（下次失败继续升档）
  return nowMs < state.pausedUntilMs
}

async function loadMirrorFromStorage(): Promise<void> {
  const epochAtStart = getSessionEpoch()
  const generationAtStart = mirrorLoadGeneration
  const stored = await readChromeStorageLocal(
    EMBED_TRANSIENT_BREAKER_STORAGE_KEY,
    EmbedTransientBreakerStateSchema
  )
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
        logger.warn('Embed', 'embed 瞬时熔断态从 storage 加载失败（视为闭合）', {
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

/** 同步：调度器入队门控用；加载完成前默认闭合（不挡入队）。 */
export function isEmbedTransientBreakerOpenSync(nowMs = Date.now()): boolean {
  if (!mirrorLoaded) {
    return false
  }
  return isOpenFromState(mirror, nowMs)
}

/** 异步：回填 / 命题路径可读 storage。 */
export async function isEmbedTransientBreakerOpen(nowMs = Date.now()): Promise<boolean> {
  await ensureMirrorLoaded()
  return isOpenFromState(mirror, nowMs)
}

/**
 * trip：写入镜像 + storage。
 * `epochAtStart` 须在发起对应网络请求前捕获并透传；写前同步校验，失效直接丢弃。
 */
export function tripEmbedTransientBreaker(
  reason: EmbedTransientReason,
  epochAtStart: number,
  nowMs = Date.now()
): EmbedTransientBreakerState | null {
  if (shouldDiscardStaleEpochWrite('embed_transient_breaker', epochAtStart)) {
    return null
  }
  const prior = mirror
  const resetStreak = !prior || nowMs - prior.trippedAtMs > FAILURE_STREAK_RESET_MS
  const failureCount = resetStreak ? 1 : prior.failureCount + 1
  const state: EmbedTransientBreakerState = {
    failureCount,
    pausedUntilMs: nowMs + pauseMsForFailureCount(failureCount),
    trippedAtMs: nowMs,
    lastReason: reason
  }
  mirror = state
  mirrorLoaded = true
  const tripPayload = {
    lastReason: state.lastReason,
    failureCount: state.failureCount,
    pausedUntilMs: state.pausedUntilMs
  }
  if (state.failureCount >= 3) {
    logger.warn('Embed', 'embed 瞬时熔断已开启', tripPayload)
  } else {
    logger.info('Embed', 'embed 瞬时熔断已开启', tripPayload)
  }
  if (shouldDiscardStaleEpochWrite('embed_transient_breaker_pre_storage', epochAtStart)) {
    mirror = null
    return null
  }
  void writeChromeStorageLocal(EMBED_TRANSIENT_BREAKER_STORAGE_KEY, state).catch(error => {
    logger.warn('Embed', 'embed 瞬时熔断态写入 storage 失败', {
      error: error instanceof Error ? error.message : String(error)
    })
  })
  return state
}

/** 若 error 为瞬时类则 trip；返回 trip 后 state，非瞬时或代际失效返回 null。 */
export function tripEmbedTransientBreakerFromError(
  error: unknown,
  epochAtStart: number,
  nowMs = Date.now()
): EmbedTransientBreakerState | null {
  const reason = classifyTransientEmbedReason(error)
  if (!reason) {
    return null
  }
  return tripEmbedTransientBreaker(reason, epochAtStart, nowMs)
}

/** 清除熔断（持久态 + 镜像）；后台 embed 成功时调用。返回 Promise 供注册表 await。 */
export async function clearEmbedTransientBreaker(reason: string): Promise<void> {
  const hadTrip = mirror !== null
  mirrorLoadGeneration += 1
  mirror = null
  mirrorLoaded = true
  if (hadTrip) {
    logger.info('Embed', 'embed 瞬时熔断已清除', { reason })
  }
  await removeChromeStorageLocal(EMBED_TRANSIENT_BREAKER_STORAGE_KEY)
}

/** 测试用：重置镜像与 storage。 */
export function resetEmbedTransientCircuitBreakerForTests(): void {
  mirrorLoadGeneration += 1
  mirror = null
  mirrorLoaded = true
  mirrorLoadPromise = null
  void removeChromeStorageLocal(EMBED_TRANSIENT_BREAKER_STORAGE_KEY)
}

/** 测试用：模拟 SW 重启——清空镜像后从 storage 重新种子化。 */
export async function reloadEmbedTransientCircuitBreakerFromStorageForTests(): Promise<void> {
  mirrorLoadGeneration += 1
  mirror = null
  mirrorLoaded = false
  mirrorLoadPromise = null
  await ensureMirrorLoaded()
}
