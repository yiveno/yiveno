import { SYNC_PROGRESS_CONTINUUM_SCALE } from '@/core/identity/sync-progress-continuum'
import {
  SYNC_RUNTIME_STALE_RUNNING_MS,
  type SyncRuntime,
  type SyncRuntimeProgressPhase
} from '@/core/identity/sync-runtime'

/**
 * 页面判定 running：须 state=running 且 startedAt 距今小于 5 分钟。
 * 超限或缺少 startedAt → 按非 running（自愈）。
 */
export function isSyncRuntimeRunningFresh(
  runtime: SyncRuntime | null | undefined,
  nowMs: number
): boolean {
  if (!runtime || runtime.state !== 'running') {
    return false
  }
  if (!runtime.startedAt) {
    return false
  }
  const startedMs = Date.parse(runtime.startedAt)
  if (!Number.isFinite(startedMs)) {
    return false
  }
  return nowMs - startedMs < SYNC_RUNTIME_STALE_RUNNING_MS
}

/**
 * 状态行 icon 旋转：runtime 新鲜 running、本地开启中、或手动增量进行中——任一为真。
 * 不等 runtime storage 回流（关→开同帧即可转）。
 */
export function isSyncIconSpinning(input: {
  runtimeRunningFresh: boolean
  /** savingSync 且目标为开（乐观翻转后 syncEnabled===true） */
  enabling: boolean
  runningIncrementalSync: boolean
}): boolean {
  return input.runtimeRunningFresh || input.enabling || input.runningIncrementalSync
}

/** 状态行文案四态（+ 首读未知空槽）。 */
export type SyncStatusViewKind =
  | 'empty' // 首读未回，文字位留空槽
  | 'running' // 正在同步…
  | 'error' // 同步失败
  | 'last' // 有上次完成时间
  | 'never' // 尚未同步

export type SyncStatusView = {
  kind: SyncStatusViewKind
  /** kind=last 时的 ISO 完成时间 */
  lastCompletedAt?: string
}

/**
 * 纯函数：由 runtime + 本地 spinning 源判定状态行文案。
 * localSpinning 优先于 storage 回流（关→开同帧显示「正在同步…」）。
 */
export function resolveSyncStatusView(input: {
  runtimeKnown: boolean
  runtime: SyncRuntime | null
  nowMs: number
  localSpinning?: boolean
}): SyncStatusView {
  if (input.localSpinning) {
    return { kind: 'running' }
  }
  if (!input.runtimeKnown) {
    return { kind: 'empty' }
  }
  const runtime = input.runtime ?? { state: 'idle' as const }
  if (isSyncRuntimeRunningFresh(runtime, input.nowMs)) {
    return { kind: 'running' }
  }
  if (runtime.state === 'error') {
    return { kind: 'error' }
  }
  if (runtime.lastCompletedAt) {
    return { kind: 'last', lastCompletedAt: runtime.lastCompletedAt }
  }
  return { kind: 'never' }
}

/**
 * 状态行进度条判据（纯函数）。
 * - counted：确定态深绿条；本地 spinning / running 无计数 → 首帧 0/SCALE
 * - none：非 running 且无计数（成功收起）
 * 同步行禁止 indeterminate 异样样式；分子/百分比只随真实检查点折算，失败停真实位置。
 */
export type SyncProgressMeter =
  | { mode: 'none' }
  | {
      mode: 'counted'
      phase: SyncRuntimeProgressPhase
      processed: number
      total: number
      /** 0–1；processed 相对 total 封顶，失败不抬到 1 */
      ratio: number
      /** 0–100；由 processed/total 真实折算，供文案百分比 */
      percent: number
    }

/** 连续进度 → 整数百分比（封顶 100；空分母为 0）。 */
export function continuumPercent(processed: number, total: number): number {
  if (!(total > 0) || !Number.isFinite(processed) || !Number.isFinite(total)) {
    return 0
  }
  const clamped = Math.min(Math.max(processed, 0), total)
  return Math.min(100, Math.max(0, Math.round((clamped / total) * 100)))
}

function countedMeter(
  phase: SyncRuntimeProgressPhase,
  processed: number,
  total: number
): Extract<SyncProgressMeter, { mode: 'counted' }> {
  const clamped = Math.min(Math.max(processed, 0), total)
  return {
    mode: 'counted',
    phase,
    processed: clamped,
    total,
    ratio: total > 0 ? clamped / total : 0,
    percent: continuumPercent(clamped, total)
  }
}

export function resolveSyncProgressMeter(
  runtime: SyncRuntime | null | undefined,
  options?: {
    /**
     * UI 本地 spinning（开开关 / 立即同步尚未回流 runtime）→ 首帧 counted 0/SCALE。
     */
    runningUi?: boolean
  }
): SyncProgressMeter {
  const phase = runtime?.progressPhase
  const processed = runtime?.progressProcessed
  const total = runtime?.progressTotal
  // 成对计数 → counted（缺 phase 不降级）
  if (
    typeof processed === 'number' &&
    typeof total === 'number' &&
    Number.isFinite(processed) &&
    Number.isFinite(total) &&
    total > 0 &&
    processed >= 0
  ) {
    return countedMeter(typeof phase === 'string' ? phase : 'pull', processed, total)
  }
  const running = options?.runningUi === true || runtime?.state === 'running'
  if (running || typeof phase === 'string') {
    // 首帧 / 仅阶段：同一样式 counted 0，禁止 indeterminate
    return countedMeter(
      typeof phase === 'string' ? phase : 'pull',
      0,
      SYNC_PROGRESS_CONTINUUM_SCALE
    )
  }
  return { mode: 'none' }
}
