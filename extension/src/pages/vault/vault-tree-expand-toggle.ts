/**
 * Vault 书签树「展开/收起」单 icon 切换（批 V3）。
 * 混合态取舍：未全开 → 显示展开（点击补全展开）；仅全开 → 显示收起。
 * 纠错轮七：挂载只看书签 tab；禁用看**当前展示条数**（无匹配/库空=0 → disabled）。
 */

import { isBookmarkVaultTreeFullyExpanded } from '@/core/memory/bookmark-vault-index'
import type { AppIconName } from '@/ui/icons/icon-paths'

/** 单钮下一动作。 */
export type VaultTreeExpandToggleAction = 'expand' | 'collapse'

export type VaultTreeExpandToggleState = {
  /** 点击后执行的动作 */
  action: VaultTreeExpandToggleAction
  /** 对应 Lucide icon */
  icon: AppIconName
  /** 无文件夹时树状态标 disabled（UI 禁用另看 displayedItemCount） */
  disabled: boolean
}

/**
 * 解析单 icon 状态。
 * - 全开 → collapse / fold_vertical
 * - 全收或混合 → expand / unfold_vertical（混合优先补全展开）
 * - 无文件夹 → disabled（动作仍标 expand；UI 是否禁用另看展示条数）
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

/** 书签 tab 恒挂载树展开钮（摘录/全部不挂）；有查询也不卸 DOM。 */
export function shouldShowVaultTreeExpandToggle(input: { activeFilter: string }): boolean {
  return input.activeFilter === 'bookmark'
}

/**
 * 树展开钮禁用（纠错轮七）：当前展示条数 ≤0（库空或搜索无匹配）。
 * 展示 >0（含搜索展开、有查询且有匹配）→ 可用；搜索态本身不禁用。
 */
export function isVaultTreeExpandToggleDisabled(input: {
  /** 当前书签列表展示条数（listTotal；未就绪按 0） */
  displayedItemCount: number
}): boolean {
  return input.displayedItemCount <= 0
}

/**
 * 浏览组新增/编辑禁用：仅加载中或（编辑）当前列表 0 项。
 * 搜索态本身不禁用。
 */
export function isVaultToolbarBrowseActionDisabled(input: {
  loadStateReady: boolean
  /** 当前 tab 列表展示条数 */
  itemCount: number
  /** true=编辑等需有可选条目；false=新增可在空库点 */
  requireItems: boolean
}): boolean {
  if (!input.loadStateReady) {
    return true
  }
  if (input.requireItems && input.itemCount <= 0) {
    return true
  }
  return false
}

/**
 * 搜索态点树展开：有查询且当前有匹配 → 先清查询回树浏览再展开/收起。
 * （无匹配时钮已 disabled，不会走到点击）
 */
export function shouldClearQueryBeforeTreeExpandToggle(input: {
  hasQuery: boolean
  debouncedQueryActive: boolean
  displayedItemCount: number
}): boolean {
  if (input.displayedItemCount <= 0) {
    return false
  }
  return input.hasQuery || input.debouncedQueryActive
}
