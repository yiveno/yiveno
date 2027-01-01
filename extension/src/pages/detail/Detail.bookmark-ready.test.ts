/**
 * Detail 书签 ready 契约：方案 A 青玉档案骨架 + 主按钮前移、进页不记 open、点开原页才记、附注共用。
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

  it('书签 ready：外置青玉页头（无图 Favicon / 域名 / 时间 / 文件夹路径）+ 通栏 OG 图 + 摘要/索引 + 前移主按钮 + 批注 + 卡外同站收藏；无删除', () => {
    expect(vue).toContain('showBookmarkPageHeader')
    expect(vue).toContain('detail-reading--bookmark')
    expect(vue).toContain('detail-bookmark-favicon')
    expect(vue).toContain('detail-bookmark-folder')
    expect(vue).toContain('detail-bookmark-og')
    expect(vue).toContain('detail-bookmark-summary')
    expect(vue).toContain('detail-bookmark-related')
    expect(vue).toMatch(/viewState === 'ready' && bookmark/)
    expect(vue).toContain("t('type_label_bookmark')")
    expect(vue).toContain("t('detail_bookmark_index_only')")
    expect(vue).toContain("t('detail_open_bookmark')")
    expect(vue).toContain("t('detail_bookmark_copy_link')")
    expect(vue).toContain('openBookmarkOriginal')

    const bookmarkTemplate = vue.match(
      /<template v-else-if="viewState === 'ready' && bookmark">[\s\S]*?<\/template>/
    )
    expect(bookmarkTemplate?.[0]).toBeTruthy()
    const block = bookmarkTemplate![0]
    // 书签 ready 块内不得出现删除钮
    expect(block).not.toMatch(/detail-delete|handleDelete|detail_delete/)
    expect(block).not.toMatch(/detail_copy_original|excerptViewMode/)
    // 主按钮前移：位于摘要/索引提示之后、批注时间轴之前
    expect(block).toMatch(
      /detail-bookmark-summary[\s\S]*?detail-bookmark-index-only[\s\S]*?detail-actions--bookmark-primary[\s\S]*?detail_open_bookmark[\s\S]*?<DetailNoteTimeline/
    )
    // 同站其他收藏在青玉主卡 </article> 之外，且包含头栏域名计数、行尾日期与右箭头
    expect(block).toMatch(/<\/article>[\s\S]*?class="detail-bookmark-related"/)
    expect(block).toContain('detail-bookmark-related__meta')
    expect(block).toContain('detail-bookmark-related__date')
    expect(block).toContain('detail-bookmark-related__arrow')
    // 防复发：同站附栏用 flex 列 + 全链路 min-width: 0，避免无约束 grid 被长标题撑出右界
    expect(vue).toMatch(
      /\.detail-bookmark-related\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[^}]*min-width:\s*0/
    )
    expect(vue).toMatch(
      /\.detail-bookmark-related__list\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;[^}]*min-width:\s*0/
    )
    expect(vue).toMatch(
      /\.detail-bookmark-related__item-title\s*\{[^}]*flex:\s*1\s+1\s+0;[^}]*text-overflow:\s*ellipsis/
    )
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

  it('摘录无原文链不占定位入口；actions 不叠 margin 加大附注下空白', () => {
    expect(vue).toMatch(/v-if="showOpenSource"[\s\S]*?class="detail-locate-source"/)
    const actions = vue.match(/\.detail-actions \{[^}]+\}/)?.[0] ?? ''
    expect(actions).toContain('margin-top: 0')
    expect(actions).not.toMatch(/margin-top:\s*var\(--space-2xs\)/)
  })

  it('打开原页：先 recordMemoryOpen 再开标签', () => {
    expect(vue).toMatch(
      /function openBookmarkOriginal[\s\S]*?recordMemoryOpen\(\{ id: current\.id \}[\s\S]*?window\.open/
    )
  })

  it('骨架 bookmark 壳镜像 ready：索引明示槽 + 前移主动作条 + 附注区（不猜 OG 图）', () => {
    expect(vue).toMatch(
      /detailSkeletonKind === 'bookmark'[\s\S]*?detail_bookmark_index_only[\s\S]*?detail-actions--bookmark-primary[\s\S]*?detail_open_bookmark[\s\S]*?detail-note/
    )
    expect(vue).toMatch(
      /detailSkeletonKind === 'bookmark'[\s\S]*?detail_note_add_aria[\s\S]*?disabled/
    )
    const skeletonBlock = vue.match(/detailSkeletonKind === 'bookmark'[\s\S]*?<\/article>/)?.[0]
    expect(skeletonBlock).toBeTruthy()
    expect(skeletonBlock).not.toContain('detail-bookmark-og')
    expect(skeletonBlock).not.toContain('detail-bookmark-open-trace')
  })

  it('行为痕迹与两个时间进页头 detail-header-meta（对齐重点详情 calendar_plus / history icon）；无独立槽行', () => {
    expect(vue).not.toContain('detail-bookmark-open-trace--slot')
    expect(vue).toContain("t('detail_meta_saved_at_icon')")
    expect(vue).toContain("t('detail_meta_last_opened_at_icon')")
    expect(vue).toMatch(
      /showBookmarkPageHeader[\s\S]*?data-testid="detail-bookmark-meta-saved-at"[\s\S]*?name="calendar_plus"[\s\S]*?data-testid="detail-bookmark-meta-last-opened-at"[\s\S]*?name="history"/
    )
    // ready：打开次数痕迹在书签页头 detail-header-meta 内与两个时间/域名同行
    expect(vue).toMatch(
      /showBookmarkPageHeader[\s\S]*?class="detail-header-meta"[\s\S]*?v-if="bookmarkOpenTraceLabel"[\s\S]*?detail-bookmark-open-trace/
    )
  })
})
