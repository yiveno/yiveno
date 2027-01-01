/**
 * 详情标题刻度导航契约：触发条件 / 几何避让 / 保真 / 零 CLS / 悬停刻度交互。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  HEADING_SCALE_INSET_BOTTOM_PX,
  HEADING_SCALE_MIN_COUNT,
  HEADING_SCALE_MIN_WIDTH_PX
} from '@/pages/detail/heading-scale/heading-scale'
import {
  HEADING_SCALE_LABEL_ENTER_MS,
  HEADING_SCALE_LABEL_LEAVE_MS,
  HEADING_SCALE_LANDING_FLASH_MS,
  HEADING_SCALE_SCROLL_MAX_MS,
  HEADING_SCALE_TICK_HOVER_MS
} from '@/pages/detail/heading-scale/heading-scale-motion'

const detailVue = readFileSync(resolve(import.meta.dirname, '../Detail.vue'), 'utf8')
const navVue = readFileSync(resolve(import.meta.dirname, 'DetailHeadingScaleNav.vue'), 'utf8')
const blocksVue = readFileSync(
  resolve(import.meta.dirname, '../excerpt-markdown/ExcerptMarkdownBlocks.vue'),
  'utf8'
)
const mdCss = readFileSync(
  resolve(import.meta.dirname, '../excerpt-markdown/excerpt-markdown.css'),
  'utf8'
)
const scaleTs = readFileSync(resolve(import.meta.dirname, 'heading-scale.ts'), 'utf8')
const motionTs = readFileSync(resolve(import.meta.dirname, 'heading-scale-motion.ts'), 'utf8')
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
    const bookmarkBlock = detailVue.match(
      /detail-article--bookmark[\s\S]*?(?=detail-article--excerpt|DetailShredderRitual)/
    )?.[0]
    expect(bookmarkBlock ?? '').not.toContain('DetailHeadingScaleNav')
    expect(detailVue).toMatch(/@heading-scale-items="onHeadingScaleItems"/)
  })

  it('几何：底边距≥132 避让 AppScrollJump；与滚动指示器同右缘+shell 宽居中；无外边框', () => {
    expect(scaleTs).toContain(`HEADING_SCALE_INSET_BOTTOM_PX = ${HEADING_SCALE_INSET_BOTTOM_PX}`)
    expect(HEADING_SCALE_INSET_BOTTOM_PX).toBeGreaterThanOrEqual(132)
    expect(navVue).toContain('HEADING_SCALE_INSET_BOTTOM_PX')
    expect(navVue).toMatch(/zIndex:\s*'calc\(var\(--z-base\) \+ 5\)'/)
    expect(navVue).toContain('z-index: var(--z-dropdown)')
    expect(navVue).toContain(`HEADING_SCALE_MIN_WIDTH_PX`)
    expect(HEADING_SCALE_MIN_WIDTH_PX).toBe(900)
    expect(navVue).toContain("right: 'var(--space-md)'")
    expect(navVue).toContain("width: 'var(--scroll-jump-shell-width)'")
    expect(navVue).toMatch(/detail-heading-scale__rail[\s\S]*?border:\s*0/)
    expect(navVue).not.toMatch(/detail-heading-scale__rail[\s\S]*?border:\s*1px solid/)
  })

  it('保真：标题 data-heading-idx；ATX 序列化；detect ≥3 强信号', () => {
    expect(blocksVue).toContain('data-heading-idx')
    expect(serializeTs).toContain("case 'H1'")
    expect(serializeTs).toContain("'#'.repeat(headingLevel)")
    expect(detectTs).toContain('ATX_HEADING_STRONG_MIN')
    expect(detectTs).toContain('countAtxHeadingLines')
  })

  it('交互：shred/deleteReturning 抑制；弹窗收起悬停；inert + releaseFocus', () => {
    expect(detailVue).toContain(':suppressed="shredActive || deleteReturning"')
    expect(detailVue).toContain(':collapse-expanded="deleteConfirmOpen"')
    expect(navVue).toContain(':inert="navInert || undefined"')
    expect(navVue).toContain('releaseFocusFromSubtree')
    expect(navVue).toContain('clearHoverPreview')
  })

  it('零 CLS：不改 detail-reading 宽', () => {
    expect(detailVue).toMatch(/\.detail-reading\s*\{[\s\S]*?max-width:\s*720px/)
    expect(navVue).toContain("position: 'fixed'")
    expect(navVue).not.toMatch(/\.detail-reading/)
  })

  it('悬停刻度：左侧标题 + 仅当前条上下间距拉开 + 加粗；手型指针；无整表展开', () => {
    expect(navVue).toContain('detail-heading-scale__tick-label')
    expect(navVue).toContain('detail-heading-scale__tick--preview')
    expect(navVue).toContain('margin-block: var(--space-xs)')
    expect(navVue).toContain('height: 4px')
    expect(navVue).toContain('background: var(--surface)')
    expect(navVue).toMatch(/\.detail-heading-scale__tick\s*\{[\s\S]*?cursor:\s*pointer/)
    expect(navVue).not.toContain('detail-heading-scale--rail-hot')
    expect(navVue).not.toContain('currentIdx')
    expect(navVue).not.toContain('detail-heading-scale__panel')
    expect(navVue).not.toContain('detail-heading-scale-panel')
  })

  it('动效时长锁：标题进 120 / 出 90 / 刻度 150 / 滚 600 / 落点 800', () => {
    expect(HEADING_SCALE_LABEL_ENTER_MS).toBe(120)
    expect(HEADING_SCALE_LABEL_LEAVE_MS).toBe(90)
    expect(HEADING_SCALE_TICK_HOVER_MS).toBe(150)
    expect(HEADING_SCALE_SCROLL_MAX_MS).toBe(600)
    expect(HEADING_SCALE_LANDING_FLASH_MS).toBe(800)
    expect(motionTs).toContain('HEADING_SCALE_LABEL_ENTER_MS = 120')
    expect(motionTs).toContain('HEADING_SCALE_LABEL_LEAVE_MS = 90')
    expect(motionTs).toContain('HEADING_SCALE_TICK_HOVER_MS = 150')
    expect(motionTs).toContain('HEADING_SCALE_SCROLL_MAX_MS = 600')
    expect(motionTs).toContain('HEADING_SCALE_LANDING_FLASH_MS = 800')
    expect(navVue).toContain('data-label-enter-ms="120"')
    expect(navVue).toContain('data-label-leave-ms="90"')
    expect(navVue).toContain('data-tick-hover-ms="150"')
    expect(navVue).toContain('data-scroll-max-ms="600"')
    expect(navVue).toContain('data-landing-flash-ms="800"')
    expect(mdCss).toContain('ex-md-heading--scale-land')
    expect(mdCss).toContain('--ex-md-heading-scale-land-ms: 800ms')
    expect(mdCss).toMatch(/asset-highlight\)\s*12%/)
  })

  it('直达分支：总开关/RM 关时瞬时滚动且无落点高亮', () => {
    expect(navVue).toContain('interfaceAnimationEnabled')
    expect(navVue).toContain('shouldAnimateHeadingScale')
    expect(navVue).toMatch(/!motionEnabled\.value[\s\S]*?scrollIntoView\(\{\s*behavior:\s*'auto'/)
    expect(navVue).toMatch(/!motionEnabled\.value[\s\S]*?clearLandingFlash/)
  })
})
