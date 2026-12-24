import {
  hasTrustedRawProgressCounts,
  isUntrustedProgressCountResidual,
  SYNC_RUNTIME_STALE_RUNNING_MS,
  type SyncRuntime,
  type SyncRuntimeProgressPhase
} from '@/core/identity/sync-runtime'

/**
 * 已退役 continuum 折算分母（旧权重轴 0–1000）。
 * 仅作历史对照 / 契约说明；呈现层**禁止**用 total===SCALE 猜旧帧（真实段亦可恰为 1000）。
 * 旧残留靠缺 `progressCountKind: 'raw'` 识别。
 */
export const LEGACY_SYNC_PROGRESS_CONTINUUM_SCALE = 1000

export { hasTrustedRawProgressCounts, isUntrustedProgressCountResidual }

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

/** 阶段文案分组（对齐三支共用 align）。 */
export type SyncProgressPhaseGroup = 'align' | 'pull' | 'push' | 'asset' | 'media'

export function resolveSyncProgressPhaseGroup(
  phase: SyncRuntimeProgressPhase | null | undefined
): SyncProgressPhaseGroup | null {
  if (!phase) {
    return null
  }
  if (phase.startsWith('align_')) {
    return 'align'
  }
  if (phase === 'pull' || phase === 'push' || phase === 'asset' || phase === 'media') {
    return phase
  }
  return null
}

export type SyncProgressCountedLatch = {
  phase: SyncRuntimeProgressPhase
  processed: number
  total: number
}

/**
 * 同步行进度呈现（本阶段原始计数；禁止 continuum / 百分比折算字段）。
 * - counted：未满的可信 raw 计数（中间出条 + 计数文案）
 * - unknown：无计数 / 满条收起后（中间槽空置；阶段文案；加载由右侧按钮旋转）
 * - none：空闲收起
 */
export type SyncProgressPresentation =
  | { mode: 'none' }
  | {
      mode: 'unknown'
      phase: SyncRuntimeProgressPhase | null
      phaseGroup: SyncProgressPhaseGroup | null
      /**
       * 满条收起：本帧由满格 counted 切到 unknown。
       * latch 须推进到该满格，避免后续无计数窗 sticky 未满条。
       */
      collapsedFullLatch?: SyncProgressCountedLatch
    }
  | {
      mode: 'counted'
      phase: SyncRuntimeProgressPhase
      phaseGroup: SyncProgressPhaseGroup
      processed: number
      total: number
      /** processed/total，供 AppLinearProgress value */
      ratio: number
    }

function buildCounted(
  phase: SyncRuntimeProgressPhase,
  processed: number,
  total: number
): Extract<SyncProgressPresentation, { mode: 'counted' }> {
  const clamped = Math.min(Math.max(processed, 0), total)
  const phaseGroup = resolveSyncProgressPhaseGroup(phase) ?? 'pull'
  return {
    mode: 'counted',
    phase,
    phaseGroup,
    processed: clamped,
    total,
    ratio: total > 0 ? clamped / total : 0
  }
}

function buildUnknown(input: {
  phase: SyncRuntimeProgressPhase | null
  collapsedFullLatch?: SyncProgressCountedLatch
}): Extract<SyncProgressPresentation, { mode: 'unknown' }> {
  return {
    mode: 'unknown',
    phase: input.phase,
    phaseGroup: resolveSyncProgressPhaseGroup(input.phase),
    ...(input.collapsedFullLatch ? { collapsedFullLatch: input.collapsedFullLatch } : {})
  }
}

/**
 * 由 runtime 推导同步行进度。
 * - 落定删计数空窗：runningUi 仍真且上一帧未满时保持 previousCounted，禁止合成 0 条
 * - 同阶段 processed 只进不退；阶段名变化才允许重开
 * - 满条（processed≥total）后：收起条与计数，改 unknown（阶段文案）；失败态仍可停满格 counted
 */
export function resolveSyncProgressPresentation(input: {
  runtime: SyncRuntime | null | undefined
  /** 本地忙碌（开开关 / 立即同步 / 新鲜 running） */
  runningUi: boolean
  /** 上一帧 counted（单调 + 落定空窗） */
  previousCounted?: SyncProgressCountedLatch | null
}): SyncProgressPresentation {
  const runtime = input.runtime ?? null
  const phase = runtime?.progressPhase
  const previous = input.previousCounted ?? null
  const runningUi = input.runningUi === true
  const runtimeRunning = runtime?.state === 'running'
  const running = runningUi || runtimeRunning
  const isError = runtime?.state === 'error'

  // 仅信任带 progressCountKind:'raw' 的成对计数；无标记残留（含旧 continuum）→ 不当 counted
  if (hasTrustedRawProgressCounts(runtime)) {
    const processed = runtime!.progressProcessed!
    const total = runtime!.progressTotal!
    const resolvedPhase: SyncRuntimeProgressPhase =
      typeof phase === 'string' ? phase : (previous?.phase ?? 'pull')
    let nextProcessed = Math.min(Math.max(processed, 0), total)
    // 同阶段单调：显式回退（写 0 等）被挡住；换阶段允许重开
    if (
      previous &&
      previous.phase === resolvedPhase &&
      previous.total === total &&
      nextProcessed < previous.processed
    ) {
      nextProcessed = previous.processed
    }
    // 满条且仍在加载：收起满格条（不停满条）；失败态保留 counted 停位
    if (nextProcessed >= total && running && !isError) {
      return buildUnknown({
        phase: resolvedPhase,
        collapsedFullLatch: {
          phase: resolvedPhase,
          processed: total,
          total
        }
      })
    }
    return buildCounted(resolvedPhase, nextProcessed, total)
  }

  if (running) {
    if (previous) {
      // 满条后进入无计数段：收起，显阶段文案；未满空窗仍保持 counted
      if (previous.processed >= previous.total) {
        return buildUnknown({
          phase: typeof phase === 'string' ? phase : previous.phase,
          collapsedFullLatch: previous
        })
      }
      return buildCounted(previous.phase, previous.processed, previous.total)
    }
    return buildUnknown({
      phase: typeof phase === 'string' ? phase : null
    })
  }

  // 失败：有 raw 标记走上方；无计数 / 无标记残留则收起
  return { mode: 'none' }
}

/**
 * 由本帧 presentation 推进 counted latch（纯函数）。
 * 调用方须把 latch 存成非响应式变量，并在 watch(输入) 里更新——
 * 禁止 computed 读 latch ref 再 watch(presentation) 写回同一 ref（会 Maximum recursive updates）。
 */
export function advanceSyncProgressCountedLatch(input: {
  previous: SyncProgressCountedLatch | null
  presentation: SyncProgressPresentation
  runningUi: boolean
  statusKind: SyncStatusViewKind
}): SyncProgressCountedLatch | null {
  if (input.presentation.mode === 'counted') {
    // counted 仅由 hasTrustedRawProgressCounts 产出，latch 不再按数值猜旧帧
    return {
      phase: input.presentation.phase,
      processed: input.presentation.processed,
      total: input.presentation.total
    }
  }
  if (input.presentation.mode === 'unknown' && input.presentation.collapsedFullLatch) {
    // 满条收起：latch 推到满格，后续无计数窗不再 sticky 未满
    return input.presentation.collapsedFullLatch
  }
  if (!input.runningUi && input.statusKind !== 'running') {
    return null
  }
  return input.previous
}
