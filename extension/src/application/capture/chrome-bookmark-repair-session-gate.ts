/**
 * full repair 本 SW 会话内存闸门 + 失效入口。
 * 从 chrome-bookmark-sync-service 抽出，避免 bulk-import ↔ sync-service 循环依赖。
 */

import { clearChromeBookmarkRepairState } from '@/infrastructure/storage/chrome-bookmark-repair-state-storage'

/** 本 SW 会话是否已确认 full repair 可跳过（内存加速）。 */
let fullRepairDoneThisSwSession = false

/** 读本 SW 会话 full repair 闸门。 */
export function isChromeBookmarkFullRepairDoneThisSwSession(): boolean {
  return fullRepairDoneThisSwSession
}

/** 标记本 SW 会话 full repair 已完成（或配额中止后的会话闸门）。 */
export function markChromeBookmarkFullRepairDoneThisSwSession(): void {
  fullRepairDoneThisSwSession = true
}

/** 仅重置本 SW 会话内存闸门（不碰持久化）。 */
export function resetChromeBookmarkFullRepairDoneThisSwSession(): void {
  fullRepairDoneThisSwSession = false
}

/**
 * 清除 repair 完成标记并重置本 SW 会话内存闸门。
 * 清本地数据 / 重导入 / 同步开关切换等路径调用。
 */
export async function invalidateChromeBookmarkRepairCompletion(): Promise<void> {
  fullRepairDoneThisSwSession = false
  await clearChromeBookmarkRepairState()
}
