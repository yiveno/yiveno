import { getBookmarkSyncAlignmentCached } from '@/application/memory/bookmark-sync-alignment-cache'
import { resolveVaultChromeBookmarkReadMode } from '@/application/vault/vault-chrome-bookmark-read-gate'
import {
  collectChromeBookmarkLeavesFromIndex,
  type VaultChromeBookmarkLeaf
} from '@/core/memory/vault-asset-union'
import { mapChromeBookmarkTreeToVaultIndex } from '@/core/memory/bookmark-vault-index'
import type { ChromeBookmarkTreeInput } from '@/core/memory/bookmark-vault-tree'
import { readChromeBookmarkTree } from '@/infrastructure/browser/chrome-bookmark-reader'
import { t } from '@/infrastructure/i18n/t'
import { readChromeBookmarkDeleteTombstoneIds } from '@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage'

function toChromeTreeInput(node: chrome.bookmarks.BookmarkTreeNode): ChromeBookmarkTreeInput {
  return {
    id: node.id,
    ...(node.title !== undefined ? { title: node.title } : {}),
    ...(node.url !== undefined ? { url: node.url } : {}),
    ...(typeof node.dateAdded === 'number' ? { dateAdded: node.dateAdded } : {}),
    ...(node.children ? { children: node.children.map(child => toChromeTreeInput(child)) } : {})
  }
}

/**
 * Vault 读路径：拉 Chrome 书签树叶子（只读；不触发入库 · ADR-031）。
 * 同步关且无已入库 → 空数组且不调 getTree；关且有已入库 → onlyAligned；开 → 全树（可含未入库合成）。
 */
export async function loadChromeBookmarkLeavesForVault(): Promise<VaultChromeBookmarkLeaf[]> {
  if (typeof chrome === 'undefined' || !chrome.bookmarks?.getTree) {
    return []
  }
  const alignment = await getBookmarkSyncAlignmentCached()
  const readMode = await resolveVaultChromeBookmarkReadMode(alignment)
  if (readMode === 'empty') {
    return []
  }

  const [chromeTree, tombstonedChromeBookmarkIds] = await Promise.all([
    readChromeBookmarkTree(),
    readChromeBookmarkDeleteTombstoneIds()
  ])
  const index = mapChromeBookmarkTreeToVaultIndex(
    chromeTree.map(node => toChromeTreeInput(node)),
    alignment.byChromeBookmarkId,
    {
      unnamedFolderTitle: t('vault_folder_unnamed'),
      memoryIdByUrl: alignment.byUrl,
      noteByMemoryId: alignment.noteByMemoryId,
      savedAtByMemoryId: alignment.savedAtByMemoryId,
      tombstonedChromeBookmarkIds,
      ...(readMode === 'aligned_only' ? { onlyAligned: true } : {})
    }
  )
  return collectChromeBookmarkLeavesFromIndex(index)
}
