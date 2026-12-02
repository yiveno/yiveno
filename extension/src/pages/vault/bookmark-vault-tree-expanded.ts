import { z } from 'zod'

import type { BookmarkVaultTreeNode } from '@/core/memory/bookmark-vault-tree'
import {
  readChromeStorageSession,
  removeChromeStorageSession,
  writeChromeStorageSession
} from '@/infrastructure/storage/chrome-storage-session'

/** chrome.storage.session：金库书签树已展开文件夹 chromeId 列表。 */
export const BOOKMARK_VAULT_TREE_EXPANDED_SESSION_KEY = 'vault_bookmark_tree_expanded_v1'

/**
 * Vault 改名前的 session key（读旧写新删旧）。
 * 字面值保留供迁移与 grep 例外对账；勿作新写入目标。
 */
export const LEGACY_BOOKMARK_TREE_EXPANDED_PRE_VAULT_KEY = 'library_bookmark_tree_expanded_v1'

const expandedSessionSchema = z.object({
  folderIds: z.array(z.string())
})

/** 默认展开：仅顶层文件夹（depth < 1）。 */
export function collectDefaultExpandedFolderIds(
  nodes: BookmarkVaultTreeNode[],
  depth = 0
): Set<string> {
  const ids = new Set<string>()
  for (const node of nodes) {
    if (node.kind !== 'folder') {
      continue
    }
    if (depth < 1) {
      ids.add(node.chromeId)
    }
    for (const childId of collectDefaultExpandedFolderIds(node.children, depth + 1)) {
      ids.add(childId)
    }
  }
  return ids
}

/** 若仅有旧 key：拷到新 key 并删除旧 key。 */
export async function migrateBookmarkVaultTreeExpandedSessionKey(): Promise<void> {
  const current = await readChromeStorageSession(
    BOOKMARK_VAULT_TREE_EXPANDED_SESSION_KEY,
    expandedSessionSchema
  )
  if (current) {
    await removeChromeStorageSession(LEGACY_BOOKMARK_TREE_EXPANDED_PRE_VAULT_KEY)
    return
  }
  const legacy = await readChromeStorageSession(
    LEGACY_BOOKMARK_TREE_EXPANDED_PRE_VAULT_KEY,
    expandedSessionSchema
  )
  if (!legacy) {
    await removeChromeStorageSession(LEGACY_BOOKMARK_TREE_EXPANDED_PRE_VAULT_KEY)
    return
  }
  await writeChromeStorageSession(BOOKMARK_VAULT_TREE_EXPANDED_SESSION_KEY, {
    folderIds: legacy.folderIds
  })
  await removeChromeStorageSession(LEGACY_BOOKMARK_TREE_EXPANDED_PRE_VAULT_KEY)
}

/** 读取 session 中已展开文件夹；无记录时返回 null（沿用默认 depth 规则）。 */
export async function readBookmarkVaultTreeExpandedSession(): Promise<Set<string> | null> {
  await migrateBookmarkVaultTreeExpandedSessionKey()
  const data = await readChromeStorageSession(
    BOOKMARK_VAULT_TREE_EXPANDED_SESSION_KEY,
    expandedSessionSchema
  )
  if (!data) {
    return null
  }
  return new Set(data.folderIds)
}

let persistTimer: ReturnType<typeof setTimeout> | null = null

/** 防抖写入展开状态，避免连续点击 folder 时频繁写 storage。 */
export function schedulePersistBookmarkVaultTreeExpanded(folderIds: Set<string>): void {
  if (persistTimer !== null) {
    clearTimeout(persistTimer)
  }
  persistTimer = setTimeout(() => {
    persistTimer = null
    void writeChromeStorageSession(BOOKMARK_VAULT_TREE_EXPANDED_SESSION_KEY, {
      folderIds: [...folderIds]
    })
  }, 400)
}
