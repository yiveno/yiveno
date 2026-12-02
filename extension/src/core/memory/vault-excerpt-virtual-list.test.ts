import { describe, expect, it } from 'vitest'

import {
  BOOKMARK_VAULT_ROW_GAP_PX,
  BOOKMARK_VAULT_ROW_HEIGHT
} from '@/core/memory/bookmark-vault-index'
import {
  buildExcerptVaultRowMetrics,
  getExcerptVaultRowStride
} from '@/core/memory/vault-excerpt-virtual-list'
import { resolveBookmarkVaultVisibleSlice } from '@/core/memory/bookmark-vault-virtual-list'

/** 与 vault-item-card-content.css / AppVaultItemCard 排版对齐的内容高上限（px） */
function clampCeilingContentHeight(): number {
  const cardChrome = 26 // padding --space-sm×2=24 + border 2
  const titleOrExcerptLine = 14 * 1.4 // --text-body × --leading-snug
  const footer = 12 * 1.4 // --text-caption × --leading-snug
  const gap = BOOKMARK_VAULT_ROW_GAP_PX
  const firstRowMin = 40 // AppIconButton 40×40 覆盖层
  const excerptBlock = Math.max(titleOrExcerptLine * 2, firstRowMin)
  return cardChrome + excerptBlock + gap + footer
}

describe('vault-excerpt-virtual-list', () => {
  it('统一 stride = 基础行高 + gap', () => {
    expect(getExcerptVaultRowStride()).toBe(BOOKMARK_VAULT_ROW_HEIGHT + BOOKMARK_VAULT_ROW_GAP_PX)
  })

  it('混合行可切片渲染窗口', () => {
    const rowCount = 40
    const metrics = buildExcerptVaultRowMetrics(rowCount)
    const slice = resolveBookmarkVaultVisibleSlice(metrics, rowCount, 200, 480, 4)
    expect(slice.end - slice.start).toBeLessThan(rowCount)
    expect(slice.end - slice.start).toBeGreaterThan(0)
  })

  it('行高定额 ≥ clamp 上限内容高', () => {
    expect(BOOKMARK_VAULT_ROW_HEIGHT).toBeGreaterThanOrEqual(Math.ceil(clampCeilingContentHeight()))
    expect(getExcerptVaultRowStride()).toBe(BOOKMARK_VAULT_ROW_HEIGHT + BOOKMARK_VAULT_ROW_GAP_PX)
  })
})
