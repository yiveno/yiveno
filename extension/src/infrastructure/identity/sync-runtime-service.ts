import { SYNC_PROGRESS_CONTINUUM_SCALE } from '@/core/identity/sync-progress-continuum'
import {
  createDefaultSyncRuntime,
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

/** 当前是否已有可用连续计数（禁止被 clear / generic running 抹掉）。 */
function hasContinuumCounts(runtime: SyncRuntime): boolean {
  return (
    typeof runtime.progressProcessed === 'number' &&
    typeof runtime.progressTotal === 'number' &&
    Number.isFinite(runtime.progressProcessed) &&
    Number.isFinite(runtime.progressTotal) &&
    runtime.progressTotal > 0 &&
    runtime.progressProcessed >= 0
  )
}

function isContinuumFull(runtime: SyncRuntime): boolean {
  return (
    hasContinuumCounts(runtime) &&
    runtime.progressProcessed === SYNC_PROGRESS_CONTINUUM_SCALE &&
    runtime.progressTotal === SYNC_PROGRESS_CONTINUUM_SCALE
  )
}

/**
 * 局部更新运行态。
 * `clearLastErrorCode` / `clearStartedAt` / `clearProgress*` 用于成功或换段时物理去掉可选键。
 *
 * 硬约束（纠错轮七）：一次操作内已有 counted 后，
 * - 禁止 clearProgress / clearProgressCounts 抹条（除非落定 idle 且已满格，或失败 error）
 * - generic running 补丁不得丢掉已有 progress*
 */
export async function patchSyncRuntime(
  patch: Partial<SyncRuntime>,
  options?: {
    clearLastErrorCode?: boolean
    clearStartedAt?: boolean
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

  const nextState = merged.state
  const hadCounts = hasContinuumCounts(current)
  const wantClearProgress = options?.clearProgress === true
  const wantClearCounts = options?.clearProgressCounts === true
  const effectiveCounts: SyncRuntime = {
    ...merged,
    progressProcessed:
      typeof patch.progressProcessed === 'number'
        ? patch.progressProcessed
        : current.progressProcessed,
    progressTotal:
      typeof patch.progressTotal === 'number' ? patch.progressTotal : current.progressTotal
  }

  if (hadCounts && (wantClearProgress || wantClearCounts)) {
    const settleIdleFull = nextState === 'idle' && isContinuumFull(effectiveCounts)
    const settleError = nextState === 'error'
    if (settleIdleFull || settleError) {
      if (wantClearProgress) {
        delete merged.progressPhase
        delete merged.progressProcessed
        delete merged.progressTotal
      } else if (wantClearCounts) {
        delete merged.progressProcessed
        delete merged.progressTotal
      }
    } else {
      // 拒绝抹条：保留 current 的 progress*（未满格不得 idle 收起）
      merged.progressPhase = current.progressPhase
      merged.progressProcessed = current.progressProcessed
      merged.progressTotal = current.progressTotal
      if (nextState === 'idle') {
        // 未满格禁止伪装落定：保持 running，避免 UI 闪 indeterminate
        merged.state = 'running'
      }
    }
  } else if (wantClearProgress) {
    delete merged.progressPhase
    delete merged.progressProcessed
    delete merged.progressTotal
  } else if (wantClearCounts) {
    delete merged.progressProcessed
    delete merged.progressTotal
  }

  // generic running 且 patch 未带计数：强制保留已有 counted（防尾段重启）
  if (
    hadCounts &&
    nextState === 'running' &&
    patch.progressProcessed === undefined &&
    patch.progressTotal === undefined
  ) {
    merged.progressProcessed = current.progressProcessed
    merged.progressTotal = current.progressTotal
    if (patch.progressPhase === undefined && current.progressPhase) {
      merged.progressPhase = current.progressPhase
    }
  }

  const next = SyncRuntimeSchema.parse(merged)
  await setSyncRuntime(next)
  return next
}

/**
 * 成功落定：先写满格（SCALE/SCALE），再 idle 收起进度。
 * 空工作亦须经此路径；禁止跳过满格直接 clearProgress。
 */
export async function settleSyncRuntimeSuccess(): Promise<SyncRuntime> {
  const current = await getSyncRuntime()
  const phase = current.progressPhase ?? 'asset'
  await patchSyncRuntime({
    state: 'running',
    progressPhase: phase,
    progressProcessed: SYNC_PROGRESS_CONTINUUM_SCALE,
    progressTotal: SYNC_PROGRESS_CONTINUUM_SCALE
  })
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
