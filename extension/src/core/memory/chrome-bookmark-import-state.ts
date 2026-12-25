import { z } from 'zod'

export {
  CHROME_BOOKMARK_IMPORT_STORAGE_KEY,
  getChromeBookmarkImportPercent,
  type ChromeBookmarkImportErrorCode,
  type ChromeBookmarkImportState
} from '@/core/memory/chrome-bookmark-import-state-model'

/** 书签导入失败面向 UI 的稳定错误码。 */
export const ChromeBookmarkImportErrorCodeSchema = z.enum([
  'BOOKMARK_IMPORT_FAILED', // 书签导入失败（兜底）
  'BOOKMARK_IMPORT_READ_FAILED', // 读 Chrome 书签树失败
  'BOOKMARK_IMPORT_WRITE_FAILED' // 写入本机 Memory / storage 失败
])

export const ChromeBookmarkImportStateSchema = z.object({
  status: z.enum([
    'pending', // 待开始
    'running', // 进行中
    'completed', // 已完成
    'failed' // 失败
  ]),
  importedCount: z.number().int().nonnegative().default(0),
  /** Chrome 书签树中待导入的 http(s) 叶子总数。 */
  totalCount: z.number().int().nonnegative().optional(),
  /**
   * 续传稳定游标：上次成功处理的 chromeBookmarkId。
   * 优先于数组下标；树重排后不丢不重。
   */
  resumeAfterChromeBookmarkId: z.string().min(1).optional(),
  startedAt: z.string().datetime().optional(),
  completedAt: z.string().datetime().optional(),
  /** 失败时的稳定错误码；UI 经 t() 渲染。 */
  errorCode: ChromeBookmarkImportErrorCodeSchema.optional(),
  /** 调试用；UI 不得作为主文案。 */
  error: z.string().optional()
})
