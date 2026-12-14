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

  it('附注绑当前 item（摘录与书签共用）；saveNote 用 item.id', () => {
    expect(vue).toMatch(/noteText = computed\(\(\) => item\.value\?\.clues\.note/)
    expect(vue).toMatch(/const current = item\.value/)
    expect(vue).toMatch(/updateMemoryNote\(\{ id: current\.id, note \}/)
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
    expect(vue).toMatch(/detailSkeletonKind === 'bookmark'[\s\S]*?AppIconButton[\s\S]*?disabled/)
  })

  it('行为痕迹定高槽：骨架与 ready 同几何；非 v-if 条件卸载', () => {
    // 骨架：附注与 actions 之间有 open-trace 槽
    expect(vue).toMatch(
      /detailSkeletonKind === 'bookmark'[\s\S]*?detail-note[\s\S]*?detail-bookmark-open-trace--slot[\s\S]*?detail-actions/
    )
    // ready：定高槽恒在（内容填充），禁 v-if="bookmarkOpenTraceLabel" 整行卸载
    expect(vue).toMatch(
      /viewState === 'ready' && bookmark[\s\S]*?detail-bookmark-open-trace--slot[\s\S]*?detail-actions/
    )
    expect(vue).not.toMatch(/v-if="bookmarkOpenTraceLabel"\s+class="detail-bookmark-open-trace"/)
    expect(vue).toMatch(
      /\.detail-bookmark-open-trace--slot\s*\{[\s\S]*?min-height:\s*calc\(\s*var\(--text-meta\)\s*\*\s*var\(--leading-relaxed\)\)/
    )
  })
})
