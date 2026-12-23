import type { BookmarkSyncAlignment } from '@/infrastructure/indexeddb/memory-item-repository'
import { isChromeBookmarkSyncEnabled } from '@/application/capture/chrome-bookmark-sync-service'

/**
 * 金库书签读路径相对同步开关的策略（ADR-031）。
 * - full：同步开 → 读完整 Chrome 树（可合成未入库叶子）
 * - aligned_only：同步关且有已入库 → 只保留已对齐叶子
 * - empty：同步关且无已入库 → 空结果且不调 getTree
 */
export type VaultChromeBookmarkReadMode = 'full' | 'aligned_only' | 'empty'

/** 对齐表是否含任意已入库书签（chromeId 或 URL）。 */
export function hasBookmarkVaultAlignment(alignment: BookmarkSyncAlignment): boolean {
  return alignment.byChromeBookmarkId.size > 0 || alignment.byUrl.size > 0
}

/** 按同步开关 + 对齐表解析金库书签读模式。 */
export async function resolveVaultChromeBookmarkReadMode(
  alignment: BookmarkSyncAlignment
): Promise<VaultChromeBookmarkReadMode> {
  if (await isChromeBookmarkSyncEnabled()) {
    return 'full'
  }
  return hasBookmarkVaultAlignment(alignment) ? 'aligned_only' : 'empty'
}
