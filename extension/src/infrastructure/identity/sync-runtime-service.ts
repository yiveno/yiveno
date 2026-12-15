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

/**
 * 局部更新运行态。
 * `clearLastErrorCode` / `clearStartedAt` 用于成功路径物理去掉可选键。
 */
export async function patchSyncRuntime(
  patch: Partial<SyncRuntime>,
  options?: { clearLastErrorCode?: boolean; clearStartedAt?: boolean }
): Promise<SyncRuntime> {
  const current = await getSyncRuntime()
  const merged: SyncRuntime = { ...current, ...patch }
  if (options?.clearLastErrorCode) {
    delete merged.lastErrorCode
  }
  if (options?.clearStartedAt) {
    delete merged.startedAt
  }
  const next = SyncRuntimeSchema.parse(merged)
  await setSyncRuntime(next)
  return next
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
