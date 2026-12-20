/**
 * RecallResultCard：类型角标可见微文字（主卡 + sibling）+ UIUX-20 布局契约。
 * 用 createApp 挂载（仓内尚无 @vue/test-utils）。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createApp, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { RecallCardModel } from '@/pages/sidepanel/RecallResultCard.vue'
import RecallResultCard from '@/pages/sidepanel/RecallResultCard.vue'

/** 与本测同目录的 SFC（happy-dom 不跑 Vue scoped 布局，宽度用 CSS 契约推算） */
const RESULT_CARD_VUE_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  'RecallResultCard.vue'
)

function emptyParts(): RecallCardModel['titleParts'] {
  return []
}

function baseCard(
  partial: Partial<RecallCardModel> & Pick<RecallCardModel, 'id' | 'itemKind' | 'typeLabel'>
): RecallCardModel {
  return {
    title: 'Sample title',
    subtitle: 'example.com',
    url: 'https://example.com/page',
    titleParts: emptyParts(),
    subtitleParts: emptyParts(),
    excerptParts: emptyParts(),
    noteParts: emptyParts(),
    ...partial
  }
}

type MountResult = { app: App; root: HTMLElement }

function mountCard(card: RecallCardModel, extra?: { expanded?: boolean }): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp(RecallResultCard, {
    card,
    resultDomId: `result-${card.id}`,
    keyboardSelected: false,
    topPick: false,
    compact: false,
    expanded: extra?.expanded ?? false,
    expandLabel: 'Show more',
    collapseLabel: 'Show less',
    noteFieldLabel: 'Note'
  })
  app.mount(root)
  return { app, root }
}

describe('RecallResultCard 类型角标微文字', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    vi.stubGlobal('chrome', {
      runtime: {
        getURL: (path: string) => `chrome-extension://test${path}`
      },
      i18n: {
        getUILanguage: () => 'en',
        getMessage: (key: string) => key
      }
    })
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    vi.unstubAllGlobals()
  })

  it('主卡：书签与摘录各自渲染可见 typeLabel', async () => {
    const bookmark = mountCard(
      baseCard({ id: 'bm-1', itemKind: 'bookmark', typeLabel: 'Bookmark' })
    )
    mounts.push(bookmark)
    const excerpt = mountCard(
      baseCard({
        id: 'ex-1',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        excerpt: 'Some saved text'
      })
    )
    mounts.push(excerpt)
    await nextTick()

    const bookmarkLabels = bookmark.root.querySelectorAll('.recall-type-chip__label')
    expect(bookmarkLabels).toHaveLength(1)
    expect(bookmarkLabels[0]?.textContent).toBe('Bookmark')

    const excerptLabels = excerpt.root.querySelectorAll('.recall-type-chip__label')
    expect(excerptLabels).toHaveLength(1)
    expect(excerptLabels[0]?.textContent).toBe('Text excerpt')
  })

  it('sibling 卡：书签与摘录各自渲染可见 typeLabel', async () => {
    const mounted = mountCard(
      baseCard({
        id: 'group-1',
        itemKind: 'bookmark',
        typeLabel: 'Bookmark',
        duplicateTotalCount: 3,
        duplicateLabel: '3 items',
        siblings: [
          baseCard({
            id: 'sib-bm',
            itemKind: 'bookmark',
            typeLabel: 'Bookmark',
            title: 'Sibling bookmark'
          }),
          baseCard({
            id: 'sib-ex',
            itemKind: 'text_excerpt',
            typeLabel: 'Text excerpt',
            title: 'Sibling excerpt',
            excerpt: 'Sibling body'
          })
        ]
      }),
      { expanded: true }
    )
    mounts.push(mounted)
    await nextTick()

    const siblingChips = mounted.root.querySelectorAll(
      '.recall-sibling-item > .recall-type-chip--corner .recall-type-chip__label'
    )
    expect(siblingChips).toHaveLength(2)
    expect([...siblingChips].map(el => el.textContent)).toEqual(['Bookmark', 'Text excerpt'])
  })
})

