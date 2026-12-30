import { describe, expect, it } from 'vitest'

import {
  BOOKMARK_VAULT_ROW_GAP_PX,
  BOOKMARK_VAULT_ROW_HEIGHT
} from '@/core/memory/bookmark-vault-index'
import {
  buildExcerptVaultRowMetrics,
  EXCERPT_VAULT_TITLED_ROW_HEIGHT,
  excerptVaultRowContentFingerprint,
  excerptVaultRowUsesTitledHeight,
  getExcerptVaultRowContentHeight,
  getExcerptVaultRowStride,
  getExcerptVaultRowStrideForRow,
  shouldAcceptExcerptMeasuredStride
} from '@/core/memory/vault-excerpt-virtual-list'
import { resolveBookmarkVaultVisibleSlice } from '@/core/memory/bookmark-vault-virtual-list'

/** 与 vault-item-card-content.css / AppVaultItemCard 排版对齐的单行内容高上限（px） */
function clampCeilingSingleContentHeight(): number {
  const cardChrome = 26 // padding --space-sm×2=24 + border 2
  const titleOrExcerptLine = 14 * 1.4 // --text-body × --leading-snug（单行）
  const footer = 12 * 1.4 // --text-caption × --leading-snug
  const gap = BOOKMARK_VAULT_ROW_GAP_PX
  return cardChrome + titleOrExcerptLine + gap + footer
}

/** 正式标题 + 正文双行内容高上限（px） */
function clampCeilingTitledContentHeight(): number {
  const cardChrome = 26
  const titleLine = 14 * 1.4
  const bodyLine = 14 * 1.4
  const footer = 12 * 1.4
  const gap = BOOKMARK_VAULT_ROW_GAP_PX
  return cardChrome + titleLine + bodyLine + gap + footer
}

describe('vault-excerpt-virtual-list', () => {
  it('单行 stride = 基础行高 + gap；双行 stride = 双行内容高 + gap', () => {
    expect(getExcerptVaultRowStride(false)).toBe(
      BOOKMARK_VAULT_ROW_HEIGHT + BOOKMARK_VAULT_ROW_GAP_PX
    )
    expect(getExcerptVaultRowStride(true)).toBe(
      EXCERPT_VAULT_TITLED_ROW_HEIGHT + BOOKMARK_VAULT_ROW_GAP_PX
    )
  })

  it('text_excerpt 一律双行高（有无 title）；书签单行', () => {
    expect(excerptVaultRowUsesTitledHeight({ kind: 'text_excerpt', title: 'Formal' })).toBe(true)
    expect(excerptVaultRowUsesTitledHeight({ kind: 'text_excerpt', title: '' })).toBe(true)
    expect(excerptVaultRowUsesTitledHeight({ kind: 'text_excerpt', title: '  ' })).toBe(true)
    expect(excerptVaultRowUsesTitledHeight({ kind: 'bookmark', title: 'Bookmark' })).toBe(false)
  })

  it('混合行：无实测值用参考估高；有实测 stride 优先用实测高度；书签恒定高', () => {
    const rows = [
      { id: 'h1', kind: 'text_excerpt', title: '' },
      { id: 'h2', kind: 'text_excerpt', title: 'LLM title' },
      { id: 'b1', kind: 'bookmark', title: 'BM' },
      { id: 'h3', kind: 'text_excerpt', title: 'User title' }
    ]
    const measured = new Map<string, number>([
      ['h1', 73],
      ['h2', 158],
      ['b1', 999] // 书签忽略实测，恒定高
    ])
    const metrics = buildExcerptVaultRowMetrics(rows, measured)
    expect(metrics.heights[0]).toBe(73)
    expect(metrics.heights[1]).toBe(158)
    expect(metrics.heights[2]).toBe(getExcerptVaultRowStride(false))
    expect(metrics.heights[3]).toBe(getExcerptVaultRowStride(true))
    expect(metrics.totalHeight).toBe(
      73 + 158 + getExcerptVaultRowStride(false) + getExcerptVaultRowStride(true)
    )
    const slice = resolveBookmarkVaultVisibleSlice(metrics, rows.length, 0, 200, 1)
    expect(slice.end - slice.start).toBeGreaterThan(0)
    expect(slice.end - slice.start).toBeLessThanOrEqual(rows.length)
  })

  it('行高定额 ≥ clamp 上限内容高（单行 / 双行）', () => {
    expect(BOOKMARK_VAULT_ROW_HEIGHT).toBeGreaterThanOrEqual(
      Math.ceil(clampCeilingSingleContentHeight())
    )
    expect(EXCERPT_VAULT_TITLED_ROW_HEIGHT).toBeGreaterThanOrEqual(
      Math.ceil(clampCeilingTitledContentHeight())
    )
    expect(getExcerptVaultRowContentHeight(false)).toBe(BOOKMARK_VAULT_ROW_HEIGHT)
    expect(getExcerptVaultRowContentHeight(true)).toBe(EXCERPT_VAULT_TITLED_ROW_HEIGHT)
    expect(getExcerptVaultRowStrideForRow({ kind: 'text_excerpt', title: 'x' })).toBe(
      getExcerptVaultRowStride(true)
    )
  })

  it('实测 stride：拒 <1px 抖动与估高回落，断选中重绘反馈环', () => {
    const floor = getExcerptVaultRowStride(true)
    expect(shouldAcceptExcerptMeasuredStride(undefined, 160)).toBe(true)
    expect(shouldAcceptExcerptMeasuredStride(160, 160)).toBe(false)
    expect(shouldAcceptExcerptMeasuredStride(160, 160.4)).toBe(false)
    expect(shouldAcceptExcerptMeasuredStride(160, floor)).toBe(false)
    expect(shouldAcceptExcerptMeasuredStride(160, 172)).toBe(true)
    expect(shouldAcceptExcerptMeasuredStride(undefined, 0)).toBe(false)
  })

  it('内容指纹忽略选中；正文/批注变才变', () => {
    const base = {
      id: 'h1',
      excerpt: 'body',
      title: 'T',
      note: 'n',
      latestNote: 'n',
      noteCount: 1
    }
    expect(excerptVaultRowContentFingerprint(base)).toBe(
      excerptVaultRowContentFingerprint({ ...base })
    )
    expect(excerptVaultRowContentFingerprint(base)).not.toBe(
      excerptVaultRowContentFingerprint({ ...base, excerpt: 'other' })
    )
    expect(excerptVaultRowContentFingerprint(base)).not.toBe(
      excerptVaultRowContentFingerprint({ ...base, latestNote: 'n2' })
    )
  })
})
