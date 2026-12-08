import {
  CHROME_BOOKMARK_REPAIR_COMPLETED_TTL_MS,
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
import { logger } from '@/infrastructure/logging/logger'

/** 读取持久化 repair 完成标记；损坏或缺省返回 null。 */
export async function readChromeBookmarkRepairState(): Promise<ChromeBookmarkRepairState | null> {
  return readChromeStorageLocal(
    CHROME_BOOKMARK_REPAIR_STATE_STORAGE_KEY,
    ChromeBookmarkRepairStateSchema
  )
}

/**
 * 完成标记是否仍在 TTL 内（版本匹配、非未来、未超 48h）。
 */
export function isChromeBookmarkRepairStateFresh(
  state: ChromeBookmarkRepairState,
  nowMs: number = Date.now()
): boolean {
  if (state.dataVersion !== CHROME_BOOKMARK_REPAIR_DATA_VERSION) {
    return false
  }
  const completedMs = Date.parse(state.completedAt)
  if (!Number.isFinite(completedMs)) {
    return false
  }
  // 未来时刻：时钟异常或损坏 → 视为过期
  if (completedMs > nowMs) {
    return false
  }
  return nowMs - completedMs <= CHROME_BOOKMARK_REPAIR_COMPLETED_TTL_MS
}

/**
 * 当前是否已有有效的全量 repair 完成标记。
 * 过期时顺带清除存储，避免反复读到脏标记。
 */
export async function hasCompletedChromeBookmarkRepair(): Promise<boolean> {
  const state = await readChromeBookmarkRepairState()
  if (!state) {
    return false
  }
  if (!isChromeBookmarkRepairStateFresh(state)) {
    logger.info('ChromeBookmarkSync', 'repair 完成标记已过期或异常，清除后允许再跑', {
      completedAt: state.completedAt,
      dataVersion: state.dataVersion
    })
    await clearChromeBookmarkRepairState()
    return false
  }
  return true
}

/** 写入全量 repair 完成标记（含时间戳与数据版本）。仅成功完成时调用。 */
export async function markChromeBookmarkRepairCompleted(
  completedAt: string = new Date().toISOString()
): Promise<void> {
  const next: ChromeBookmarkRepairState = {
    completedAt,
    dataVersion: CHROME_BOOKMARK_REPAIR_DATA_VERSION
  }
  await writeChromeStorageLocal(CHROME_BOOKMARK_REPAIR_STATE_STORAGE_KEY, next)
}

/** 清除完成标记（清本地数据 / 重导入 / 同步开关 / 测试）。 */
export async function clearChromeBookmarkRepairState(): Promise<void> {
  await removeChromeStorageLocal(CHROME_BOOKMARK_REPAIR_STATE_STORAGE_KEY)
}
