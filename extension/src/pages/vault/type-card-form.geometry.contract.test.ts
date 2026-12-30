/**
 * type-card-form-b：书签文档卡（不动） + 划重点暖纸摘录卡（方案 B · 内容定高）几何与行为契约。
 * 锁定：无定高 / 批注最新一条+总数 / 无展开入口 / 赭黄引文轨只及正文高 / 悬停三钮去编辑。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { BOOKMARK_VAULT_ROW_HEIGHT } from '@/core/memory/bookmark-vault-index'
import {
  TYPE_CARD_BOOKMARK_LIBRARY_PREVIEW_HEIGHT_PX,
  TYPE_CARD_BOOKMARK_LIBRARY_PREVIEW_WIDTH_PX,
  TYPE_CARD_BOOKMARK_RECALL_PREVIEW_HEIGHT_PX,
  TYPE_CARD_BOOKMARK_RECALL_PREVIEW_WIDTH_PX
} from '@/ui/type-card-form-types'

const pagesDir = resolve(import.meta.dirname)
const uiDir = resolve(pagesDir, '../../ui')

function readPage(rel: string): string {
  return readFileSync(resolve(pagesDir, rel), 'utf8')
}

function readUi(rel: string): string {
  return readFileSync(resolve(uiDir, rel), 'utf8')
}

describe('type-card-form-b · library 模式（Vault 暖纸摘录卡）', () => {
  it('书签卡几何常量不动；旧划重点 114 定高常量已清零', () => {
    expect(BOOKMARK_VAULT_ROW_HEIGHT).toBe(96)
    expect(TYPE_CARD_BOOKMARK_LIBRARY_PREVIEW_WIDTH_PX).toBe(96)
    expect(TYPE_CARD_BOOKMARK_LIBRARY_PREVIEW_HEIGHT_PX).toBe(72)

    const typesSrc = readUi('type-card-form-types.ts')
    expect(typesSrc).not.toMatch(/TYPE_CARD_HIGHLIGHT_LIBRARY_HEIGHT_PX/)
  })

  it('无定高契约：Highlight 卡片内容定高，严禁固定高 / 主区定高 / 满高左轨', () => {
    const css = readUi('type-card-form.css')
    const list = readPage('ExcerptVaultList.vue')
    const card = readUi('AppVaultItemCard.vue')

    expect(css).not.toMatch(/--type-card-highlight-card-height/)
    expect(css).not.toMatch(/--type-card-highlight-main-height/)
    expect(css).not.toMatch(
      /\.type-card-highlight-quote--mode-library\s*\{[^}]*(?:min-|max-)?height:/
    )
    expect(css).not.toMatch(/\.type-card-highlight-quote__main\b/)
    expect(css).toMatch(/\.type-card-highlight-quote__body\s*\{[\s\S]*?-webkit-line-clamp:\s*3/)
    expect(css).toMatch(/@container\s+highlight-card\s*\(max-width:\s*380px\)/)
    // 批注/页脚整行不纵向压缩；原话仍单行省略
    expect(css).toMatch(
      /\.type-card-highlight-quote__note\s*\{[\s\S]*?flex-shrink:\s*0[\s\S]*?line-height:/
    )
    expect(css).toMatch(
      /\.type-card-highlight-quote__footer\s*\{[\s\S]*?flex-shrink:\s*0[\s\S]*?line-height:/
    )

    // 列表仅对书签行固定 stride / fillHeight；Highlight 行由内容定高、禁钉实测内联高
    expect(list).toMatch(/:fill-height="row\.kind === 'bookmark'"/)
    expect(list).toMatch(/if\s*\(row\.kind === 'bookmark'\)\s*\{[\s\S]*?height:/)
    expect(list).not.toMatch(/height: `\$\{measured\}px`/)
    expect(card).toMatch(
      /\.app-vault-item-card--highlight-quote\s+\.app-vault-item-card__content\s*\{[\s\S]*?height:\s*auto/
    )
    expect(card).toMatch(
      /\.app-vault-item-card--highlight-quote\s+\.app-vault-item-card__content\s*>\s*\.lib-item-row--footer\s*\{[\s\S]*?margin-top:\s*0/
    )
  })

  it('结构顺序与赭黄引文轨契约：标题小字在正文上方，引文轨只及正文高', () => {
    const quote = readUi('TypeCardHighlightQuote.vue')
    const css = readUi('type-card-form.css')

    const titlePos = quote.indexOf('type-card-highlight-quote__formal-title')
    const quotePos = quote.indexOf('type-card-highlight-quote__quote')
    const notePos = quote.indexOf('type-card-highlight-quote__note')
    const footerPos = quote.indexOf('type-card-highlight-quote__footer')
    expect(titlePos).toBeGreaterThan(-1)
    expect(quotePos).toBeGreaterThan(titlePos)
    expect(notePos).toBeGreaterThan(quotePos)
    expect(footerPos).toBeGreaterThan(notePos)

    expect(css).toMatch(
      /\.type-card-highlight-quote__quote::before\s*\{[\s\S]*?background:\s*var\(--asset-highlight-rail\)/
    )
    expect(css).toMatch(
      /\.type-card-highlight-quote__body\s*\{[\s\S]*?font-size:\s*var\(--text-highlight-body\)/
    )

    // 暖纸/书签底色/边框/选中态在 AppVaultItemCard.vue scoped 内走资产身份 token，防被 --surface / --accent 覆盖
    const card = readUi('AppVaultItemCard.vue')
    expect(card).toMatch(
      /\.app-vault-item-card--bookmark-doc\s+\.app-vault-item-card__body\s*\{[\s\S]*?border-color:\s*var\(--asset-bookmark-border\)[\s\S]*?background:\s*var\(--asset-bookmark-bg\)/
    )
    expect(card).toMatch(
      /\.app-vault-item-card--highlight-quote\s+\.app-vault-item-card__body\s*\{[\s\S]*?border-color:\s*var\(--asset-highlight-border\)[\s\S]*?background:\s*var\(--asset-highlight-bg\)/
    )
    expect(card).toMatch(
      /\.app-vault-item-card--highlight-quote\.app-vault-item-card--selected[\s\S]*?border-color:\s*var\(--asset-highlight-selected-border\)[\s\S]*?background:\s*var\(--asset-highlight-selected-bg\)[\s\S]*?box-shadow:\s*var\(--shadow-card-xs-soft\),\s*inset 0 0 0 1px/
    )
    expect(css).toMatch(
      /\.type-card-select-mark--footer-icon\.type-card-select-mark--on\s*\{[\s\S]*?background:\s*var\(--asset-highlight\)/
    )

    // 命中高亮按资产类型通过 CSS 变量注入 VaultHighlightText
    const hitText = readUi('VaultHighlightText.vue')
    expect(hitText).toMatch(/var\(--vault-hit-bg,/)
    expect(css).toMatch(/--vault-hit-bg:\s*var\(--asset-highlight-hit-bg\)/)
    expect(css).toMatch(/--vault-hit-fg:\s*var\(--asset-highlight-hit-fg\)/)
    expect(css).toMatch(/--vault-hit-bg:\s*var\(--asset-bookmark-hit-bg\)/)
    expect(css).toMatch(/--vault-hit-fg:\s*var\(--asset-bookmark-hit-fg\)/)
  })

  it('批注最新一条契约：有才显、单行截断 + 总数、无派生标题', () => {
    const quote = readUi('TypeCardHighlightQuote.vue')
    const css = readUi('type-card-form.css')

    expect(quote).toMatch(/v-if="showNote"\s+class="type-card-highlight-quote__note"/)
    expect(quote).toMatch(/class="type-card-highlight-quote__note-text"/)
    expect(quote).toMatch(/class="type-card-highlight-quote__note-count"/)
    expect(quote).toMatch(/vault_highlight_note_count_one/)
    expect(quote).toMatch(/vault_highlight_note_count_many/)
    expect(css).toMatch(
      /\.type-card-highlight-quote__note-text\s*\{[\s\S]*?white-space:\s*nowrap[\s\S]*?text-overflow:\s*ellipsis/
    )
  })

  it('无展开入口契约：列表只认出、全文进详情，严禁展开更多按钮', () => {
    const quote = readUi('TypeCardHighlightQuote.vue')
    const list = readPage('ExcerptVaultList.vue')
    const css = readUi('type-card-form.css')

    for (const src of [quote, list, css]) {
      expect(src).not.toMatch(/expand-btn|is-expanded|展开全文|展开更多|toggleExpand/)
    }
  })

  it('悬停工具条契约：仅复制(散花+浮文)/打开原文/删除(走确认)，去编辑、零位移', () => {
    const list = readPage('ExcerptVaultList.vue')
    const card = readUi('AppVaultItemCard.vue')

    expect(list).toMatch(/data-testid="excerpt-action-copy"/)
    expect(list).toMatch(/data-testid="excerpt-action-open"/)
    expect(list).toMatch(/data-testid="excerpt-action-delete"/)
    expect(list).not.toMatch(/excerpt-action-edit/)
    expect(list).toMatch(/confetti:\s*true/)
    expect(list).toMatch(/label:\s*t\('micro_confirm_copied'\)/)
    expect(list).toMatch(/emit\('requestDelete',\s*row\)/)
    expect(card).toMatch(
      /\.app-vault-item-card--highlight-quote\s+\.lib-item-actions\s*\{[\s\S]*?--vault-actions-shift:\s*0/
    )
  })

  it('Vault 列表：TypeCard + mode=library；旧双轨清零', () => {
    const list = readPage('ExcerptVaultList.vue')
    const chrome = readUi('type-card-chrome.css')
    const content = readUi('vault-item-card-content.css')

    expect(list).toMatch(/<TypeCard[\s\S]*?mode="library"/)
    expect(list).not.toMatch(/mode="recall"/)
    expect(chrome).not.toMatch(/type-card-highlight-rail/)
    expect(content).not.toMatch(/lib-item-excerpt-stack/)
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

  it('CSS recall：H2 暖纸摘录 + B2 OG 预览 2 行标题 + ≤376px 窄栏紧凑容器查询', () => {
    const css = readUi('type-card-form.css')
    expect(css).toMatch(/\.type-card-bookmark-doc--mode-recall/)
    expect(css).toMatch(/\.type-card-highlight-quote--mode-recall/)
    expect(css).toMatch(/\.type-card-bookmark-doc__clue-row/)
    expect(css).toMatch(/\.type-card-highlight-quote__secondary/)
    expect(css).toMatch(/\.type-card-highlight-quote--mode-recall[\s\S]*?max-height:\s*none/)
    expect(css).toMatch(/@container\s+recall-card\s*\(max-width:\s*376px\)/)
    expect(css).toMatch(
      /\.type-card-bookmark-doc--mode-recall\s+\.type-card-bookmark-doc__title[\s\S]*?-webkit-line-clamp:\s*2/
    )
  })

  it('Recall：H2 暖纸摘录同源（有正式标题才显、有批注才显暖纸批注槽）', () => {
    const quote = readUi('TypeCardHighlightQuote.vue')
    expect(quote).toMatch(/const showFormalTitle = computed/)
    expect(quote).toMatch(/const showNote = computed/)
    expect(quote).not.toMatch(/showFormalTitleInLibrary/)
  })

  it('无角标 overlay', () => {
    const recall = readPage('../sidepanel/RecallResultCard.vue')
    const card = readUi('AppVaultItemCard.vue')
    expect(recall).not.toMatch(/type-card-corner-mark/)
    expect(card).not.toMatch(/type-card-highlight-rail/)
  })
})
