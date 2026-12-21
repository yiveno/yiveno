/**
 * Detail 壳几何 / CLS 契约：文档 gutter、摘录 loading 不猜正文高、页头二级行定高。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const vue = readFileSync(resolve(import.meta.dirname, 'Detail.vue'), 'utf8')
const noteVue = readFileSync(resolve(import.meta.dirname, 'DetailNoteTimeline.vue'), 'utf8')
const imgCss = readFileSync(
  resolve(import.meta.dirname, 'excerpt-markdown/excerpt-markdown.css'),
  'utf8'
)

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

  it('附注：新增钮 loading 禁用恒在；empty/loading 同 pending 下限', () => {
    expect(noteVue).toMatch(/class="detail-note-head-actions"/)
    expect(noteVue).toMatch(/:disabled="loading \|\| Boolean\(loadError\)"/)
    expect(noteVue).toMatch(/--detail-note-pending-list-min:\s*calc\(/)
    expect(noteVue).toMatch(
      /\.detail-note-loading\s*\{[\s\S]*?min-height:\s*var\(--detail-note-pending-list-min\)/
    )
    expect(noteVue).toMatch(
      /\.detail-note-empty\s*\{[\s\S]*?min-height:\s*var\(--detail-note-pending-list-min\)/
    )
  })

  it('摘录远程块图：帧默认 aspect-ratio 16/9；禁 loaded 塌 min-height', () => {
    expect(imgCss).toMatch(/\.ex-md-remote-img__frame\s*\{[\s\S]*?aspect-ratio:\s*16\s*\/\s*9/)
    expect(imgCss).not.toMatch(/\.ex-md-remote-img__frame--loaded\s*\{[^}]*min-height:\s*0/)
  })
})
