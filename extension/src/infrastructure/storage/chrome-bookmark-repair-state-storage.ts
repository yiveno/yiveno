import {
  CHROME_BOOKMARK_REPAIR_DATA_VERSION,
  CHROME_BOOKMARK_REPAIR_STATE_STORAGE_KEY,
  ChromeBookmarkRepairStateSchema,
  type ChromeBookmarkRepairState
} from '@/core/memory/chrome-bookmark-repair-state'
import {
  readChromeStorageLocal,
  removeChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'

/** 读取持久化 repair 完成标记；损坏或缺省返回 null。 */
export async function readChromeBookmarkRepairState(): Promise<ChromeBookmarkRepairState | null> {
  return readChromeStorageLocal(
    CHROME_BOOKMARK_REPAIR_STATE_STORAGE_KEY,
    ChromeBookmarkRepairStateSchema
  )
}

/**
 * 当前是否已有有效的全量 repair 完成标记（版本匹配）。
 * 供 SW 重启后跳过重复全量。
 */
export async function hasCompletedChromeBookmarkRepair(): Promise<boolean> {
  const state = await readChromeBookmarkRepairState()
  return state != null && state.dataVersion === CHROME_BOOKMARK_REPAIR_DATA_VERSION
}

/** 写入全量 repair 完成标记（含时间戳与数据版本）。 */
export async function markChromeBookmarkRepairCompleted(
  completedAt: string = new Date().toISOString()
): Promise<void> {
  const next: ChromeBookmarkRepairState = {
    completedAt,
    dataVersion: CHROME_BOOKMARK_REPAIR_DATA_VERSION
  }
  await writeChromeStorageLocal(CHROME_BOOKMARK_REPAIR_STATE_STORAGE_KEY, next)
}

/** 清除完成标记（测试 / 清本地数据）。 */
export async function clearChromeBookmarkRepairState(): Promise<void> {
  await removeChromeStorageLocal(CHROME_BOOKMARK_REPAIR_STATE_STORAGE_KEY)
}
