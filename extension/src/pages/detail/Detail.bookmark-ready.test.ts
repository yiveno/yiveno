/**
 * Detail 书签 ready 契约：渲染块、进页不记 open、点开原页才记、附注共用。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const vue = readFileSync(resolve(import.meta.dirname, 'Detail.vue'), 'utf8')

describe('Detail 书签 ready 契约', () => {
  it('loadDetail：bookmark 置 ready 且不 recordMemoryOpen；摘录仍记', () => {
    expect(vue).toMatch(/response\.item\.type === 'bookmark'[\s\S]*?viewState\.value = 'ready'/)
    // 书签分支不得紧跟 recordMemoryOpen
    expect(vue).toMatch(
      /type === 'bookmark'[\s\S]*?viewState\.value = 'ready'[\s\S]*?} else if \(response\.item\.type === 'text_excerpt'\)/
    )
    expect(vue).toMatch(
      /type === 'text_excerpt'[\s\S]*?recordMemoryOpen\(\{ id: response\.item\.id \}/
    )
  })

  it('书签 ready：标题/类型/域名/时间/索引明示/附注/打开原页；无删除', () => {
    expect(vue).toMatch(/viewState === 'ready' && bookmark/)
    expect(vue).toContain("t('type_label_bookmark')")
    expect(vue).toContain("t('detail_bookmark_index_only')")
    expect(vue).toContain("t('detail_open_bookmark')")
    expect(vue).toContain('openBookmarkOriginal')
    // 书签 ready 块内不得出现删除钮
    const bookmarkBlock = vue.match(
      /v-else-if="viewState === 'ready' && bookmark"[\s\S]*?(?=<article v-else-if="viewState === 'ready' && excerpt"|<\/template>)/
    )
    expect(bookmarkBlock?.[0]).toBeTruthy()
    expect(bookmarkBlock?.[0]).not.toMatch(/detail-delete|handleDelete|detail_delete/)
    expect(bookmarkBlock?.[0]).not.toMatch(/detail_copy_original|excerptViewMode/)
  })

  it('附注绑当前 item（摘录与书签共用 DetailNoteTimeline）', () => {
    expect(vue).toContain('DetailNoteTimeline')
    expect(vue).toMatch(/:memory-item-id="bookmark\.id"/)
    expect(vue).toMatch(/:memory-item-id="excerpt\.id"/)
    expect(vue).toMatch(/:context-title="bookmark\.payload\.title"/)
    expect(vue).toMatch(/:context-title="excerptHeaderTitle \|\| excerpt\.payload\.pageTitle"/)
  })

  it('详情壳页面可滚；不锁死 overflow/height；禁 vh 减法', () => {
    const shell = vue.match(/\.detail-shell \{[^}]+\}/)?.[0] ?? ''
    const reading = vue.match(/\.detail-reading \{[^}]+\}/)?.[0] ?? ''
    const article = vue.match(/\.detail-article \{[^}]+\}/)?.[0] ?? ''
    expect(shell).toContain('min-height: 100vh')
    expect(shell).not.toMatch(/(?<!min-)height:\s*100vh/)
    expect(shell).not.toContain('overflow: hidden')
    expect(reading).not.toContain('overflow: hidden')
    expect(article).not.toContain('overflow: hidden')
    expect(vue).toContain('页面自然滚动')
    expect(vue).not.toMatch(/height:\s*calc\(\s*100vh/)
    expect(vue).not.toMatch(/min-height:\s*calc\(\s*100vh/)
  })

  it('摘录底栏：无原文不占位；actions 不叠 margin 加大附注下空白', () => {
    expect(vue).toMatch(/v-if="showOpenSource"[\s\S]*?class="detail-actions"/)
    const actions = vue.match(/\.detail-actions \{[^}]+\}/)?.[0] ?? ''
    expect(actions).toContain('margin-top: 0')
    expect(actions).not.toMatch(/margin-top:\s*var\(--space-2xs\)/)
  })

  it('打开原页：先 recordMemoryOpen 再开标签', () => {
    expect(vue).toMatch(
      /function openBookmarkOriginal[\s\S]*?recordMemoryOpen\(\{ id: current\.id \}[\s\S]*?window\.open/
    )
  })

  it('骨架 bookmark 壳镜像 ready：索引明示槽 + 附注区 + 主按钮', () => {
    expect(vue).toMatch(
      /detailSkeletonKind === 'bookmark'[\s\S]*?detail_bookmark_index_only[\s\S]*?detail-note[\s\S]*?detail_open_bookmark/
    )
    expect(vue).toMatch(
      /detailSkeletonKind === 'bookmark'[\s\S]*?detail_note_add_aria[\s\S]*?disabled/
    )
  })

  it('行为痕迹进 detail-meta；无独立槽行、无 --slot', () => {
    expect(vue).not.toContain('detail-bookmark-open-trace--slot')
    // ready：痕迹在 detail-meta 内与类型/域名/时间同行
    expect(vue).toMatch(
      /viewState === 'ready' && bookmark[\s\S]*?class="detail-meta"[\s\S]*?v-if="bookmarkOpenTraceLabel"[\s\S]*?detail-bookmark-open-trace/
    )
    // 骨架块（止于下一 article）：无痕迹槽；附注后直接 actions
    const skeletonBlock = vue.match(
      /detailSkeletonKind === 'bookmark'[\s\S]*?(?=<article v-else)/
    )?.[0]
    expect(skeletonBlock).toBeTruthy()
    expect(skeletonBlock).not.toContain('detail-bookmark-open-trace')
    expect(skeletonBlock).toMatch(/detail-note[\s\S]*?<\/section>\s*<div class="detail-actions"/)
  })
})
