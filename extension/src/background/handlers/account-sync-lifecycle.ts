/**
 * 账户登录与云同步 Background 编排（Phase C 铺路）。
 * 登录主路径：打开官网 → external handoff 写入 session（扩展不做 OAuth）。
 */

import { remapLocalProfileToAccountIfNoPendingExcerpts } from '@/application/identity/login-migration'
import type { AccountSyncErrorCode } from '@/core/messaging/account-sync-messages'
import { clampAlignProcessed } from '@/core/identity/sync-align-progress'
import { onSessionEpochBump } from '@/core/identity/session-epoch'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import { mergePushDeadLetterEntry } from '@/core/identity/sync-push-dead-letter'
import {
  getSyncPrefs,
  patchSyncPrefs,
  setSyncPrefs
} from '@/infrastructure/identity/sync-prefs-service'
import { SyncPrefsSchema } from '@/core/identity/sync-prefs'
import {
  patchSyncRuntime,
  settleSyncRuntimeSuccess
} from '@/infrastructure/identity/sync-runtime-service'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'
import { UserPreferenceLimitError } from '@/infrastructure/indexeddb/user-preferences-repository'
import { logger } from '@/infrastructure/logging/logger'
import type { MemoryPullCursor, SyncPrefs } from '@/core/identity/sync-prefs'
import type { PushDeadLetters } from '@/core/identity/sync-push-dead-letter'
import type { ResilientPushResult } from '@/infrastructure/messaging/memory-sync-push-resilient'

/**
 * SET_SYNC_ENABLED 与增量共用串行队列（mutex / promise chain）。
 * setEnabled 内部调增量走无锁版本，避免同队列死锁。
 */
export let memorySyncLifecycleTail: Promise<unknown> = Promise.resolve()
/** 代际：每次 setEnabled 递增；换绑/关闭后旧增量不得回写 runtime/水位。 */
export let memorySyncEnableEpoch = 0

// 会话代际变化（绑定/换号/退出等）同步作废在途增量写回，复用既有 generation 守卫
onSessionEpochBump(() => {
  memorySyncEnableEpoch += 1
})

export function enqueueMemorySyncLifecycle<T>(task: () => Promise<T>): Promise<T> {
  const run = memorySyncLifecycleTail.then(task, task)
  memorySyncLifecycleTail = run.then(
    () => undefined,
    () => undefined
  )
  return run
}

/** 测试用：重置串行队列与代际（勿用于生产路径）。 */
export function resetMemorySyncLifecycleForTests(): void {
  memorySyncLifecycleTail = Promise.resolve()
  memorySyncEnableEpoch = 0
}

/** 他模块递增代际（import 绑定不可赋值）。 */
export function bumpMemorySyncEnableEpoch(): number {
  memorySyncEnableEpoch += 1
  return memorySyncEnableEpoch
}

/** 读取当前代际。 */
export function getMemorySyncEnableEpoch(): number {
  return memorySyncEnableEpoch
}

/** 增量 / 对齐写回前的代际捕获。 */
export type MemorySyncGeneration = {
  accountIdAtStart: string
  epochAtStart: number
}

/** 增量结果回写前：绑定账号未变且代际仍有效（await 后再复检代际）。 */
export async function isMemorySyncGenerationValid(
  accountIdAtStart: string,
  epochAtStart: number
): Promise<boolean> {
  if (epochAtStart !== memorySyncEnableEpoch) {
    return false
  }
  const binding = await getAccountBinding()
  if (epochAtStart !== memorySyncEnableEpoch) {
    return false
  }
  return Boolean(binding && binding.accountId === accountIdAtStart)
}

/**
 * 写回前守卫：失效则 info 日志并返回 true（调用方应中止，不得写 IDB/水位/runtime/alarm）。
 */
export async function shouldDiscardStaleMemorySyncWrite(
  resource: string,
  generation: MemorySyncGeneration
): Promise<boolean> {
  if (await isMemorySyncGenerationValid(generation.accountIdAtStart, generation.epochAtStart)) {
    return false
  }
  logger.info('MemorySync', '同步代际/绑定已失效，丢弃写回', {
    resource,
    accountIdAtStart: generation.accountIdAtStart,
    epochAtStart: generation.epochAtStart,
    currentEpoch: memorySyncEnableEpoch
  })
  return true
}

/**
 * remap localProfile→账号桶；偏好并集超限时写 ASSET_MERGE_BLOCKED，不抛错拖垮摘录。
 * @returns preferenceMergeBlocked — true 时调用方须跳过当轮 asset；源偏好仍在 localProfile
 */
