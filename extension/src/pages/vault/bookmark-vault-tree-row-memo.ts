import type { BookmarkVaultVisibleRow } from '@/core/memory/bookmark-vault-index'

/** 书签树行 v-memo 上下文（父组件状态，非行内字段）。 */
export type BookmarkVaultRowMemoContext = {
  showDetailExportSelection: boolean
  detailExportSelectionRevision: number
  exportSelected: boolean
  showUnsyncedFlags: boolean
  /** 已提炼徽标详情 href；无则 null。 */
  extractedHref?: string | null
  /** 悬浮详情锚定本行。 */
  hoverFocusActive?: boolean
  /** 搜索高亮词项序列化键；空查询为 ''。 */
  highlightTermsKey?: string
  /** 树 roving tabindex（0|-1）；焦点迁移时须重绘。 */
  treeTabIndex?: 0 | -1
}

/**
 * 书签树行 v-memo 依赖（17 项）。
 * 缺项会导致展开/附注/标题/注意力聚焦/高亮词项/树焦点等变更时行跳过更新。
 */
export function buildBookmarkVaultRowMemoDeps(
  row: BookmarkVaultVisibleRow,
  ctx: BookmarkVaultRowMemoContext
): unknown[] {
  return [
    row.kind,
    row.chromeId,
    row.depth,
    row.title,
    row.url ?? '',
    row.note ?? '',
    row.savedAt ?? '',
    row.expanded ?? false,
    row.kind === 'bookmark' && !row.memoryItemId,
    ctx.showDetailExportSelection,
    ctx.detailExportSelectionRevision,
    ctx.exportSelected,
    ctx.showUnsyncedFlags,
    ctx.extractedHref ?? null,
    ctx.hoverFocusActive === true,
    ctx.highlightTermsKey ?? '',
    ctx.treeTabIndex ?? -1
  ]
}
