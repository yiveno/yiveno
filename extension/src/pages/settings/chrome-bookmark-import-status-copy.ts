import type { ChromeBookmarkImportErrorCode } from '@/core/memory/chrome-bookmark-import-state'
import type { ChromeBookmarkImportState } from '@/core/memory/chrome-bookmark-import-state'
import type { ImportErrorCode } from '@/core/messaging/import-messages'

/** Chrome 书签导入状态 → Settings 展示 view（文案由 composable 渲染）。 */
export type ChromeBookmarkImportStatusView =
  | { kind: 'none' } // 查询成功且 state 为 null：从未导入，不显示状态行
  | { kind: 'query_failed'; errorCode: ImportErrorCode | null }
  | { kind: 'running'; importedCount: number; totalCount: number | null }
  | { kind: 'completed'; bookmarkCount: number } // 库内真实书签库存（非导入记录数）
  | { kind: 'failed'; errorCode: ChromeBookmarkImportErrorCode | null }

/**
 * 将导入 state / 查询结果解析为 Settings 状态行 view。
 * queryOk === false 优先；state null → none；pending/running → running。
 * completed：仅当 inventoryCount > 0 时展示库存数；null/0 → none（清库后不挂虚假完成行）。
 */
export function resolveChromeBookmarkImportStatusView(
  state: ChromeBookmarkImportState | null,
  queryOk: boolean,
  errorCode: ImportErrorCode | undefined,
  inventoryCount: number | null
): ChromeBookmarkImportStatusView {
  if (!queryOk) {
    return { kind: 'query_failed', errorCode: errorCode ?? null }
  }
  if (state == null) {
    return { kind: 'none' }
  }
  if (state.status === 'running' || state.status === 'pending') {
    const total = state.totalCount == null || state.totalCount <= 0 ? null : state.totalCount
    return {
      kind: 'running',
      importedCount: state.importedCount,
      totalCount: total
    }
  }
  if (state.status === 'completed') {
    if (inventoryCount == null || inventoryCount === 0) {
      return { kind: 'none' }
    }
    return { kind: 'completed', bookmarkCount: inventoryCount }
  }
  return { kind: 'failed', errorCode: state.errorCode ?? null }
}

/**
 * Settings「导入现有书签」整行是否可见。
 * 绑定真实库存：未知隐藏；空库显示；有库存仅 running/failed 时保留（进度/失败态）。
 */
export function resolveChromeBookmarkImportEntryVisible(input: {
  inventoryCount: number | null
  statusKind: ChromeBookmarkImportStatusView['kind']
}): boolean {
  const { inventoryCount, statusKind } = input
  if (inventoryCount === null) {
    return false
  }
  if (inventoryCount === 0) {
    return true
  }
  return statusKind === 'running' || statusKind === 'failed'
}
