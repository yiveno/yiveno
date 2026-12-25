/**
 * Chrome 书签导入状态：类型与纯函数（无 Zod）。
 * Schema 仍在 `chrome-bookmark-import-state.ts`。
 */

/** 书签导入状态存储键。 */
export const CHROME_BOOKMARK_IMPORT_STORAGE_KEY = 'yiveno:chrome_bookmark_import' as const

/** 书签导入失败面向 UI 的稳定错误码。 */
export type ChromeBookmarkImportErrorCode =
  'BOOKMARK_IMPORT_FAILED' | 'BOOKMARK_IMPORT_READ_FAILED' | 'BOOKMARK_IMPORT_WRITE_FAILED'

export type ChromeBookmarkImportState = {
  status: 'pending' | 'running' | 'completed' | 'failed'
  importedCount: number
  /** Chrome 书签树中待导入的 http(s) 叶子总数。 */
  totalCount?: number | undefined
  /**
   * 续传稳定游标：上次成功处理的 chromeBookmarkId。
   * 优先于数组下标；树重排后不丢不重。
   */
  resumeAfterChromeBookmarkId?: string | undefined
  startedAt?: string | undefined
  completedAt?: string | undefined
  /** 失败时的稳定错误码；UI 经 t() 渲染。 */
  errorCode?: ChromeBookmarkImportErrorCode | undefined
  /** 调试用；UI 不得作为主文案。 */
  error?: string | undefined
}

/** 计算导入进度百分比（0–100）。 */
export function getChromeBookmarkImportPercent(state: ChromeBookmarkImportState): number {
  if (state.status === 'completed') {
    return 100
  }
  if (!state.totalCount || state.totalCount <= 0) {
    return state.status === 'running' ? 0 : 0
  }
  return Math.min(100, Math.round((state.importedCount / state.totalCount) * 100))
}
