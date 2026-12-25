/**
 * 书签预览：无图托盘 / 有图 object-cover 同槽；虚拟列表懒加载 + revoke。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const uiDir = resolve(import.meta.dirname, '../../ui')
const pagesDir = resolve(import.meta.dirname)

function readUi(rel: string): string {
  return readFileSync(resolve(uiDir, rel), 'utf8')
}

function readPage(rel: string): string {
  return readFileSync(resolve(pagesDir, rel), 'utf8')
}

describe('bookmark-og-preview-display 几何契约', () => {
  it('预览槽：固定宽高；有图 object-cover，无图托盘同尺寸', () => {
    const css = readUi('type-card-form.css')
    expect(css).toMatch(
      /\.type-card-bookmark-doc__preview\s*\{[^}]*width:\s*var\(--type-card-preview-width\)/s
    )
    expect(css).toMatch(
      /\.type-card-bookmark-doc__preview\s*\{[^}]*height:\s*var\(--type-card-preview-height\)/s
    )
    expect(css).toMatch(/\.type-card-bookmark-doc__preview-img\s*\{[^}]*object-fit:\s*cover/)
    expect(css).toMatch(/\.type-card-bookmark-doc__preview-tray\s*\{[^}]*width:\s*100%/)
  })

  it('TypeCardBookmarkDocument：外链 preview 优先；否则 ownerId+memoryItemId 自加载', () => {
    const vue = readUi('TypeCardBookmarkDocument.vue')
    expect(vue).toMatch(/resolvedPreviewObjectUrl/)
    expect(vue).toMatch(/previewObjectUrl == null/)
    expect(vue).toMatch(/useBookmarkOgPreviewCard/)
    expect(vue).toMatch(/v-if="resolvedPreviewObjectUrl"/)
    expect(vue).toMatch(/preview-tray/)
  })

  it('Vault 虚拟列表：可见行 loadKeys + previewObjectUrlFor', () => {
    const list = readPage('ExcerptVaultList.vue')
    expect(list).toMatch(/useBookmarkOgPreviewVirtualList/)
    expect(list).toMatch(/visibleBookmarkOgPreviewKeys/)
    expect(list).toMatch(/previewObjectUrlFor\(row\.id\)/)
  })

  it('离屏回收：composable onUnmounted revoke', () => {
    const composable = readPage('use-bookmark-og-preview-virtual-list.ts')
    expect(composable).toMatch(/loadBookmarkOgPreviewDisplaySnapshot/)
    expect(composable).toMatch(/revokeItem/)
    expect(composable).toMatch(/onUnmounted/)
    expect(composable).toMatch(/loadBookmarkOgPreviewDisplaySnapshot/)
  })
})
