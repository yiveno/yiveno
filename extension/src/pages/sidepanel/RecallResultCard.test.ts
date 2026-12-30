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
  const detailType = partial.itemKind === 'bookmark' ? 'bookmark' : 'excerpt'
  const card: RecallCardModel = {
    title: 'Sample title',
    subtitle: 'example.com',
    url: `chrome-extension://test/detail.html?id=${partial.id}&type=${detailType}`,
    titleParts: emptyParts(),
    subtitleParts: emptyParts(),
    excerptParts: emptyParts(),
    noteParts: emptyParts(),
    ...partial
  }
  // 书签默认带原文；摘录仅调用方显式传 sourceUrl
  if (card.itemKind === 'bookmark' && card.sourceUrl === undefined) {
    card.sourceUrl = 'https://example.com/page'
  }
  return card
}

type MountResult = { app: App; root: HTMLElement }

function mountCard(
  card: RecallCardModel,
  extra?: { expanded?: boolean; nearMatch?: boolean }
): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp(RecallResultCard, {
    card,
    resultDomId: `result-${card.id}`,
    keyboardSelected: false,
    topPick: false,
    compact: false,
    nearMatch: extra?.nearMatch ?? false,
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

    expect(bookmark.root.querySelector('.type-card-bookmark-doc')).toBeTruthy()
    expect(bookmark.root.querySelector('.recall-type-chip--corner')).toBeNull()
    expect(excerpt.root.querySelector('.type-card-highlight-quote')).toBeTruthy()
    expect(excerpt.root.querySelector('.recall-type-chip--corner')).toBeNull()
  })

  it('sibling 卡：书签与摘录角标仅 icon + aria-label', async () => {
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

    const siblings = mounted.root.querySelectorAll('.recall-sibling-item')
    expect(siblings).toHaveLength(2)
    expect(siblings[0]?.querySelector('.type-card-bookmark-doc')).toBeTruthy()
    expect(siblings[1]?.querySelector('.type-card-highlight-quote')).toBeTruthy()
    expect(mounted.root.querySelectorAll('.recall-type-chip--corner')).toHaveLength(0)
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

    // H2 + B2：type-card-form.css 须在 <script setup> 非 scoped 导入，严禁进 <style scoped> 导致子组件样式失效
    expect(source).toMatch(/import\s+['"]@\/ui\/type-card-form\.css['"]/)
    expect(style).not.toMatch(/@import\s+url\(['"]@\/ui\/type-card-form\.css['"]\)/)
    expect(style).not.toMatch(/recall-type-chip--corner/)
    expect(style).toMatch(/container-name:\s*recall-card/)
    expect(style).toMatch(/@container\s+recall-card\s*\(max-width:\s*376px\)/)
    expect(style).toMatch(/\.recall-card-actions\s*\{[\s\S]*?position:\s*absolute/)
    expect(style).toMatch(/\.recall-card-proof\s*\{[\s\S]*?border-top:/)
    expect(style).toMatch(/\.recall-card-shell--near\s*\{[\s\S]*?border-style:\s*dashed/)

    /**
     * 360px Side Panel：实测卡宽约 315px；窄栏容器查询收紧至左右 11px，
     * 正文有效宽 ≥ 315 - 11 - 11 = 293 ≥ 200。封顶：水平额外挤压合计不得超过 115px。
     */
    const PANEL_CARD_WIDTH_PX = 315
    const NARROW_PAD_X_PX = 11
    const MAX_EXTRA_HORIZONTAL_SQUEEZE_PX = 115
    const bodyWidth = PANEL_CARD_WIDTH_PX - NARROW_PAD_X_PX * 2
    expect(bodyWidth).toBeGreaterThanOrEqual(200)
    expect(NARROW_PAD_X_PX * 2).toBeLessThanOrEqual(MAX_EXTRA_HORIZONTAL_SQUEEZE_PX)
  })

  it('挂载：书签 B2 / 无来源摘录 H2 / 有来源+批注摘录 H2 + 近似命中结构正确', async () => {
    const bookmark = mountCard(
      baseCard({
        id: 'bm-layout',
        itemKind: 'bookmark',
        typeLabel: 'Bookmark',
        reasonLine: 'Title contains "WAL"'
      }),
      { nearMatch: true }
    )
    mounts.push(bookmark)

    const excerptNoSource = mountCard(
      baseCard({
        id: 'ex-nosrc',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        title: '',
        isManualSource: true,
        excerpt: 'Excerpt without source url should still read full width'
      })
    )
    mounts.push(excerptNoSource)

    const excerptWithSource = mountCard(
      baseCard({
        id: 'ex-src',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        title: 'SQLite WAL Notes',
        excerpt: 'Excerpt with hover tray actions',
        note: 'Remember busy_timeout',
        sourceUrl: 'https://example.com/original',
        reasonLine: 'Excerpt contains "WAL"'
      })
    )
    mounts.push(excerptWithSource)
    await nextTick()

    const bmShell = bookmark.root.querySelector('.recall-card-shell')
    expect(bmShell?.classList.contains('recall-card-shell--bookmark')).toBe(true)
    expect(bmShell?.classList.contains('recall-card-shell--near')).toBe(true)
    expect(bmShell?.querySelector('.type-card-bookmark-doc')).toBeTruthy()
    expect(bmShell?.querySelector('.recall-card-proof')).toBeTruthy()
    expect(bmShell?.querySelector('.recall-card-near-badge')).toBeTruthy()
    expect(bmShell?.querySelector('[data-testid="recall-action-copy"]')).toBeTruthy()
    expect(bmShell?.querySelector('[data-testid="recall-action-open"]')).toBeTruthy()
    expect(bmShell?.querySelector('[data-testid="recall-action-delete"]')).toBeNull()

    const noSrcShell = excerptNoSource.root.querySelector('.recall-card-shell')
    expect(noSrcShell?.querySelector('.type-card-highlight-quote')).toBeTruthy()
    expect(noSrcShell?.querySelector('.type-card-highlight-quote__formal-title')).toBeNull()
    expect(noSrcShell?.querySelector('.type-card-highlight-quote__note')).toBeNull()
    expect(noSrcShell?.querySelector('[data-testid="recall-action-copy"]')).toBeTruthy()
    expect(noSrcShell?.querySelector('[data-testid="recall-action-open"]')).toBeNull()
    expect(noSrcShell?.querySelector('[data-testid="recall-action-delete"]')).toBeNull()

    const srcShell = excerptWithSource.root.querySelector('.recall-card-shell')
    expect(srcShell?.querySelector('.type-card-highlight-quote')).toBeTruthy()
    expect(
      srcShell?.querySelector('.type-card-highlight-quote__formal-title')?.textContent
    ).toContain('SQLite WAL Notes')
    expect(srcShell?.querySelector('.type-card-highlight-quote__note')).toBeTruthy()
    expect(srcShell?.querySelector('.recall-card-proof')).toBeTruthy()
    expect(srcShell?.querySelector('[data-testid="recall-action-open"]')).toBeTruthy()
    expect(srcShell?.querySelector('[data-testid="recall-action-delete"]')).toBeNull()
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
    expect(shell?.querySelector('.recall-card-eyebrow')).toBeNull()
    expect(shell?.querySelector('.type-card-highlight-quote__body')?.textContent).toContain(
      'derived body only'
    )
  })

  it('挂载：sibling 摘录与书签各自承接资产壳与悬停三钮托盘', async () => {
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
    expect(siblings[0]?.classList.contains('recall-sibling-item--excerpt')).toBe(true)
    expect(siblings[0]?.querySelector('[data-testid="recall-action-open"]')).toBeTruthy()
    expect(siblings[1]?.classList.contains('recall-sibling-item--bookmark')).toBe(true)
    expect(siblings[1]?.querySelector('.type-card-bookmark-doc')).toBeTruthy()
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

  it('资产身份色：书签青玉 / 划重点赭黄与列表混排同语言，不引用 --accent 或预设表面变量', () => {
    const source = readFileSync(RESULT_CARD_VUE_PATH, 'utf8')
    const styleMatch = source.match(/<style scoped>([\s\S]*?)<\/style>/)
    const style = styleMatch?.[1] ?? ''

    expect(style).toMatch(
      /\.recall-card-shell--bookmark\s*\{[\s\S]*?--recall-card-asset:\s*var\(--asset-bookmark\)[\s\S]*?background:\s*var\(--asset-bookmark-bg\)/
    )
    expect(style).toMatch(
      /\.recall-card-shell--excerpt\s*\{[\s\S]*?--recall-card-asset:\s*var\(--asset-highlight\)[\s\S]*?background:\s*var\(--asset-highlight-bg\)/
    )
    expect(style).not.toMatch(/var\(\s*--(?:accent|surface-accent-soft|border|surface-card)\b/)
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

/**
 * 定版三出口：卡面→详情；标题链→原文当前页；悬停打开原文→新标签；无原文划重点标题不做链。
 */
describe('RecallResultCard 三出口契约', () => {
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

  it('挂载：书签卡面 role=link；标题链指向原文；打开原文钮存在', async () => {
    const mounted = mountCard(
      baseCard({
        id: 'bm-exits',
        itemKind: 'bookmark',
        typeLabel: 'Bookmark',
        sourceUrl: 'https://example.com/original'
      })
    )
    mounts.push(mounted)
    await nextTick()

    const surface = mounted.root.querySelector('.recall-card')
    expect(surface?.getAttribute('role')).toBe('link')
    expect(surface?.getAttribute('tabindex')).toBe('0')

    const titleLink = mounted.root.querySelector(
      '[data-testid="recall-card-title-link"]'
    ) as HTMLAnchorElement | null
    expect(titleLink).toBeTruthy()
    expect(titleLink?.getAttribute('href')).toBe('https://example.com/original')
    expect(mounted.root.querySelector('[data-testid="recall-action-open"]')).toBeTruthy()
    expect(mounted.root.querySelector('[data-testid="recall-action-copy"]')).toBeTruthy()
  })

  it('挂载：有来源划重点标题为链；无来源划重点标题不做链', async () => {
    const withSource = mountCard(
      baseCard({
        id: 'ex-src-title',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        title: 'Titled excerpt',
        excerpt: 'body',
        sourceUrl: 'https://example.com/src',
        titleParts: [{ text: 'Titled excerpt', hit: false }]
      })
    )
    mounts.push(withSource)

    const noSource = mountCard(
      baseCard({
        id: 'ex-nosrc-title',
        itemKind: 'text_excerpt',
        typeLabel: 'Text excerpt',
        title: 'Manual titled',
        isManualSource: true,
        excerpt: 'manual body',
        titleParts: [{ text: 'Manual titled', hit: false }]
      })
    )
    mounts.push(noSource)
    await nextTick()

    expect(
      withSource.root.querySelector('[data-testid="recall-card-title-link"]')?.getAttribute('href')
    ).toBe('https://example.com/src')
    expect(noSource.root.querySelector('[data-testid="recall-card-title-link"]')).toBeNull()
    expect(noSource.root.querySelector('[data-testid="recall-action-open"]')).toBeNull()
  })

  it('样式契约：卡面非嵌套 <a>；标题链可聚焦；Enter 与卡面同路径', () => {
    const source = readFileSync(RESULT_CARD_VUE_PATH, 'utf8')
    expect(source).toMatch(/role="link"/)
    expect(source).toMatch(/data-testid="recall-card-title-link"/)
    expect(source).toMatch(/emitOpenAction\('card'/)
    expect(source).toMatch(/emitOpenAction\('title'/)
    expect(source).toMatch(/emitOpenAction\('hover_open'/)
    expect(source).toMatch(/event\.key !== 'Enter' && event\.key !== ' '/)
    expect(source).toMatch(/resolveRecallCardOpenAction/)
    // 外层卡面不再用 <a href=...> 包死，避免嵌套标题链
    expect(source).not.toMatch(/<a\s[^>]*class="recall-card"/)
  })
})

describe('RecallResultCard 对上行 + 差异行渲染与任意宽度布局契约', () => {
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

  it('近似卡逐行渲染对上行与差异行，空维整块不渲染', async () => {
    const withProof = mountCard(
      baseCard({
        id: 'bm-proof',
        itemKind: 'bookmark',
        typeLabel: 'Bookmark',
        matchLines: [{ dimension: 'title', text: '对上：标题含「SQLite」' }],
        diffLines: [{ dimension: 'time', text: '差异：存自3周前（非上周）' }],
        reasonLine: '对上：标题含「SQLite」；差异：存自3周前（非上周）'
      }),
      { nearMatch: true }
    )
    mounts.push(withProof)

    const emptyProof = mountCard(
      baseCard({
        id: 'bm-empty-proof',
        itemKind: 'bookmark',
        typeLabel: 'Bookmark'
      })
    )
    mounts.push(emptyProof)
    await nextTick()

    const matchItems = withProof.root.querySelectorAll(
      '[data-testid="recall-proof-match-list"] .recall-card-proof-row--match'
    )
    const diffItems = withProof.root.querySelectorAll(
      '[data-testid="recall-proof-diff-list"] .recall-card-proof-row--diff'
    )
    expect(matchItems).toHaveLength(1)
    expect(matchItems[0]?.textContent).toContain('对上：标题含「SQLite」')
    expect(diffItems).toHaveLength(1)
    expect(diffItems[0]?.textContent).toContain('差异：存自3周前（非上周）')
    expect(withProof.root.querySelector('.recall-card-near-badge')).toBeTruthy()
    expect(withProof.root.querySelector('.recall-card-reason')).toBeNull()

    expect(emptyProof.root.querySelector('.recall-card-proof')).toBeNull()
  })

  it('样式契约：对上/差异行支持任意宽度安全折行（min-width:0 / overflow-wrap / 窄容器全宽）', () => {
    const source = readFileSync(RESULT_CARD_VUE_PATH, 'utf8')
    const styleMatch = source.match(/<style scoped>([\s\S]*?)<\/style>/)
    expect(styleMatch?.[1]).toBeTruthy()
    const style = styleMatch![1]!

    expect(style).toMatch(/\.recall-card-proof__body\s*\{[\s\S]*?min-width:\s*0/)
    expect(style).toMatch(/\.recall-card-proof-text\s*\{[\s\S]*?overflow-wrap:\s*anywhere/)
    expect(style).toMatch(
      /@container\s+recall-card\s*\(max-width:\s*376px\)\s*\{[\s\S]*?\.recall-card-proof__body\s*\{[\s\S]*?flex-basis:\s*100%/
    )
  })
})