/**
 * UIUX-20：角标 /「打开原文」pill 不得用全高左右 padding 把正文夹成竖条。
 * happy-dom 不应用 Vue scoped 布局，故断言 SFC 样式契约 + 挂载结构；宽度按 360 面板预算推算。
 */
describe('RecallResultCard UIUX-20 布局（角标/pill 不挤正文）', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    vi.stubGlobal('chrome', {
      runtime: {
        getURL: (path: string) => `chrome-extension://test${path}`
      },
      i18n: {
        getUILanguage: () => 'en',
        getMessage: (key: string) => key
      }
    })
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    vi.unstubAllGlobals()
  })

  it('样式契约：全高 padding-left/right 挤压规则已移除，角标抬顶、pill 抬底', () => {
    const source = readFileSync(RESULT_CARD_VUE_PATH, 'utf8')
    const styleMatch = source.match(/<style scoped>([\s\S]*?)<\/style>/)
    expect(styleMatch?.[1]).toBeTruthy()
    const style = styleMatch![1]!

    // 旧病：角标全高左缩进（120px）
    expect(style).not.toMatch(
      /\.recall-card-shell:has\(>\s*\.recall-type-chip--corner\)\s*>\s*\.recall-card\s*\{[^}]*padding-left\s*:/
    )
    expect(style).not.toMatch(
      /\.recall-sibling-item:has\(>\s*\.recall-type-chip--corner\)\s*>\s*\.recall-card\s*\{[^}]*padding-left\s*:/
    )
    expect(style).not.toContain(
      'padding-left: calc(var(--space-3xl) + var(--space-xl) + var(--space-lg))'
    )
    expect(style).not.toContain(
      'padding-left: calc(var(--space-3xl) + var(--space-xl) + var(--space-md))'
    )

    // 旧病：打开原文全高右缩进（9rem）
    expect(style).not.toMatch(
      /\.recall-card-shell--has-open-source\s*>\s*\.recall-card\s*\{[^}]*padding-right\s*:/
    )
    expect(style).not.toMatch(
      /\.recall-sibling-item--has-open-source\s*>\s*\.recall-card\s*\{[^}]*padding-right\s*:/
    )
    expect(style).not.toMatch(/padding-right:\s*9rem/)

    // 现方案：角标抬顶、pill 抬底
    expect(style).toMatch(
      /\.recall-card-shell:has\(>\s*\.recall-type-chip--corner\)\s*>\s*\.recall-card[\s\S]*?padding-top\s*:/
    )
    expect(style).toMatch(
      /\.recall-card-shell--has-open-source\s*>\s*\.recall-card\s*\{[^}]*padding-bottom\s*:/
    )
    expect(style).toMatch(
      /\.recall-sibling-item--has-open-source\s*>\s*\.recall-card\s*\{[^}]*padding-bottom\s*:/
    )

    /**
     * 360px Side Panel：实测卡宽约 315px；水平仅常规 padding（摘录左 md=16、右 sm=12），
     * 正文有效宽 ≥ 315 - 16 - 12 = 287 ≥ 200。封顶：水平额外挤压合计不得超过 115px。
     */
    const PANEL_CARD_WIDTH_PX = 315
    const EXCERPT_PAD_LEFT_PX = 16
    const BASE_PAD_RIGHT_PX = 12
    const MAX_EXTRA_HORIZONTAL_SQUEEZE_PX = 115
    const bodyWidth =
      PANEL_CARD_WIDTH_PX - EXCERPT_PAD_LEFT_PX - BASE_PAD_RIGHT_PX - 0 /* 全高 L/R 挤压已移除 */
    expect(bodyWidth).toBeGreaterThanOrEqual(200)
    expect(EXCERPT_PAD_LEFT_PX + BASE_PAD_RIGHT_PX).toBeLessThanOrEqual(
      MAX_EXTRA_HORIZONTAL_SQUEEZE_PX
    )
  })

  it('挂载：书签卡 / 无来源摘录 / 有来源摘录结构正确', async () => {
    const bookmark = mountCard(
      baseCard({ id: 'bm-layout', itemKind: 'bookmark', typeLabel: 'Bookmark' })
    )
    mounts.push(bookmark)

    const excerptNoSource = mountCard(
      baseCard({
        id: 'ex-nosrc',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        excerpt: 'Excerpt without source url should still read full width'
      })
    )
    mounts.push(excerptNoSource)

    const excerptWithSource = mountCard(
      baseCard({
        id: 'ex-src',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        excerpt: 'Excerpt with open-original pill at the corner only',
        sourceUrl: 'https://example.com/original'
      })
    )
    mounts.push(excerptWithSource)
    await nextTick()

    const bmShell = bookmark.root.querySelector('.recall-card-shell')
    expect(bmShell?.classList.contains('recall-card-shell--bookmark')).toBe(true)
    expect(bmShell?.classList.contains('recall-card-shell--has-open-source')).toBe(false)
    expect(bmShell?.querySelector('.recall-type-chip--corner')).toBeTruthy()
    expect(bmShell?.querySelector('.recall-card-open-source')).toBeNull()
    expect(bmShell?.querySelector('.recall-card-title')).toBeTruthy()
    expect(bmShell?.querySelector('.recall-card-body')).toBeNull()

    const noSrcShell = excerptNoSource.root.querySelector('.recall-card-shell')
    expect(noSrcShell?.classList.contains('recall-card-shell--has-open-source')).toBe(false)
    expect(noSrcShell?.querySelector('.recall-type-chip--corner')).toBeTruthy()
    expect(noSrcShell?.querySelector('.recall-card-open-source')).toBeNull()
    // baseCard 带 Sample title → 正式标题主行 + 正文次行
    expect(noSrcShell?.querySelector('.recall-card-title')).toBeTruthy()
    expect(noSrcShell?.querySelector('.recall-card-body')).toBeTruthy()

    const srcShell = excerptWithSource.root.querySelector('.recall-card-shell')
    expect(srcShell?.classList.contains('recall-card-shell--has-open-source')).toBe(true)
    expect(srcShell?.querySelector('.recall-type-chip--corner')).toBeTruthy()
    expect(srcShell?.querySelector('.recall-card-open-source')).toBeTruthy()
    expect(srcShell?.querySelector('.recall-card-title')).toBeTruthy()
    expect(srcShell?.querySelector('.recall-card-body')).toBeTruthy()
  })

  it('挂载：摘录无正式标题时仅正文，不留空标题槽', async () => {
    const mounted = mountCard(
      baseCard({
        id: 'ex-derived',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        title: '',
        excerpt: 'derived body only',
        excerptParts: [{ text: 'derived body only', hit: false }]
      })
    )
    mounts.push(mounted)
    await nextTick()

    const shell = mounted.root.querySelector('.recall-card-shell')
    expect(shell?.querySelector('.recall-card-title')).toBeNull()
    expect(shell?.querySelector('.recall-card-body')?.textContent).toContain('derived body only')
  })

  it('挂载：sibling 有来源摘录带 has-open-source，无全高右缩进依赖', async () => {
    const mounted = mountCard(
      baseCard({
        id: 'group-layout',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        excerpt: 'Parent excerpt',
        sourceUrl: 'https://example.com/parent',
        duplicateTotalCount: 2,
        duplicateLabel: '2 items',
        siblings: [
          baseCard({
            id: 'sib-src',
            itemKind: 'text_excerpt',
            typeLabel: 'Text excerpt',
            excerpt: 'Sibling with source',
            sourceUrl: 'https://example.com/sib'
          }),
          baseCard({
            id: 'sib-bm',
            itemKind: 'bookmark',
            typeLabel: 'Bookmark',
            title: 'Sibling bookmark only chip'
          })
        ]
      }),
      { expanded: true }
    )
    mounts.push(mounted)
    await nextTick()

    const siblings = mounted.root.querySelectorAll('.recall-sibling-item')
    expect(siblings.length).toBe(2)
    expect(siblings[0]?.classList.contains('recall-sibling-item--has-open-source')).toBe(true)
    expect(siblings[0]?.querySelector('.recall-card-open-source')).toBeTruthy()
    expect(siblings[1]?.classList.contains('recall-sibling-item--has-open-source')).toBe(false)
    expect(siblings[1]?.querySelector('.recall-type-chip--corner')).toBeTruthy()
  })
})

