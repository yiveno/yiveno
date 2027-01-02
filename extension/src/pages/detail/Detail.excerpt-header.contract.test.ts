/**
 * Detail 摘录页头改版契约：标题三态、编辑锁定入口、删除外移、三块显隐。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const vue = readFileSync(resolve(import.meta.dirname, 'Detail.vue'), 'utf8')

describe('Detail 摘录页头改版契约', () => {
  it('页头大标题走 excerptHeaderTitle / 生成中占位；所有划重点标题统一走共享内联编辑', () => {
    expect(vue).toContain('showExcerptPageHeader')
    expect(vue).toContain('excerptHeaderTitle')
    expect(vue).toContain("t('detail_excerpt_title_generating')")
    expect(vue).toContain('AppInlineEditable')
    expect(vue).toMatch(/v-if="viewState === 'ready' && excerpt"/)
    expect(vue).not.toMatch(/v-if="viewState === 'ready' && isManualExcerpt"/)
    expect(vue).toContain('beginEditExcerptTitle')
    expect(vue).toContain('saveEditExcerptTitle')
    expect(vue).toContain('cancelEditExcerptTitle')
    expect(vue).toContain('titleError')
    expect(vue).toContain('isFormalExcerptTitleSource')
    expect(vue).toContain('isManualTitlePending')
  })

  it('删除在页头行居右；摘录卡片内无 detail-meta-stack 标题/删除', () => {
    expect(vue).toContain('detail-header-title-row')
    expect(vue).toContain('data-testid="detail-delete"')
    const excerptReady = vue.match(
      /v-else-if="viewState === 'ready' && excerpt"[\s\S]*?(?=<AppConfirmModal|<\/main>)/
    )?.[0]
    expect(excerptReady).toBeTruthy()
    expect(excerptReady).not.toContain('detail-meta-stack')
    expect(excerptReady).not.toMatch(/class="detail-delete"/)
  })

  it('正文后附注 / 标签：有数据才渲染；同步异常条已移除', () => {
    expect(vue).toContain('DetailNoteTimeline')
    expect(vue).toMatch(/v-if="excerptTags\.length > 0"/)
    expect(vue).not.toMatch(/syncBannerKind|detail-sync-banner|retryExcerptSync/)
    const excerptReady = vue.match(
      /v-else-if="viewState === 'ready' && excerpt"[\s\S]*?(?=<DetailShredderRitual|<AppConfirmModal|<\/main>)/
    )?.[0]
    expect(excerptReady).toBeTruthy()
    expect(excerptReady).not.toMatch(/keywords|entities|summary|阅读时长|word count/i)
  })

  it('页头标题单行截断省略号不换行；title保留全文；删除居右不被挤压；二级行无打开痕迹', () => {
    expect(vue).toContain('detail-title-actions')
    expect(vue).toMatch(
      /\.detail-header-title-row\s+\.detail-title\s*\{[\s\S]*?max-width:\s*100%[\s\S]*?white-space:\s*nowrap[\s\S]*?overflow:\s*hidden[\s\S]*?text-overflow:\s*ellipsis/
    )
    expect(vue).not.toContain(':wrap-display="true"')
    expect(vue).toMatch(/\.detail-title-actions\s*\{[\s\S]*?flex-shrink:\s*0/)
    expect(vue).toContain('text-box-trim: none')
    expect(vue).not.toContain('excerptOpenTraceLabel')
    expect(vue).toContain('createdAtLabels')
    expect(vue).toContain('updatedAtLabels')
    expect(vue).toContain('shouldShowDetailMetaUpdatedAt')
    expect(vue).toContain('name="calendar_plus"')
    expect(vue).toContain('name="history"')
    expect(vue).toContain("t('detail_meta_created_at_icon')")
    expect(vue).toContain("t('detail_meta_updated_at_icon')")
    expect(vue).toMatch(/\.detail-header-meta\s*\{[\s\S]*?flex-wrap:\s*nowrap/)
    expect(vue).toMatch(/\.detail-header-meta__sync\s*\{[\s\S]*?flex-shrink:\s*0/)
    expect(vue).toContain('detail-title-inline')
    expect(vue).toContain('AppIcon name="delete" size="18px"')
  })

  it('录入方式纯 icon+title/aria；二级行无录入方式可见文案插值', () => {
    expect(vue).toContain('excerptCaptureKindIcon')
    expect(vue).toContain('resolveDetailCaptureKindIcon')
    expect(vue).toContain('detail-header-meta__capture-kind')
    expect(vue).toContain('data-testid="detail-meta-capture-kind"')
    expect(vue).toMatch(
      /detail-meta-capture-kind[\s\S]*?:title="t\(excerptCaptureKindLabelKey\)"[\s\S]*?:aria-label="t\(excerptCaptureKindLabelKey\)"/
    )
    expect(vue).not.toMatch(
      /class="detail-header-meta__item">\{\{\s*t\(excerptCaptureKindLabelKey\)\s*\}\}/
    )
  })

  it('二级行末尾挂条目云同步三态 icon；无浏览器 offline 监听', () => {
    expect(vue).toContain('MemoryCloudSyncIcon')
    expect(vue).toContain('excerptCloudSyncState')
    expect(vue).toContain('useMemoryCloudSyncContext')
    expect(vue).not.toMatch(/readBrowserOnline|subscribeBrowserOnline|header_offline/)
  })

  it('书签 ready 走独立青玉档案页头与卡面，不含删除且不混用划重点暖纸', () => {
    expect(vue).toContain('showBookmarkPageHeader')
    expect(vue).toContain('detail-reading--bookmark')
    const bookmarkBlock = vue.match(
      /<template v-else-if="viewState === 'ready' && bookmark">[\s\S]*?<\/template>/
    )?.[0]
    expect(bookmarkBlock).toBeTruthy()
    expect(bookmarkBlock).toContain('detail-article--bookmark')
    expect(bookmarkBlock).not.toMatch(/detail-delete|handleDelete/)
    expect(bookmarkBlock).not.toContain('detail-article--excerpt')
  })

  it('划重点与书签详情分别采用赭黄/青玉资产身份色阶（--asset-highlight-* / --asset-bookmark-*）', () => {
    expect(vue).toContain('detail-reading--excerpt')
    expect(vue).toContain('detail-article--excerpt')
    expect(vue).toContain('detail-article--bookmark')
    expect(vue).toMatch(
      /\.detail-article--excerpt\s*\{[\s\S]*?border-color:\s*var\(--asset-highlight-border\)[\s\S]*?background:\s*var\(--asset-highlight-bg\)/
    )
    expect(vue).toMatch(
      /\.detail-article--excerpt\s+\.detail-excerpt-body::before\s*\{[\s\S]*?background:\s*var\(--asset-highlight-rail\)/
    )
    expect(vue).toMatch(/--detail-note-bg-override:\s*var\(--asset-highlight-note-bg\)/)
    expect(vue).toMatch(
      /\.detail-article--bookmark\s*\{[\s\S]*?border-color:\s*var\(--asset-bookmark-border\)[\s\S]*?background:\s*var\(--asset-bookmark-bg\)/
    )
    expect(vue).toMatch(/--detail-note-bg-override:\s*var\(--asset-bookmark-note-bg\)/)
  })
})
