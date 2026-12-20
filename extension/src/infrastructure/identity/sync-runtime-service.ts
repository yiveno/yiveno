import {
  createDefaultSyncRuntime,
  hasTrustedRawProgressCounts,
  isUntrustedProgressCountResidual,
  SYNC_PROGRESS_COUNT_KIND_RAW,
  SYNC_RUNTIME_STORAGE_KEY,
  SyncRuntimeSchema,
  type SyncRuntime
} from '@/core/identity/sync-runtime'
import {
  readChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'

/** 读取同步运行态；缺失时返回默认 idle。 */
export async function getSyncRuntime(): Promise<SyncRuntime> {
  const existing = await readChromeStorageLocal(SYNC_RUNTIME_STORAGE_KEY, SyncRuntimeSchema)
  return existing ?? createDefaultSyncRuntime()
}

/** 写入同步运行态（整对象替换）。 */
export async function setSyncRuntime(runtime: SyncRuntime): Promise<void> {
  const parsed = SyncRuntimeSchema.parse(runtime)
  await writeChromeStorageLocal(SYNC_RUNTIME_STORAGE_KEY, parsed)
}

/** 本段已满（processed≥total）；落定 clear 前须满足，或失败 error。 */
function isProgressSegmentFull(runtime: SyncRuntime): boolean {
  return (
    hasTrustedRawProgressCounts(runtime) &&
    typeof runtime.progressProcessed === 'number' &&
    typeof runtime.progressTotal === 'number' &&
    runtime.progressProcessed >= runtime.progressTotal
  )
}

/** 清 progress* 计数与 raw 标记（保留或清除 phase 由调用方决定）。 */
function deleteProgressCounts(target: SyncRuntime): void {
  delete target.progressProcessed
  delete target.progressTotal
  delete target.progressCountKind
}

/** 清阶段 + 计数 + 标记。 */
function deleteAllProgress(target: SyncRuntime): void {
  delete target.progressPhase
  deleteProgressCounts(target)
}

/**
 * 局部更新运行态。
 * `clearLastErrorCode` / `clearStartedAt` / `clearProgress*` 用于成功或换段时物理去掉可选键。
 *
 * 硬约束：一次操作内已有 trusted raw counted 后，
 * - 禁止 clearProgress / clearProgressCounts 抹条（除非落定 idle 且本段已满，或失败 error）
 * - generic running 补丁不得丢掉已有 progress*
 * 写入成对计数时自动打 `progressCountKind: 'raw'`；无标记残留剥掉不计。
 */
export async function patchSyncRuntime(
  patch: Partial<SyncRuntime>,
  options?: {
    clearLastErrorCode?: boolean
    clearStartedAt?: boolean
    /**
     * 部分失败落定：清掉本轮 settle 写入的 lastCompletedAt，
     * 避免 UI 在 state 竞态窗读到 idle+完成时间冒充全成功。
     */
    clearLastCompletedAt?: boolean
    /** 成功收起 / 新一轮 running 开头：清阶段与计数 */
    clearProgress?: boolean
    /** 换到无中间计数的整包段：保留 phase（由 patch 覆盖），只清计数 */
    clearProgressCounts?: boolean
  }
): Promise<SyncRuntime> {
  const current = await getSyncRuntime()
  const merged: SyncRuntime = { ...current, ...patch }
  if (options?.clearLastErrorCode) {
    delete merged.lastErrorCode
  }
  if (options?.clearStartedAt) {
    delete merged.startedAt
  }
  if (options?.clearLastCompletedAt) {
    delete merged.lastCompletedAt
  }

  const nextState = merged.state
  // 无 raw 标记的残留不计「有 counted 禁抹」，避免旧帧锁死
  const hadCounts = hasTrustedRawProgressCounts(current)
  const wantClearProgress = options?.clearProgress === true
  const wantClearCounts = options?.clearProgressCounts === true
  const effectiveCounts: SyncRuntime = {
    ...merged,
    progressProcessed:
      typeof patch.progressProcessed === 'number'
        ? patch.progressProcessed
        : current.progressProcessed,
    progressTotal:
      typeof patch.progressTotal === 'number' ? patch.progressTotal : current.progressTotal,
    progressCountKind:
      patch.progressCountKind ??
      (typeof patch.progressProcessed === 'number' && typeof patch.progressTotal === 'number'
        ? SYNC_PROGRESS_COUNT_KIND_RAW
        : current.progressCountKind)
  }

  // 成对写入计数 → 打 raw 标记（真实 total 亦可为 1000）
  if (
    typeof patch.progressProcessed === 'number' &&
    typeof patch.progressTotal === 'number' &&
    patch.progressTotal > 0 &&
    patch.progressProcessed >= 0
  ) {
    merged.progressCountKind = SYNC_PROGRESS_COUNT_KIND_RAW
  }

  // 无标记残留：剥掉计数，只留 phase（若有）
  if (isUntrustedProgressCountResidual(merged)) {
    deleteProgressCounts(merged)
  }

  if (hadCounts && (wantClearProgress || wantClearCounts)) {
    const settleIdleFull = nextState === 'idle' && isProgressSegmentFull(effectiveCounts)
    const settleError = nextState === 'error'
    // 换段清计数：本段已满，或 progressPhase 已切换（新阶段原始计数 / 未知段空槽）
    const phaseChanged =
      typeof patch.progressPhase === 'string' && patch.progressPhase !== current.progressPhase
    const clearCountsOnRestart =
      wantClearCounts &&
      !wantClearProgress &&
      (isProgressSegmentFull(current) ||
        phaseChanged ||
        (current.state === 'error' && nextState === 'running'))
    // 新一轮 running 开头（idle/error→running）：允许 clearProgress 抹阶段与计数
    const clearProgressOnNewRound =
      wantClearProgress &&
      nextState === 'running' &&
      (current.state === 'idle' || current.state === 'error')
    if (settleIdleFull || settleError || clearCountsOnRestart || clearProgressOnNewRound) {
      if (wantClearProgress) {
        deleteAllProgress(merged)
      } else if (wantClearCounts) {
        deleteProgressCounts(merged)
      }
    } else {
      // 拒绝抹条：保留 current 的 progress* + raw 标记（未满格不得 idle 收起）
      merged.progressPhase = current.progressPhase
      merged.progressProcessed = current.progressProcessed
      merged.progressTotal = current.progressTotal
      merged.progressCountKind = current.progressCountKind
      if (nextState === 'idle') {
        // 未满格禁止伪装落定：保持 running
        merged.state = 'running'
      }
    }
  } else if (wantClearProgress) {
    deleteAllProgress(merged)
  } else if (wantClearCounts) {
    deleteProgressCounts(merged)
  }

  // generic running 且 patch 未带计数：强制保留已有 counted（防尾段重启）
  if (
    hadCounts &&
    nextState === 'running' &&
    patch.progressProcessed === undefined &&
    patch.progressTotal === undefined &&
    !wantClearCounts &&
    !wantClearProgress
  ) {
    merged.progressProcessed = current.progressProcessed
    merged.progressTotal = current.progressTotal
    merged.progressCountKind = current.progressCountKind
    if (patch.progressPhase === undefined && current.progressPhase) {
      merged.progressPhase = current.progressPhase
    }
  }

  const next = SyncRuntimeSchema.parse(merged)
  await setSyncRuntime(next)
  return next
}

/**
 * 成功落定：若有本段计数则先写满本段，再 idle 收起进度。
 * 无计数段（未知段中间槽空置）可直接 clearProgress。
 */
export async function settleSyncRuntimeSuccess(): Promise<SyncRuntime> {
  const current = await getSyncRuntime()
  if (hasTrustedRawProgressCounts(current) && typeof current.progressTotal === 'number') {
    const phase = current.progressPhase ?? 'asset'
    await patchSyncRuntime({
      state: 'running',
      progressPhase: phase,
      progressProcessed: current.progressTotal,
      progressTotal: current.progressTotal
    })
  }
  return patchSyncRuntime(
    {
      state: 'idle',
      lastCompletedAt: new Date().toISOString()
    },
    { clearLastErrorCode: true, clearStartedAt: true, clearProgress: true }
  )
}

/**
 * 重置为默认运行态（idle；物理去掉完成时间 / 错误码）。
 * 与 resetSyncPrefsToDefault 镜像：退出 / 清本机 / 删号 / handoff 换绑等。
 */
export async function resetSyncRuntimeToDefault(): Promise<SyncRuntime> {
  const next = createDefaultSyncRuntime()
  await setSyncRuntime(next)
  return next
}

/**
 * 监听 sync_runtime 写入/清除。
 * @returns 取消订阅函数（onUnmounted 调用）
 */
export function watchSyncRuntimeStorage(onChange: () => void): () => void {
  function handle(changes: Record<string, chrome.storage.StorageChange>, areaName: string): void {
    if (areaName !== 'local') {
      return
    }
    if (!(SYNC_RUNTIME_STORAGE_KEY in changes)) {
      return
    }
    onChange()
  }

  chrome.storage.onChanged.addListener(handle)
  return () => {
    chrome.storage.onChanged.removeListener(handle)
  }
}
