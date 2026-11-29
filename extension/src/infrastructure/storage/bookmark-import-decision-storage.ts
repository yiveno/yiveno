/**
 * 书签一次性导入「先跳过」持久标记（Side Panel 准备决策卡 / Getting Started 共用）。
 */

/** chrome.storage.local 键。 */
export const BOOKMARK_IMPORT_DECISION_LOCAL_KEY = 'yiveno:bookmark_import_decision'

type BookmarkImportDecisionRecord = {
  decision: 'skipped'
  decidedAt: string
}

/** 是否已标记跳过书签导入。 */
export async function readBookmarkImportSkipped(): Promise<boolean> {
  const result = await chrome.storage.local.get(BOOKMARK_IMPORT_DECISION_LOCAL_KEY)
  const raw = result[BOOKMARK_IMPORT_DECISION_LOCAL_KEY]
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return false
  }
  return (raw as BookmarkImportDecisionRecord).decision === 'skipped'
}

/** 标记用户跳过书签导入（ISO 时间戳）。 */
export async function writeBookmarkImportSkipped(): Promise<void> {
  const record: BookmarkImportDecisionRecord = {
    decision: 'skipped',
    decidedAt: new Date().toISOString()
  }
  await chrome.storage.local.set({ [BOOKMARK_IMPORT_DECISION_LOCAL_KEY]: record })
}

/** 清除跳过标记（用户同意导入或 Settings 开 ingest 时）。 */
export async function clearBookmarkImportDecision(): Promise<void> {
  await chrome.storage.local.remove(BOOKMARK_IMPORT_DECISION_LOCAL_KEY)
}
