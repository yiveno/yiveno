/**
 * Vault 书签树「展开/收起」单 icon 切换（批 V3）。
 * 混合态取舍：未全开 → 显示展开（点击补全展开）；仅全开 → 显示收起。
 */

import {
  isBookmarkVaultTreeFullyExpanded,
  type BookmarkVaultIndex
} from '@/core/memory/bookmark-vault-index'
import type { AppIconName } from '@/infrastructure/ui/icons/icon-paths'

/** 单钮下一动作。 */
export type VaultTreeExpandToggleAction = 'expand' | 'collapse'

export type VaultTreeExpandToggleState = {
  /** 点击后执行的动作 */
  action: VaultTreeExpandToggleAction
  /** 对应 Lucide icon */
  icon: AppIconName
  /** 无文件夹时禁用 */
  disabled: boolean
}

/**
 * 解析单 icon 状态。
 * - 全开 → collapse / fold_vertical
 * - 全收或混合 → expand / unfold_vertical（混合优先补全展开）
 * - 无文件夹 → disabled（动作仍标 expand，仅不可点）
 */
export function resolveVaultTreeExpandToggleState(input: {
  expandedFolderIds: ReadonlySet<string> | null
  allFolderIds: ReadonlySet<string>
  defaultExpandedFolderIds: ReadonlySet<string>
}): VaultTreeExpandToggleState {
  const { expandedFolderIds, allFolderIds, defaultExpandedFolderIds } = input
  if (allFolderIds.size === 0) {
    return { action: 'expand', icon: 'unfold_vertical', disabled: true }
  }
  const fullyExpanded = isBookmarkVaultTreeFullyExpanded(
    expandedFolderIds,
    allFolderIds,
    defaultExpandedFolderIds
  )
  if (fullyExpanded) {
    return { action: 'collapse', icon: 'fold_vertical', disabled: false }
  }
  return { action: 'expand', icon: 'unfold_vertical', disabled: false }
}

/** 书签 tab 且树浏览表面可见时才显示展开/收起单钮（摘录 tab 不显示）。 */
export function shouldShowVaultTreeExpandToggle(input: {
  activeFilter: string
  showingBookmarkTreeBrowse: boolean
}): boolean {
  return input.activeFilter === 'bookmark' && input.showingBookmarkTreeBrowse
}

/** 类型收窄：索引存在时才可驱动树展开（供测试与调用方守卫）。 */
export function hasBookmarkVaultIndexForExpandToggle(
  index: BookmarkVaultIndex | null
): index is BookmarkVaultIndex {
  return index !== null
}
