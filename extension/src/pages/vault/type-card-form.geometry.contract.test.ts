/**
 * type-card-form-b：2 类型 × 2 模式（library / recall）几何契约。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { BOOKMARK_VAULT_ROW_HEIGHT } from '@/core/memory/bookmark-vault-index'
import { EXCERPT_VAULT_TITLED_ROW_HEIGHT } from '@/core/memory/vault-excerpt-virtual-list'
import {
  TYPE_CARD_BOOKMARK_LIBRARY_PREVIEW_HEIGHT_PX,
  TYPE_CARD_BOOKMARK_LIBRARY_PREVIEW_WIDTH_PX,
  TYPE_CARD_BOOKMARK_RECALL_PREVIEW_HEIGHT_PX,
  TYPE_CARD_BOOKMARK_RECALL_PREVIEW_WIDTH_PX,
  TYPE_CARD_HIGHLIGHT_LIBRARY_HEIGHT_PX
} from '@/ui/type-card-form-types'

const pagesDir = resolve(import.meta.dirname)
const uiDir = resolve(pagesDir, '../../ui')

function readPage(rel: string): string {
  return readFileSync(resolve(pagesDir, rel), 'utf8')
}

function readUi(rel: string): string {
  return readFileSync(resolve(uiDir, rel), 'utf8')
}

describe('type-card-form-b · library 模式（Vault）', () => {
  it('行高常量：书签 96 · 划重点 114', () => {
    expect(BOOKMARK_VAULT_ROW_HEIGHT).toBe(96)
    expect(EXCERPT_VAULT_TITLED_ROW_HEIGHT).toBe(114)
    expect(TYPE_CARD_HIGHLIGHT_LIBRARY_HEIGHT_PX).toBe(114)
    expect(TYPE_CARD_BOOKMARK_LIBRARY_PREVIEW_WIDTH_PX).toBe(96)
    expect(TYPE_CARD_BOOKMARK_LIBRARY_PREVIEW_HEIGHT_PX).toBe(72)
  })

  it('Vault 列表：TypeCard + mode=library', () => {
    const list = readPage('ExcerptVaultList.vue')
    expect(list).toMatch(/<TypeCard[\s\S]*?mode="library"/)
    expect(list).not.toMatch(/mode="recall"/)
  })

  it('CSS library：预览 96×72、引文卡 114、溢出裁切', () => {
    const css = readUi('type-card-form.css')
    expect(css).toMatch(/\.type-card-bookmark-doc--mode-library/)
    expect(css).toMatch(/\.type-card-highlight-quote--mode-library/)
    expect(css).toMatch(/max-height:\s*var\(--type-card-highlight-card-height\)/)
    expect(css).toMatch(/height:\s*var\(--type-card-highlight-main-height\)/)
    expect(css).toMatch(/overflow:\s*hidden/)
  })

  it('TypeCard 入口：type + mode 双参', () => {
    const typeCard = readUi('TypeCard.vue')
    expect(typeCard).toMatch(/type:\s*TypeCardMemoryKind/)
    expect(typeCard).toMatch(/mode\?:\s*TypeCardSurfaceMode/)
    expect(typeCard).toMatch(/TypeCardBookmarkDocument/)
    expect(typeCard).toMatch(/TypeCardHighlightQuote/)
  })
})

describe('type-card-form-b · recall 模式（Side Panel）', () => {
  it('Recall：TypeCard + mode=recall；预览 72×54', () => {
    const recall = readPage('../sidepanel/RecallResultCard.vue')
    expect(recall).toMatch(/<TypeCard[\s\S]*?mode="recall"/)
    expect(TYPE_CARD_BOOKMARK_RECALL_PREVIEW_WIDTH_PX).toBe(72)
    expect(TYPE_CARD_BOOKMARK_RECALL_PREVIEW_HEIGHT_PX).toBe(54)
  })

  it('CSS recall：紧凑、无 library 114 定高；书签线索行', () => {
    const css = readUi('type-card-form.css')
    expect(css).toMatch(/\.type-card-bookmark-doc--mode-recall/)
    expect(css).toMatch(/\.type-card-highlight-quote--mode-recall/)
    expect(css).toMatch(/\.type-card-bookmark-doc__clue-row/)
    expect(css).toMatch(/\.type-card-highlight-quote__secondary/)
    expect(css).toMatch(/\.type-card-highlight-quote--mode-recall[\s\S]*?max-height:\s*none/)
  })

  it('Recall：划重点 recall 不重复 formal 标题（组件内 mode 门控）', () => {
    const quote = readUi('TypeCardHighlightQuote.vue')
    expect(quote).toMatch(/showFormalTitleInLibrary/)
    expect(quote).toMatch(/props\.mode === 'library'/)
  })

  it('无角标 overlay', () => {
    const recall = readPage('../sidepanel/RecallResultCard.vue')
    const card = readUi('AppVaultItemCard.vue')
    expect(recall).not.toMatch(/type-card-corner-mark/)
    expect(card).not.toMatch(/type-card-highlight-rail/)
  })
})