/**
 * 侧边面板排版批：焦点环贴合圆角壳；鼠标 :focus 无环；间距走 space token。
 */
describe('RecallResultCard 焦点环与内距（排版批）', () => {
  it('焦点：:focus 清默认环；:focus-visible 内描边画在圆角壳上', () => {
    const source = readFileSync(RESULT_CARD_VUE_PATH, 'utf8')
    const styleMatch = source.match(/<style scoped>([\s\S]*?)<\/style>/)
    expect(styleMatch?.[1]).toBeTruthy()
    const style = styleMatch![1]!

    expect(style).toMatch(/\.recall-card:focus\s*\{[^}]*outline:\s*none/)
    expect(style).toContain('.recall-card-shell:has(> .recall-card:focus-visible)')
    expect(style).toContain('inset 0 0 0 2px var(--focus-ring)')
    // 旧方案：壳自身 :focus-visible（壳不可聚焦，环也贴不上圆角）
    expect(style).not.toMatch(/\.recall-card-shell:focus-visible\s*\{/)
  })

  it('内距：正文 / 命中解释分层用 --space-xs / --space-2xs，无裸 px 层间距', () => {
    const source = readFileSync(RESULT_CARD_VUE_PATH, 'utf8')
    const styleMatch = source.match(/<style scoped>([\s\S]*?)<\/style>/)
    expect(styleMatch?.[1]).toBeTruthy()
    const style = styleMatch![1]!

    expect(style).toMatch(/\.recall-card-body\s*\{[^}]*margin:\s*0\s+0\s+var\(--space-xs\)/)
    expect(style).toMatch(/\.recall-card-reason\s*\{[^}]*margin:\s*var\(--space-2xs\)\s+0\s+0/)
  })
})

/**
 * 定版：卡内「展开全文」已移除；截断正文靠悬停预览，不留底栏热区空槽。
 */
describe('RecallResultCard 无展开全文按钮', () => {
  const mounts: MountResult[] = []

  beforeEach(() => {
    vi.stubGlobal('chrome', {
      runtime: {
        getURL: (path: string) => `chrome-extension://test${path}`
      },
      i18n: {
        getUILanguage: () => 'en',
        getMessage: (key: string) => key
      }
    })
  })

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
    vi.unstubAllGlobals()
  })

  it('样式契约：无 body-expand / has-expand 底栏抬高', () => {
    const source = readFileSync(RESULT_CARD_VUE_PATH, 'utf8')
    expect(source).not.toContain('recall-card-body-expand')
    expect(source).not.toContain('recall-card-shell--has-expand')
    expect(source).not.toContain('recall_card_body_expand')
    expect(source).not.toContain('isBodyExpanded')
  })

  it('挂载：长摘录 / 书签卡不渲染展开全文按钮', async () => {
    const excerpt = mountCard(
      baseCard({
        id: 'ex-long',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        excerpt: 'A'.repeat(800)
      })
    )
    mounts.push(excerpt)
    const bookmark = mountCard(
      baseCard({
        id: 'bm-long',
        itemKind: 'bookmark',
        typeLabel: 'Bookmark',
        title: 'B'.repeat(200)
      })
    )
    mounts.push(bookmark)
    await nextTick()

    expect(excerpt.root.querySelector('.recall-card-body-expand')).toBeNull()
    expect(bookmark.root.querySelector('.recall-card-body-expand')).toBeNull()
    expect(excerpt.root.querySelector('.recall-card-shell--has-expand')).toBeNull()
  })
})
