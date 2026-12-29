import {
  BOOKMARK_VAULT_ROW_GAP_PX,
  BOOKMARK_VAULT_ROW_HEIGHT
} from '@/core/memory/bookmark-vault-index'
import {
  buildStrideRowMetrics,
  type BookmarkVaultRowMetrics
} from '@/core/memory/bookmark-vault-virtual-list'

/**
 * 摘录暖纸卡未实测前的虚拟滚动初始估高与骨架/尾槽参考高（px）。
 * 真实 Highlight 卡片由内容定高，不强制固定高度；书签卡仍固定 `BOOKMARK_VAULT_ROW_HEIGHT`（96）。
 */
export const EXCERPT_VAULT_TITLED_ROW_HEIGHT = 100

/** 虚拟行输入：支持可选 id 查实测行高。 */
export interface ExcerptVaultRowHeightInput {
  id?: string | undefined
  kind: string
  title: string
}

/**
 * 摘录是否走 Highlight 暖纸卡形态（书签恒走固定文档卡）。
 */
export function excerptVaultRowUsesTitledHeight(row: ExcerptVaultRowHeightInput): boolean {
  return row.kind === 'text_excerpt'
}

/** 未实测时的参考内容高（不含行间距）。 */
export function getExcerptVaultRowContentHeight(isHighlight: boolean): number {
  return isHighlight ? EXCERPT_VAULT_TITLED_ROW_HEIGHT : BOOKMARK_VAULT_ROW_HEIGHT
}

/**
 * 未实测时的参考 stride（内容估高 + 行间距）。
 */
export function getExcerptVaultRowStride(isHighlight = false): number {
  return getExcerptVaultRowContentHeight(isHighlight) + BOOKMARK_VAULT_ROW_GAP_PX
}

/** 按行形态取参考 stride（有实测值时优先用实测 stride；书签恒定高）。 */
export function getExcerptVaultRowStrideForRow(
  row: ExcerptVaultRowHeightInput,
  measuredRowStrides?: ReadonlyMap<string, number>
): number {
  if (row.kind === 'text_excerpt' && row.id && measuredRowStrides) {
    const measured = measuredRowStrides.get(row.id)
    if (measured !== undefined && measured > 0) {
      return measured
    }
  }
  return getExcerptVaultRowStride(excerptVaultRowUsesTitledHeight(row))
}

/** 摘录列表行 metrics（书签定高、摘录优先使用实测内容高度）。 */
export function buildExcerptVaultRowMetrics(
  rows: readonly ExcerptVaultRowHeightInput[],
  measuredRowStrides?: ReadonlyMap<string, number>
): BookmarkVaultRowMetrics {
  return buildStrideRowMetrics(rows.length, index =>
    getExcerptVaultRowStrideForRow(
      rows[index] ?? { kind: 'text_excerpt', title: '' },
      measuredRowStrides
    )
  )
}
