import { SYNC_RUNTIME_STALE_RUNNING_MS, type SyncRuntime } from '@/core/identity/sync-runtime'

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
