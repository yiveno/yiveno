import {
  createDefaultSyncPrefs,
  SYNC_PREFS_STORAGE_KEY,
  SyncPrefsSchema,
  type SyncPrefs
} from '@/core/identity/sync-prefs'
import {
  readChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'
import { resetSyncRuntimeToDefault } from '@/infrastructure/identity/sync-runtime-service'

/** 读取同步偏好；缺失时返回默认（enabled=false）。 */
export async function getSyncPrefs(): Promise<SyncPrefs> {
  const existing = await readChromeStorageLocal(SYNC_PREFS_STORAGE_KEY, SyncPrefsSchema)
  return existing ?? createDefaultSyncPrefs()
}

/** 写入同步偏好（整对象替换）。 */
export async function setSyncPrefs(prefs: SyncPrefs): Promise<void> {
  const parsed = SyncPrefsSchema.parse(prefs)
  await writeChromeStorageLocal(SYNC_PREFS_STORAGE_KEY, parsed)
}

/** 局部更新同步偏好。 */
export async function patchSyncPrefs(patch: Partial<SyncPrefs>): Promise<SyncPrefs> {
  const current = await getSyncPrefs()
  const next = SyncPrefsSchema.parse({ ...current, ...patch })
  await setSyncPrefs(next)
  return next
}

/**
 * 物理移除媒体字节上传/下拉退避键（`patch` 传 `undefined` 不可靠删掉旧值时仍用本函数）。
 * 用户主动「立即同步」/ 退出 flush 必调，避免 storage 残留退避窗。
 */
export async function clearMediaSyncBackoffFieldsInPrefs(): Promise<SyncPrefs> {
  const current = await getSyncPrefs()
  if (!current.mediaPushBackoff && !current.mediaPullBackoff) {
    return current
  }
  const next: SyncPrefs = { ...current }
  delete next.mediaPushBackoff
  delete next.mediaPullBackoff
  const parsed = SyncPrefsSchema.parse(next)
  await setSyncPrefs(parsed)
  return parsed
}

/**
 * 用户主动同步：物理清除摘录 push 退避与死信（手动重试闭环 · P1-09）。
 * 闹钟路径不调；死信条目本体仍在 IDB，仅去掉同步层隔离标记。
 */
export async function clearPushBackoffAndDeadLettersForUserRetry(): Promise<SyncPrefs> {
  const current = await getSyncPrefs()
  if (!current.pushBackoff && !current.pushDeadLetters && !current.assetPushDeadLetters) {
    return current
  }
  const next: SyncPrefs = { ...current }
  delete next.pushBackoff
  delete next.pushDeadLetters
  delete next.assetPushDeadLetters
  const parsed = SyncPrefsSchema.parse(next)
  await setSyncPrefs(parsed)
  return parsed
}

/**
 * 重置为默认同步偏好（enabled=false；物理移除 lastPushedAt / lastPulledAt /
 * lastPullCursor / assetLastPushedAt / assetLastPulledAt）。
 * 退出 / 删账号 / handoff 换绑账号时用，避免旧水位残留导致假 pending。
 * 同批镜像清 yiveno:sync_runtime（完成时间 / 错误态），避免换绑后假「上次同步」。
 */
export async function resetSyncPrefsToDefault(): Promise<SyncPrefs> {
  const next = createDefaultSyncPrefs()
  await setSyncPrefs(next)
  await resetSyncRuntimeToDefault()
  return next
}
