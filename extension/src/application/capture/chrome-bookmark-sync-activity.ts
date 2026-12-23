/**
 * 书签增量同步活动态读写：嵌套 begin/end 用深度计数，避免并发事件抖闪。
 */
import {
  CHROME_BOOKMARK_SYNC_ACTIVITY_STORAGE_KEY,
  ChromeBookmarkSyncActivitySchema,
  type ChromeBookmarkSyncActivity
} from '@/core/memory/chrome-bookmark-sync-activity'
import { logger } from '@/infrastructure/logging/logger'
import {
  readChromeStorageSession,
  writeChromeStorageSession
} from '@/infrastructure/storage/chrome-storage-session'

/** 本 SW 会话内嵌套深度（crash 后以 session 落盘为准，启动时不恢复深度）。 */
let activityDepth = 0

async function writeActivity(activity: ChromeBookmarkSyncActivity): Promise<void> {
  await writeChromeStorageSession(CHROME_BOOKMARK_SYNC_ACTIVITY_STORAGE_KEY, activity)
}

/** 读取活动态；损坏或缺省 → null。 */
export async function readChromeBookmarkSyncActivity(): Promise<ChromeBookmarkSyncActivity | null> {
  return readChromeStorageSession(
    CHROME_BOOKMARK_SYNC_ACTIVITY_STORAGE_KEY,
    ChromeBookmarkSyncActivitySchema
  )
}

/** 进入增量同步活动（可嵌套）。 */
export async function beginChromeBookmarkSyncActivity(): Promise<void> {
  activityDepth += 1
  if (activityDepth !== 1) {
    return
  }
  const previous = await readChromeBookmarkSyncActivity()
  await writeActivity({
    syncing: true,
    ...(previous?.lastSyncedAt ? { lastSyncedAt: previous.lastSyncedAt } : {})
  })
  logger.info('ChromeBookmarkSync', '增量活动开始')
}

/** 离开增量同步活动；最外层结束时写 lastSyncedAt 并清 syncing。 */
export async function endChromeBookmarkSyncActivity(): Promise<void> {
  activityDepth = Math.max(0, activityDepth - 1)
  if (activityDepth !== 0) {
    return
  }
  const lastSyncedAt = new Date().toISOString()
  await writeActivity({ syncing: false, lastSyncedAt })
  logger.info('ChromeBookmarkSync', '增量活动结束', { lastSyncedAt })
}

/**
 * 包裹一段增量同步写路径：begin → fn → end（始终 end）。
 */
export async function withChromeBookmarkSyncActivity<T>(fn: () => Promise<T>): Promise<T> {
  await beginChromeBookmarkSyncActivity()
  try {
    return await fn()
  } finally {
    await endChromeBookmarkSyncActivity()
  }
}

/** 测试用：重置深度。 */
export function resetChromeBookmarkSyncActivityDepthForTests(): void {
  activityDepth = 0
}
