import {
  BOOKMARK_VAULT_ROW_GAP_PX,
  BOOKMARK_VAULT_ROW_HEIGHT
} from '@/core/memory/bookmark-vault-index'
import {
  buildStrideRowMetrics,
  type BookmarkVaultRowMetrics
} from '@/core/memory/bookmark-vault-virtual-list'

/**
 * 摘录卡片虚拟行 stride（统一行高）。
 * 内容高 = BOOKMARK_VAULT_ROW_HEIGHT（71）；stride = 内容高 + BOOKMARK_VAULT_ROW_GAP_PX（8）。
 */
export function getExcerptVaultRowStride(): number {
  return BOOKMARK_VAULT_ROW_HEIGHT + BOOKMARK_VAULT_ROW_GAP_PX
}

/** 摘录列表行 metrics（全行统一 stride）。 */
export function buildExcerptVaultRowMetrics(rowCount: number): BookmarkVaultRowMetrics {
  const stride = getExcerptVaultRowStride()
  return buildStrideRowMetrics(rowCount, () => stride)
}