export async function remapLocalProfileCatchingPreferenceLimit(params: {
  localProfileId: string
  accountId: string
  generation: MemorySyncGeneration
  /** shouldDiscardStaleMemorySyncWrite 的 resource 标签 */
  discardResource: string
}): Promise<{
  preferenceMergeBlocked: boolean
  remapped: boolean
  activeExcerptCount: number
}> {
  try {
    const result = await remapLocalProfileToAccountIfNoPendingExcerpts(
      params.localProfileId,
      params.accountId
    )
    return { preferenceMergeBlocked: false, ...result }
  } catch (remapError) {
    if (remapError instanceof UserPreferenceLimitError) {
      if (!(await shouldDiscardStaleMemorySyncWrite(params.discardResource, params.generation))) {
        await patchSyncPrefs({ assetPreferenceMergeBlocked: true })
      }
      logger.warn('MemorySync', 'remap 偏好并集超限，阻断 asset', {
        errorCode: 'ASSET_MERGE_BLOCKED',
        discardResource: params.discardResource
      })
      // remapped=false：超限时源偏好仍在 localProfile，调用方不得 purge 源桶
      return { preferenceMergeBlocked: true, remapped: false, activeExcerptCount: 0 }
    }
    throw remapError
  }
}

export async function readSyncPrefsSafe(
  fallbackEnabled: boolean
): Promise<Awaited<ReturnType<typeof getSyncPrefs>>> {
  try {
    return await getSyncPrefs()
  } catch (error) {
    logger.warn('MemorySync', '读 syncPrefs 失败（兜底）', error)
    return { enabled: fallbackEnabled }
  }
}

/**
 * Worker pull 诚实归因：超压力点 / 分页条数不一致 → 专用 errorCode；其余走 fallback。
 * httpFetchFailure 的 message 即响应体 `error` 字面量。
 */
export function resolveSyncPullFailureCode(
  error: unknown,
  fallback: AccountSyncErrorCode
): AccountSyncErrorCode {
  const message = error instanceof Error ? error.message : ''
  if (message === 'memory_pull_limit_exceeded') {
    return 'SYNC_PULL_LIMIT_EXCEEDED'
  }
  if (message === 'memory_pull_count_mismatch') {
    return 'SYNC_PULL_COUNT_MISMATCH'
  }
  return fallback
}

/**
 * pull 确定性失败：整轮停、不放行 push（I3）。
 * 含 401 / 403 pro_required / 403 owner_mismatch；其它 403 同样整轮停（拿不准不放行）。
 */
export function isPullDeterministicStopFailure(error: unknown): boolean {
  if (!(error instanceof FetchFailureError) || error.failureKind !== 'http') {
    return false
  }
  if (error.status === 401) {
    return true
  }
  if (error.status === 403) {
    return true
  }
  return false
}

/** pull 瞬时失败：5xx / 网络 / 超时 / 中止 → 可放行独立 push（I3）。 */
export function isPullTransientFailure(error: unknown): boolean {
  if (!(error instanceof FetchFailureError)) {
    return false
  }
  if (
    error.failureKind === 'network' ||
    error.failureKind === 'timeout' ||
    error.failureKind === 'aborted'
  ) {
    return true
  }
  if (error.failureKind === 'http' && error.status != null && error.status >= 500) {
    return true
  }
  return false
}

/** 合并死信并可选清退避后写回 syncPrefs（物理移除 backoff / 缺失水位键）。 */
export async function persistSyncPrefsAfterPush(input: {
  base: SyncPrefs
  lastPulledAt: string | undefined
  lastPushedAt: string | undefined
  lastPushCursor?: MemoryPullCursor | undefined
  pushDeadLetters: PushDeadLetters | undefined
  clearBackoff: boolean
  /** pull 拉全完成后物理移除续拉游标 */
  clearLastPullCursor?: boolean
  /** push 整轮推完后物理移除续推游标 */
  clearLastPushCursor?: boolean
}): Promise<SyncPrefs> {
  const next: SyncPrefs = { ...input.base }
  if (input.lastPulledAt) {
    next.lastPulledAt = input.lastPulledAt
  } else {
    delete next.lastPulledAt
  }
  if (input.lastPushedAt) {
    next.lastPushedAt = input.lastPushedAt
  } else {
    delete next.lastPushedAt
  }
  if (input.clearLastPushCursor) {
    delete next.lastPushCursor
  } else if (input.lastPushCursor) {
    next.lastPushCursor = input.lastPushCursor
  }
  if (input.pushDeadLetters && Object.keys(input.pushDeadLetters).length > 0) {
    next.pushDeadLetters = input.pushDeadLetters
  } else {
    delete next.pushDeadLetters
  }
  if (input.clearBackoff) {
    delete next.pushBackoff
  }
  if (input.clearLastPullCursor) {
    delete next.lastPullCursor
  }
  const parsed = SyncPrefsSchema.parse(next)
  await setSyncPrefs(parsed)
  return parsed
}

