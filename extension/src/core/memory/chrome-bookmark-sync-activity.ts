/**
 * Chrome 书签增量同步活动态（session）：供金库胶囊「同步中」与最后同步时间。
 * 与全量导入状态（local import state）分键，不改 status=completed 门闩。
 */
import { z } from 'zod'

/** session 存储键。 */
export const CHROME_BOOKMARK_SYNC_ACTIVITY_STORAGE_KEY =
  'yiveno:chrome_bookmark_sync_activity' as const

export const ChromeBookmarkSyncActivitySchema = z.object({
  /** 是否有进行中的增量写入。 */
  syncing: z.boolean(),
  /** 最近一次增量完成时刻（ISO）；无则 UI 不编造。 */
  lastSyncedAt: z.string().datetime().optional()
})

export type ChromeBookmarkSyncActivity = z.infer<typeof ChromeBookmarkSyncActivitySchema>
