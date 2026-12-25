import {
  BOOKMARK_VAULT_ROW_GAP_PX,
  BOOKMARK_VAULT_ROW_HEIGHT
} from '@/core/memory/bookmark-vault-index'
import {
  buildStrideRowMetrics,
  type BookmarkVaultRowMetrics
} from '@/core/memory/bookmark-vault-virtual-list'

/**
 * 摘录正式标题 + 正文双行内容高（px）。
 * 算式：卡片开销 26（padding --space-sm×2=24 + border 2）
 *   + 标题行 14×1.4=19.6 + 正文行 14×1.4=19.6
 *   + 卡内 gap 8 + 页脚 12×1.4=16.8
 *   + 正文升阶（2 行 relaxed）≈ 108。
 * 单行主标识仍用 `BOOKMARK_VAULT_ROW_HEIGHT`（71）。
 */
export const EXCERPT_VAULT_TITLED_ROW_HEIGHT = 114

/** 虚拟行输入：仅需 kind + title 判定双行形态。 */
export interface ExcerptVaultRowHeightInput {
  kind: string
  title: string
}

/**
 * 摘录一律双行几何（正式标题有无只填充，不改 stride）。
 * 禁：title 异步到达才加 --titled → 邻行下推 CLS（探针 seq565）。
 * 书签仍单行。
 */
export function excerptVaultRowUsesTitledHeight(row: ExcerptVaultRowHeightInput): boolean {
  return row.kind === 'text_excerpt'
}

/** 内容高（不含行间距）。 */
export function getExcerptVaultRowContentHeight(hasFormalTitle: boolean): number {
  return hasFormalTitle ? EXCERPT_VAULT_TITLED_ROW_HEIGHT : BOOKMARK_VAULT_ROW_HEIGHT
}

/**
 * 摘录卡片虚拟行 stride。
 * 单行 = 71+8；双行（正式标题+正文）= 90+8。
 */
export function getExcerptVaultRowStride(hasFormalTitle = false): number {
  return getExcerptVaultRowContentHeight(hasFormalTitle) + BOOKMARK_VAULT_ROW_GAP_PX
}

/** 按行形态取 stride（书签恒单行）。 */
export function getExcerptVaultRowStrideForRow(row: ExcerptVaultRowHeightInput): number {
  return getExcerptVaultRowStride(excerptVaultRowUsesTitledHeight(row))
}

/** 摘录列表行 metrics（按行双/单形态分别算 stride）。 */
export function buildExcerptVaultRowMetrics(
  rows: readonly ExcerptVaultRowHeightInput[]
): BookmarkVaultRowMetrics {
  return buildStrideRowMetrics(rows.length, index =>
    getExcerptVaultRowStrideForRow(rows[index] ?? { kind: 'text_excerpt', title: '' })
  )
}