/** 将弹性 push 隔离结果并入死信表。 */
export function applyIsolatedToDeadLetters(
  existing: PushDeadLetters | undefined,
  isolated: readonly ResilientPushResult['isolated'][number][],
  nowIso: string
): PushDeadLetters | undefined {
  if (isolated.length === 0) {
    return existing
  }
  const next: PushDeadLetters = { ...(existing ?? {}) }
  for (const item of isolated) {
    next[item.id] = mergePushDeadLetterEntry(next[item.id], {
      reason: item.reason,
      updatedAtAtFailure: item.updatedAt,
      nowIso
    })
  }
  return next
}

/** 确保有可用 access token（未过期则复用；过期才 refresh，并保留头像等展示字段）。 */

export async function reportMemorySyncProgress(
  patch: Parameters<typeof patchSyncRuntime>[0],
  options?: Parameters<typeof patchSyncRuntime>[1]
): Promise<void> {
  try {
    await patchSyncRuntime(patch, options)
  } catch (error) {
    logger.warn('MemorySync', '同步进度写入失败（不影响主路径）', error)
  }
}

/** 成功落定 idle（失败只 warn，避免未 catch 的 settle 拒绝冒泡）。 */

export async function settleMemorySyncRuntimeSuccessSafe(): Promise<void> {
  try {
    await settleSyncRuntimeSuccess()
  } catch (error) {
    logger.warn('MemorySync', '同步成功落定 runtime 失败', {
      errorName: error instanceof Error ? error.name : typeof error
    })
  }
}

/** 关键路径写 runtime（失败归因；调用方决定是否继续）。 */

export async function patchMemorySyncRuntimeSafe(
  patch: Parameters<typeof patchSyncRuntime>[0],
  options?: Parameters<typeof patchSyncRuntime>[1],
  logLabel = '同步 runtime 写入失败'
): Promise<boolean> {
  try {
    await patchSyncRuntime(patch, options)
    return true
  } catch (error) {
    logger.warn('MemorySync', logLabel, {
      errorName: error instanceof Error ? error.name : typeof error
    })
    return false
  }
}

/**
 * 增量段开段：写本阶段原始计数。
 * knownWorkTotal>0 → 0/total（立刻 counted 出条）；
 * knownWorkTotal===0（本段确认无活）→ 不清阶段专名挂起，只清计数；
 * knownWorkTotal===null（分母尚未知）→ 短暂 unknown：清计数 + 标 phase（UI 用通用「正在同步…」）。
 */

export async function reportCountedSegmentOpen(
  phase: 'pull' | 'push' | 'asset' | 'media',
  knownWorkTotal: number | null
): Promise<{ processed: number; total: number } | null> {
  if (knownWorkTotal != null && knownWorkTotal > 0) {
    const open = { processed: 0, total: knownWorkTotal }
    await reportMemorySyncProgress({
      progressPhase: phase,
      progressProcessed: open.processed,
      progressTotal: open.total
    })
    return open
  }
  if (knownWorkTotal === 0) {
    // 本段无活：禁止挂 pull/push 阶段名；清计数等 settle 收起
    await reportMemorySyncProgress({}, { clearProgressCounts: true })
    return null
  }
  // 分母未知短暂窗：禁止合成 0/SCALE 或 0/1；只标阶段供日志，UI 未知段走通用文案
  await reportMemorySyncProgress({ progressPhase: phase }, { clearProgressCounts: true })
  return null
}

/** 增量段检查点：本阶段原始 processed/total。 */

export async function reportCountedSegmentCheckpoint(
  phase: 'pull' | 'push' | 'asset' | 'media',
  segmentProcessed: number,
  segmentTotal: number
): Promise<void> {
  if (!(segmentTotal > 0)) {
    return
  }
  await reportMemorySyncProgress({
    progressPhase: phase,
    progressProcessed: clampAlignProcessed(segmentProcessed, segmentTotal),
    progressTotal: segmentTotal
  })
}

/** 对齐段检查点：本阶段原始 processed/total。 */

export async function reportAlignSegmentCheckpoint(
  phase: 'align_local' | 'align_remote' | 'align_merge',
  alignProcessed: number,
  alignTotal: number
): Promise<void> {
  if (!(alignTotal > 0)) {
    return
  }
  await reportMemorySyncProgress({
    progressPhase: phase,
    progressProcessed: clampAlignProcessed(alignProcessed, alignTotal),
    progressTotal: alignTotal
  })
}

/** SET_SYNC_ENABLED：入队串行；与增量共用生命周期队列。 */
