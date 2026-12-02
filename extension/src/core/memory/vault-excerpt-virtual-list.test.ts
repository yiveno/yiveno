import { describe, expect, it } from 'vitest'

import {
  BOOKMARK_VAULT_ROW_GAP_PX,
  BOOKMARK_VAULT_ROW_HEIGHT,
  BOOKMARK_VAULT_ROW_HEIGHT_WITH_NOTE
} from '@/core/memory/bookmark-vault-index'
import {
  buildExcerptVaultRowMetrics,
  getExcerptVaultRowStride
} from '@/core/memory/vault-excerpt-virtual-list'
import { resolveBookmarkVaultVisibleSlice } from '@/core/memory/bookmark-vault-virtual-list'

/** 与 vault-item-card-content.css / AppVaultItemCard 排版对齐的内容高上限（px） */
function clampCeilingContentHeight(hasNote: boolean): number {
  const cardChrome = 26 // padding 24 + border 2
  const titleOrExcerptLine = 15 * 1.35
  const noteLine = 13 * 1.45
  const footer = 18
  const gap = BOOKMARK_VAULT_ROW_GAP_PX
  const firstRowMin = 40 // AppIconButton 40×40 覆盖层
  const excerptBlock = Math.max(titleOrExcerptLine * 2, firstRowMin)
  if (!hasNote) {
    return cardChrome + excerptBlock + gap + footer
  }
  return cardChrome + excerptBlock + gap + noteLine * 2 + gap + footer
}

describe('vault-excerpt-virtual-list', () => {
  it('无附注与有附注 stride 不同', () => {
    expect(getExcerptVaultRowStride(false)).toBeLessThan(getExcerptVaultRowStride(true))
  })

  it('混合附注行可切片渲染窗口', () => {
    const flags = Array.from({ length: 40 }, (_, index) => index % 3 === 0)
    const metrics = buildExcerptVaultRowMetrics(flags)
    const slice = resolveBookmarkVaultVisibleSlice(metrics, flags.length, 200, 480, 4)
    expect(slice.end - slice.start).toBeLessThan(flags.length)
    expect(slice.end - slice.start).toBeGreaterThan(0)
  })

  it('行高定额 ≥ clamp 上限内容高', () => {
    expect(BOOKMARK_VAULT_ROW_HEIGHT).toBeGreaterThanOrEqual(
      Math.ceil(clampCeilingContentHeight(false))
    )
    expect(BOOKMARK_VAULT_ROW_HEIGHT_WITH_NOTE).toBeGreaterThanOrEqual(
      Math.ceil(clampCeilingContentHeight(true))
    )
    expect(getExcerptVaultRowStride(false)).toBe(
      BOOKMARK_VAULT_ROW_HEIGHT + BOOKMARK_VAULT_ROW_GAP_PX
    )
    expect(getExcerptVaultRowStride(true)).toBe(
      BOOKMARK_VAULT_ROW_HEIGHT_WITH_NOTE + BOOKMARK_VAULT_ROW_GAP_PX
    )
  })
})
