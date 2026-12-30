/**
 * 详情标题刻度导航契约：触发条件 / 几何避让 / 保真 / 零 CLS。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  HEADING_SCALE_INSET_BOTTOM_PX,
  HEADING_SCALE_MIN_COUNT,
  HEADING_SCALE_MIN_WIDTH_PX
} from '@/pages/detail/heading-scale/heading-scale'

const detailVue = readFileSync(resolve(import.meta.dirname, '../Detail.vue'), 'utf8')
const navVue = readFileSync(resolve(import.meta.dirname, 'DetailHeadingScaleNav.vue'), 'utf8')
const blocksVue = readFileSync(
  resolve(import.meta.dirname, '../excerpt-markdown/ExcerptMarkdownBlocks.vue'),
  'utf8'
)
const scaleTs = readFileSync(resolve(import.meta.dirname, 'heading-scale.ts'), 'utf8')
const detectTs = readFileSync(
  resolve(import.meta.dirname, '../../../core/excerpt-format/detect-markdown.ts'),
  'utf8'
)
const serializeTs = readFileSync(
  resolve(import.meta.dirname, '../../../core/capture/selection-dom-to-markdown.ts'),
  'utf8'
)

describe('detail-heading-scale 契约', () => {
  it('触发：仅 formatted 且 headings≥3；书签路径不挂', () => {
    expect(scaleTs).toContain(`HEADING_SCALE_MIN_COUNT = ${HEADING_SCALE_MIN_COUNT}`)
    expect(detailVue).toContain('DetailHeadingScaleNav')
    expect(detailVue).toContain('headingScaleItems.length > 0')
    expect(detailVue).toContain('excerptViewMode')
    // 书签 article 分支不得挂刻度
    const bookmarkBlock = detailVue.match(
      /detail-article--bookmark[\s\S]*?(?=detail-article--excerpt|DetailShredderRitual)/
    )?.[0]
    expect(bookmarkBlock ?? '').not.toContain('DetailHeadingScaleNav')
    expect(detailVue).toMatch(/@heading-scale-items="onHeadingScaleItems"/)
  })

  it('几何：底边距≥132 避让 AppScrollJump；z 胶囊 base+5 / 展开 dropdown', () => {
    expect(scaleTs).toContain(`HEADING_SCALE_INSET_BOTTOM_PX = ${HEADING_SCALE_INSET_BOTTOM_PX}`)
    expect(HEADING_SCALE_INSET_BOTTOM_PX).toBeGreaterThanOrEqual(132)
    expect(navVue).toContain('HEADING_SCALE_INSET_BOTTOM_PX')
    expect(navVue).toMatch(/zIndex:\s*'calc\(var\(--z-base\) \+ 5\)'/)
    expect(navVue).toContain('z-index: var(--z-dropdown)')
    expect(navVue).toContain(`HEADING_SCALE_MIN_WIDTH_PX`)
    expect(HEADING_SCALE_MIN_WIDTH_PX).toBe(900)
  })

  it('保真：标题 data-heading-idx；ATX 序列化；detect ≥3 强信号', () => {
    expect(blocksVue).toContain('data-heading-idx')
    expect(serializeTs).toContain("case 'H1'")
    expect(serializeTs).toContain("'#'.repeat(headingLevel)")
    expect(detectTs).toContain('ATX_HEADING_STRONG_MIN')
    expect(detectTs).toContain('countAtxHeadingLines')
  })

  it('交互：shred/deleteReturning 抑制；弹窗收起展开；inert + releaseFocus', () => {
    expect(detailVue).toContain(':suppressed="shredActive || deleteReturning"')
    expect(detailVue).toContain(':collapse-expanded="deleteConfirmOpen"')
    expect(navVue).toContain(':inert="navInert || undefined"')
    expect(navVue).toContain('releaseFocusFromSubtree')
  })

  it('零 CLS：不改 detail-reading 宽', () => {
    expect(detailVue).toMatch(/\.detail-reading\s*\{[\s\S]*?max-width:\s*720px/)
    expect(navVue).toContain("position: 'fixed'")
    expect(navVue).not.toMatch(/\.detail-reading/)
  })
})
