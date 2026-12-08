import { z } from 'zod'

/** chrome.storage.local：全量书签 repair 完成标记（跨 SW 重启）。 */
export const CHROME_BOOKMARK_REPAIR_STATE_STORAGE_KEY = 'yiveno:chrome_bookmark_repair_state'

/**
 * repair 状态数据版本。
 * 算法/语义变更时递增，使旧完成标记失效并允许再跑全量。
 */
export const CHROME_BOOKMARK_REPAIR_DATA_VERSION = 1 as const

/** 全量 repair 持久化完成标记。 */
export const ChromeBookmarkRepairStateSchema = z.object({
  /** 上次成功完成全量 repair 的时刻 */
  completedAt: z.string().datetime(),
  /** 与 {@link CHROME_BOOKMARK_REPAIR_DATA_VERSION} 对齐的数据版本 */
  dataVersion: z.number().int().positive()
})

export type ChromeBookmarkRepairState = z.infer<typeof ChromeBookmarkRepairStateSchema>
