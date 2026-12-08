import { z } from 'zod'

/** chrome.storage.local：全量书签 repair 完成标记（跨 SW 重启）。 */
export const CHROME_BOOKMARK_REPAIR_STATE_STORAGE_KEY = 'yiveno:chrome_bookmark_repair_state'

/**
 * repair 状态数据版本。
 * 算法/语义变更时递增，使旧完成标记失效并允许再跑全量。
 */
export const CHROME_BOOKMARK_REPAIR_DATA_VERSION = 1 as const

/**
 * 完成标记 TTL（毫秒）。
 * 超过则视为过期，允许自动路径再跑全量；未来时刻的 completedAt 亦视为异常过期。
 */
export const CHROME_BOOKMARK_REPAIR_COMPLETED_TTL_MS = 48 * 60 * 60 * 1000

/** 全量 repair 持久化完成标记。 */
export const ChromeBookmarkRepairStateSchema = z.object({
  /** 上次成功完成全量 repair 的时刻 */
  completedAt: z.string().datetime(),
  /** 与 {@link CHROME_BOOKMARK_REPAIR_DATA_VERSION} 对齐的数据版本 */
  dataVersion: z.number().int().positive()
})

export type ChromeBookmarkRepairState = z.infer<typeof ChromeBookmarkRepairStateSchema>
