/**
 * Detail 壳几何 / CLS 契约：文档 gutter、摘录 loading 不猜正文高、页头二级行定高。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const vue = readFileSync(resolve(import.meta.dirname, 'Detail.vue'), 'utf8')
const noteVue = readFileSync(resolve(import.meta.dirname, 'DetailNoteTimeline.vue'), 'utf8')
const appEmptyStateVue = readFileSync(
  resolve(import.meta.dirname, '../../ui/AppEmptyState.vue'),
  'utf8'
)
const brandCss = readFileSync(
  resolve(import.meta.dirname, '../../../../packages/design-tokens/css/brand.css'),
  'utf8'
)
const imgCss = readFileSync(
  resolve(import.meta.dirname, 'excerpt-markdown/excerpt-markdown.css'),
  'utf8'
)

function readCssTokenNumber(css: string, name: string): number {
  const match = css.match(new RegExp(`${name}:\\s*([0-9.]+)(?:px)?\\s*;`))
  expect(match?.[1], `缺少 token ${name}`).toBeTruthy()
  return Number(match![1])
}

function extractCssBlock(source: string, selectorPattern: RegExp): string {
  const match = source.match(selectorPattern)
  expect(match?.[0], `缺少样式块 ${selectorPattern}`).toBeTruthy()
  return match![0]
}

describe('Detail 壳几何 · CLS（detail-shell）', () => {
  it('文档滚动首帧预留双侧 scrollbar-gutter；壳仍自然滚动不锁 overflow', () => {
    expect(vue).toMatch(/:global\(html\)\s*\{[\s\S]*?scrollbar-gutter:\s*stable\s+both-edges/)
    const shell = vue.match(/\.detail-shell \{[^}]+\}/)?.[0] ?? ''
    expect(shell).toContain('min-height: 100vh')
    expect(shell).not.toContain('overflow: hidden')
    expect(shell).toMatch(/max-width:\s*960px/)
    expect(shell).toMatch(/margin:\s*0\s+auto/)
  })

  it('摘录 loading：页头标题/二级行占位；不挂猜高正文槽或常驻 Markdown 工具栏假壳', () => {
    expect(vue).toMatch(/showExcerptPageHeader/)
    expect(vue).toMatch(/detail-header-meta--slot/)
    expect(vue).toMatch(
      /viewState === 'loading'[\s\S]*?detail-header-meta--slot[\s\S]*?detail-value-slot--time/
    )
    // 红绿：写回 88px 体 / loading 摘录 article 假工具栏 → 红
    expect(vue).not.toContain('detail-value-slot--body')
    expect(vue).not.toMatch(/height:\s*88px/)
    const loadingBlock = vue.match(
      /viewState === 'loading'[\s\S]*?(?=<AppEmptyState|viewState === 'missing_id')/
    )?.[0]
    expect(loadingBlock).toBeTruthy()
    expect(loadingBlock).toContain("detailSkeletonKind === 'bookmark'")
    // 摘录 loading 不再挂假 article；工具栏仅 ready + Markdown
    expect(loadingBlock).not.toContain('detail-excerpt-toolbar')
  })

  it('页头标题行 / 二级行 min-height；阅读栏 720 居中', () => {
    expect(vue).toMatch(/\.detail-header-title-row\s*\{[\s\S]*?min-height:\s*40px/)
    expect(vue).toMatch(
      /\.detail-header-meta\s*\{[\s\S]*?min-height:\s*calc\(\s*var\(--text-meta\)/
    )
    expect(vue).toMatch(/\.detail-reading\s*\{[\s\S]*?max-width:\s*720px/)
    expect(vue).toMatch(/\.detail-reading\s*\{[\s\S]*?margin:\s*0\s+auto/)
  })

  it('附注：新增钮 loading 禁用恒在；loading 保骨架下限；空状态内容定高且锁高度上限', () => {
    expect(noteVue).toMatch(/class="detail-note-head-actions"/)
    expect(noteVue).toMatch(/:disabled="loading \|\| Boolean\(loadError\)"/)
    expect(noteVue).toMatch(/--detail-note-pending-list-min:\s*calc\(/)
    expect(noteVue).toMatch(
      /\.detail-note-loading\s*\{[\s\S]*?min-height:\s*var\(--detail-note-pending-list-min\)/
    )

    // 批注空状态：禁止复用三条骨架下限或大面积定高/撑满，仅按标题行 + 一句空文案内容定高
    const noteBlock = extractCssBlock(noteVue, /\.detail-note\s*\{[^}]+\}/)
    const noteHeadBlock = extractCssBlock(noteVue, /\.detail-note-head\s*\{[^}]+\}/)
    const noteEmptyBlock = extractCssBlock(noteVue, /\.detail-note-empty\s*\{[^}]+\}/)

    expect(noteBlock).toMatch(/min-height:\s*0\b/)
    expect(noteBlock).toMatch(/padding:\s*var\(--space-md\)/)
    expect(noteBlock).toMatch(/gap:\s*var\(--space-md\)/)
    expect(noteBlock).toMatch(/max-height:\s*var\(--detail-note-cap,\s*100vh\)/)
    expect(noteBlock).not.toMatch(/(?<!min-|max-)height:/)
    expect(noteBlock).not.toMatch(/\bflex:\s*1\b/)

    expect(noteHeadBlock).toMatch(/min-height:\s*40px/)

    expect(noteEmptyBlock).toMatch(/min-height:\s*0\b/)
    expect(noteEmptyBlock).toMatch(/padding:\s*0\b/)
    expect(noteEmptyBlock).not.toContain('--detail-note-pending-list-min')
    expect(noteEmptyBlock).not.toMatch(/(?<!min-|max-|line-)height:/)
    expect(noteEmptyBlock).not.toMatch(/\d+(?:\.\d+)?vh\b/)
    expect(noteEmptyBlock).not.toMatch(/\bflex(?:-grow)?\s*:\s*1\b/)

    // 空状态高度上限锁：由 brand.css 真值 token 核算（padding×2 + 标题行 40 + gap + 空文案）
    const spaceMd = readCssTokenNumber(brandCss, '--space-md')
    const textMeta = readCssTokenNumber(brandCss, '--text-meta')
    const leadingRelaxed = readCssTokenNumber(brandCss, '--leading-relaxed')
    const headMinPx = Number(noteHeadBlock.match(/min-height:\s*(\d+)px/)?.[1] ?? 0)
    const singleLineEmptyTextPx = textMeta * leadingRelaxed
    const singleLineEmptySectionPx = spaceMd * 2 + headMinPx + spaceMd + singleLineEmptyTextPx
    const twoLineEmptySectionPx = singleLineEmptySectionPx + singleLineEmptyTextPx

    expect(singleLineEmptyTextPx).toBeLessThanOrEqual(24)
    expect(singleLineEmptySectionPx).toBeLessThanOrEqual(128)
    expect(twoLineEmptySectionPx).toBeLessThanOrEqual(148)
  })

  it('详情页其他空状态同标准：内容定高，无大面积定高/撑满，缺省项零占位', () => {
    // 1. 批注加载失败态：内容定高，无定高/撑满
    const noteErrorBlock = extractCssBlock(noteVue, /\.detail-note-error\s*\{[^}]+\}/)
    expect(noteErrorBlock).not.toMatch(/(?:min-)?height:/)
    expect(noteErrorBlock).not.toMatch(/\d+(?:\.\d+)?vh\b/)
    expect(noteErrorBlock).not.toMatch(/\bflex(?:-grow)?\s*:\s*1\b/)

    // 2. 详情页四类异常空态均走 AppEmptyState；壳不 flex 拉伸，空态组件自身无定高/vh 撑满
    for (const state of ['missing_id', 'not_found', 'error', 'wrong_type'] as const) {
      expect(vue).toMatch(new RegExp(`<AppEmptyState[\\s\\S]*?viewState === '${state}'`))
    }
    const shellBlock = extractCssBlock(vue, /\.detail-shell\s*\{[^}]+\}/)
    const readingBlock = extractCssBlock(vue, /\.detail-reading\s*\{[^}]+\}/)
    expect(shellBlock).not.toMatch(/display:\s*flex/)
    expect(readingBlock).not.toMatch(/display:\s*flex/)
    expect(vue).not.toMatch(/\.app-empty-state\s*\{[^}]*(?:min-)?height:/)

    const appEmptyBlock = extractCssBlock(appEmptyStateVue, /\.app-empty-state\s*\{[^}]+\}/)
    expect(appEmptyBlock).toMatch(/flex-shrink:\s*0/)
    expect(appEmptyBlock).not.toMatch(/(?:min-)?height:/)
    expect(appEmptyBlock).not.toMatch(/\d+(?:\.\d+)?vh\b/)
    expect(appEmptyBlock).not.toMatch(/\bflex(?:-grow)?\s*:\s*1\b/)
    // AppEmptyState 上下留白走 --space-2xl（48×2=96px），不撑满视口
    const space2xl = readCssTokenNumber(brandCss, '--space-2xl')
    expect(space2xl * 2).toBeLessThanOrEqual(96)

    // 3. 详情页缺省字段零占位 + 书签单行附注槽与空文案同高上限
    expect(vue).toMatch(/v-if="excerptTags\.length > 0"[\s\S]*?class="detail-tags"/)
    expect(vue).toMatch(/v-if="excerpt\.payload\.contextBefore"/)
    expect(vue).toMatch(/v-if="excerpt\.payload\.contextAfter"/)
    expect(vue).toMatch(/v-if="showOpenSource"[\s\S]*?class="detail-locate-source"/)
    expect(vue).toMatch(/v-if="bookmarkOpenTraceLabel"/)
    expect(vue).not.toMatch(/\.detail-bookmark-index-only\s*\{[^}]*(?:min-)?height:/)
    const bookmarkNoteSlot = extractCssBlock(vue, /\.detail-value-slot--note\s*\{[^}]+\}/)
    expect(bookmarkNoteSlot).toMatch(
      /min-height:\s*calc\(\s*var\(--text-meta\)\s*\*\s*var\(--leading-relaxed\)\s*\)/
    )
  })

  it('摘录远程块图：帧默认 aspect-ratio 16/9；禁 loaded 塌 min-height', () => {
    expect(imgCss).toMatch(/\.ex-md-remote-img__frame\s*\{[\s\S]*?aspect-ratio:\s*16\s*\/\s*9/)
    expect(imgCss).not.toMatch(/\.ex-md-remote-img__frame--loaded\s*\{[^}]*min-height:\s*0/)
  })
})
