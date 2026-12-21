/**
 * CLS 批1 残余：卡后三件套挂载门 + 候选区定高（方案一）+ 回合级几何契约。
 * - pending 无卡亦挂三槽；pending/ready 槽高恒等
 * - 初筛→融合（5→1）三件套 top 恒等（候选区定高 + 初筛限高）
 * - retain 多卡：min-height 地板，禁骤坍推三槽；理解行定高同帧
 * - 无结果 / 1 条直达不留空槽；多条终态可顶开不截断
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'

import type { AssistantTurn } from '@/pages/sidepanel/recall-conversation-types'
import type { RecallCardModel } from '@/pages/sidepanel/RecallResultCard.vue'

const here = dirname(fileURLToPath(import.meta.url))

function readConv(): string {
  return readFileSync(join(here, 'components/RecallConversation.vue'), 'utf8')
}

/**
 * 与 RecallConversation.shouldMountAfterCardsChrome 目标语义对齐（源码契约另钉）。
 * 有卡 / sane pending / 占位槽 → 挂；无结果 retain alone → 不挂。
 */
function shouldMountAfterCardsChrome(
  turn: Pick<
    AssistantTurn,
    | 'primaryCard'
    | 'relatedGuessCard'
    | 'candidateCards'
    | 'saneFusionPending'
    | 'sanePlaceholderCount'
    | 'saneGeometryRetain'
  >
): boolean {
  if (turn.primaryCard) {
    return true
  }
  if (turn.relatedGuessCard) {
    return true
  }
  if ((turn.candidateCards?.length ?? 0) > 0) {
    return true
  }
  if (turn.saneFusionPending) {
    return true
  }
  if ((turn.sanePlaceholderCount ?? 0) > 0) {
    return true
  }
  return false
}

/** 方案一：pending 或（retain 且 ≤1 可见卡）锁候选区定高。 */
function usesSaneCandidateGeometryLock(
  turn: Pick<
    AssistantTurn,
    'saneFusionPending' | 'saneGeometryRetain' | 'candidateCards' | 'visibleCount'
  >
): boolean {
  if (turn.saneFusionPending) {
    return true
  }
  if (!turn.saneGeometryRetain) {
    return false
  }
  const n = Math.min(
    turn.visibleCount ?? turn.candidateCards?.length ?? 0,
    turn.candidateCards?.length ?? 0
  )
  return n > 0 && n <= 1
}

/** retain 多卡：同预算 min-height 地板（可顶开、禁骤坍）。 */
function usesSaneCandidateGeometryFloor(
  turn: Pick<
    AssistantTurn,
    'saneFusionPending' | 'saneGeometryRetain' | 'candidateCards' | 'visibleCount'
  >
): boolean {
  if (turn.saneFusionPending) {
    return false
  }
  if (!turn.saneGeometryRetain) {
    return false
  }
  const n = Math.min(
    turn.visibleCount ?? turn.candidateCards?.length ?? 0,
    turn.candidateCards?.length ?? 0
  )
  return n > 1
}

function makeCard(id: string): RecallCardModel {
  return {
    id,
    itemKind: 'text_excerpt',
    title: `T-${id}`,
    subtitle: '',
    url: `https://example.com/${id}`,
    typeLabel: 'excerpt',
    titleParts: [{ text: `T-${id}`, hit: false }],
    subtitleParts: [],
    excerptParts: [],
    noteParts: []
  }
}

type MountResult = { app: App; root: HTMLElement }

/**
 * 与 RecallConversation 生产 token 对齐（--text-meta 13 / --leading-relaxed 1.5 /
 * --space-xl 32 / --space-2xs 4）；含 min/max + contain，测空/满同高。
 */
const SLOT_CSS = `
  .fixture { position: relative; }
  .assistant-turn-candidates--sane-geometry {
    box-sizing: border-box;
    height: calc(4.5rem * 5 + 8px * 4);
    overflow: hidden;
  }
  .assistant-turn-candidates--sane-geometry-floor {
    box-sizing: border-box;
    min-height: calc(4.5rem * 5 + 8px * 4);
  }
  .assistant-turn-candidates--sane-screening > li {
    box-sizing: border-box;
    max-height: 4.5rem;
    overflow: hidden;
  }
  .assistant-turn-candidates > li.tall {
    height: 160px;
    background: #ccc;
  }
  .assistant-turn-leading {
    box-sizing: border-box;
    height: calc(12px * 1.25);
    min-height: calc(12px * 1.25);
    max-height: calc(12px * 1.25);
    overflow: hidden;
    contain: size layout;
  }
  .assistant-turn-copy--after-cards {
    display: -webkit-box;
    box-sizing: border-box;
    height: calc(13px * 1.5 * 2);
    min-height: calc(13px * 1.5 * 2);
    max-height: calc(13px * 1.5 * 2);
    margin-top: 4px;
    overflow: hidden;
    font-size: 13px;
    line-height: 1.5;
    white-space: normal;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    contain: size layout;
  }
  .assistant-turn-quick-feedback {
    display: flex;
    box-sizing: border-box;
    flex-wrap: nowrap;
    align-items: center;
    height: calc(32px + 4px);
    min-height: calc(32px + 4px);
    max-height: calc(32px + 4px);
    padding-top: 4px;
    overflow: hidden;
    contain: size layout;
  }
  .assistant-turn-quick-feedback .pill {
    height: 32px;
    padding: 0 8px;
    white-space: nowrap;
  }
  .assistant-turn-show-more {
    display: flex;
    box-sizing: border-box;
    flex-wrap: nowrap;
    align-items: center;
    height: calc(4px + 32px + 4px);
    min-height: calc(4px + 32px + 4px);
    max-height: calc(4px + 32px + 4px);
    padding-top: 4px;
    overflow: hidden;
    contain: size layout;
  }
  .assistant-turn-show-more .toggle {
    min-height: 36px;
    padding: 0 8px;
  }
`

function mountNeighborhoodFixture(opts: {
  pending: boolean
  retain: boolean
  cardCount: number
  placeholderCount: number
  tallCards: boolean
}): MountResult {
  const cards = Array.from({ length: opts.cardCount }, (_, i) => makeCard(`c${i + 1}`))
  const turn = {
    candidateCards: cards,
    visibleCount: cards.length,
    saneFusionPending: opts.pending,
    sanePlaceholderCount: opts.placeholderCount,
    saneGeometryRetain: opts.retain
  }
  const mountChrome = shouldMountAfterCardsChrome(turn)
  const lock = usesSaneCandidateGeometryLock(turn)
  const floor = usesSaneCandidateGeometryFloor(turn)
  const screening = opts.pending
  const root = document.createElement('div')
  document.body.appendChild(root)
  const style = document.createElement('style')
  style.textContent = SLOT_CSS
  root.appendChild(style)
  const app = createApp({
    setup() {
      return () =>
        h('div', { class: 'fixture', 'data-testid': 'fixture' }, [
          h('div', {
            class: 'assistant-turn-leading',
            'data-testid': 'assistant-turn-leading'
          }),
          h(
            'ol',
            {
              class: [
                'assistant-turn-candidates',
                lock ? 'assistant-turn-candidates--sane-geometry' : '',
                floor ? 'assistant-turn-candidates--sane-geometry-floor' : '',
                screening ? 'assistant-turn-candidates--sane-screening' : ''
              ]
                .filter(Boolean)
                .join(' '),
              'data-testid': 'candidates'
            },
            [
              ...cards.map(card =>
                h('li', {
                  key: card.id,
                  class: opts.tallCards ? 'tall' : '',
                  'data-testid': `card-${card.id}`
                })
              ),
              ...Array.from({ length: opts.placeholderCount }, (_, i) =>
                h('li', {
                  key: `ph-${i}`,
                  class: 'assistant-turn-candidate-slot--placeholder',
                  style: { minHeight: '4.5rem' },
                  'data-testid': 'sane-result-slot-placeholder'
                })
              )
            ]
          ),
          mountChrome
            ? h('div', {
                class: 'assistant-turn-show-more',
                'data-testid': 'assistant-turn-show-more'
              })
            : null,
          mountChrome
            ? h('div', {
                class: 'assistant-turn-copy assistant-turn-copy--after-cards',
                'data-testid': 'assistant-turn-after-cards'
              })
            : null,
          mountChrome
            ? h('div', {
                class: 'assistant-turn-quick-feedback',
                'data-testid': 'assistant-turn-quick-feedback'
              })
            : null
        ])
    }
  })
  app.mount(root)
  return { app, root }
}

describe('H22 残余 · 挂载门', () => {
  it('pending 无卡仅占位：三槽须挂载', () => {
    expect(
      shouldMountAfterCardsChrome({
        saneFusionPending: true,
        sanePlaceholderCount: 5
      })
    ).toBe(true)
  })

  it('无结果终态（仅 retain、无卡无 pending）：不挂空槽', () => {
    expect(
      shouldMountAfterCardsChrome({
        saneGeometryRetain: true,
        saneFusionPending: false,
        sanePlaceholderCount: 0,
        candidateCards: []
      })
    ).toBe(false)
  })

  it('源码：shouldMountAfterCardsChrome 含 pending/占位，禁仅 hasAssistantResultCards', () => {
    const conv = readConv()
    expect(conv).toMatch(
      /function shouldMountAfterCardsChrome\(turn: AssistantTurn\): boolean \{[\s\S]*?saneFusionPending/
    )
    expect(conv).toMatch(
      /function shouldMountAfterCardsChrome\(turn: AssistantTurn\): boolean \{[\s\S]*?sanePlaceholderCount/
    )
    // 旧口径：仅 return hasAssistantResultCards(turn) → 红
    expect(conv).not.toMatch(
      /function shouldMountAfterCardsChrome\(turn: AssistantTurn\): boolean \{\s*return hasAssistantResultCards\(turn\)\s*\}/
    )
  })
})

describe('H22 残余 · 候选区定高与三件套 top', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('pending 无卡与 ready 有卡：三槽高度恒等', async () => {
    const pending = mountNeighborhoodFixture({
      pending: true,
      retain: false,
      cardCount: 0,
      placeholderCount: 5,
      tallCards: false
    })
    mounts.push(pending)
    await nextTick()
    const ready = mountNeighborhoodFixture({
      pending: false,
      retain: true,
      cardCount: 1,
      placeholderCount: 0,
      tallCards: false
    })
    mounts.push(ready)
    await nextTick()

    for (const id of [
      'assistant-turn-show-more',
      'assistant-turn-after-cards',
      'assistant-turn-quick-feedback'
    ] as const) {
      const a = pending.root.querySelector(`[data-testid="${id}"]`) as HTMLElement
      const b = ready.root.querySelector(`[data-testid="${id}"]`) as HTMLElement
      expect(a).toBeTruthy()
      expect(b).toBeTruthy()
      expect(b.getBoundingClientRect().height).toBe(a.getBoundingClientRect().height)
    }
  })

  it('初筛 5 高大卡→融合 1 条：三件套 top 恒等', async () => {
    const screening = mountNeighborhoodFixture({
      pending: true,
      retain: false,
      cardCount: 5,
      placeholderCount: 0,
      tallCards: true
    })
    mounts.push(screening)
    await nextTick()
    const fused = mountNeighborhoodFixture({
      pending: false,
      retain: true,
      cardCount: 1,
      placeholderCount: 0,
      tallCards: true
    })
    mounts.push(fused)
    await nextTick()

    for (const id of [
      'assistant-turn-show-more',
      'assistant-turn-after-cards',
      'assistant-turn-quick-feedback'
    ] as const) {
      const a = screening.root.querySelector(`[data-testid="${id}"]`) as HTMLElement
      const b = fused.root.querySelector(`[data-testid="${id}"]`) as HTMLElement
      expect(a).toBeTruthy()
      expect(b).toBeTruthy()
      expect(b.getBoundingClientRect().top).toBe(a.getBoundingClientRect().top)
    }
  })

  it('无结果终态：无三槽节点', async () => {
    const empty = mountNeighborhoodFixture({
      pending: false,
      retain: true,
      cardCount: 0,
      placeholderCount: 0,
      tallCards: false
    })
    mounts.push(empty)
    await nextTick()
    expect(empty.root.querySelector('[data-testid="assistant-turn-show-more"]')).toBeNull()
    expect(empty.root.querySelector('[data-testid="assistant-turn-after-cards"]')).toBeNull()
    expect(empty.root.querySelector('[data-testid="assistant-turn-quick-feedback"]')).toBeNull()
  })

  it('1 条直达（无 pending/retain）：候选区无 sane 定高锁/地板', async () => {
    const direct = mountNeighborhoodFixture({
      pending: false,
      retain: false,
      cardCount: 1,
      placeholderCount: 0,
      tallCards: true
    })
    mounts.push(direct)
    await nextTick()
    const ol = direct.root.querySelector('[data-testid="candidates"]')
    expect(ol?.classList.contains('assistant-turn-candidates--sane-geometry')).toBe(false)
    expect(ol?.classList.contains('assistant-turn-candidates--sane-geometry-floor')).toBe(false)
  })

  it('多条终态 retain：不定高截断，但有 min-height 地板类', async () => {
    const multi = mountNeighborhoodFixture({
      pending: false,
      retain: true,
      cardCount: 3,
      placeholderCount: 0,
      tallCards: true
    })
    mounts.push(multi)
    await nextTick()
    const ol = multi.root.querySelector('[data-testid="candidates"]') as HTMLElement
    expect(ol?.classList.contains('assistant-turn-candidates--sane-geometry')).toBe(false)
    expect(ol?.classList.contains('assistant-turn-candidates--sane-geometry-floor')).toBe(true)
    expect(ol?.classList.contains('assistant-turn-candidates--sane-screening')).toBe(false)
    // jsdom 不解析 calc min-height 为 px；地板语义由类名 + 源码契约钉死
    expect(getComputedStyle(ol).minHeight).not.toBe('0px')
  })

  it('pending→retain 多卡：pending 定高锁 → multi 地板类（禁卸锁骤坍）', async () => {
    const pending = mountNeighborhoodFixture({
      pending: true,
      retain: false,
      cardCount: 0,
      placeholderCount: 5,
      tallCards: false
    })
    mounts.push(pending)
    await nextTick()
    const multi = mountNeighborhoodFixture({
      pending: false,
      retain: true,
      cardCount: 4,
      placeholderCount: 0,
      tallCards: false
    })
    mounts.push(multi)
    await nextTick()

    const pendingOl = pending.root.querySelector('[data-testid="candidates"]') as HTMLElement
    const multiOl = multi.root.querySelector('[data-testid="candidates"]') as HTMLElement
    expect(pendingOl.classList.contains('assistant-turn-candidates--sane-geometry')).toBe(true)
    expect(multiOl.classList.contains('assistant-turn-candidates--sane-geometry')).toBe(false)
    expect(multiOl.classList.contains('assistant-turn-candidates--sane-geometry-floor')).toBe(true)
    // pending 定高与 floor 同预算表达式（源码）；此处钉 fixture CSS 同 calc
    expect(getComputedStyle(pendingOl).height).not.toBe('0px')
    expect(getComputedStyle(multiOl).minHeight).toBe(getComputedStyle(pendingOl).height)
  })

  it('理解行：有卡即挂；空/满盒高表达式恒等（源码 + fixture）', async () => {
    const emptyLead = mountNeighborhoodFixture({
      pending: false,
      retain: false,
      cardCount: 2,
      placeholderCount: 0,
      tallCards: false
    })
    mounts.push(emptyLead)
    await nextTick()
    const lead = emptyLead.root.querySelector(
      '[data-testid="assistant-turn-leading"]'
    ) as HTMLElement
    expect(lead).toBeTruthy()
    const emptyH = getComputedStyle(lead).height
    expect(emptyH).not.toBe('0px')
    expect(emptyH).not.toBe('auto')
    lead.textContent = 'Heard as · long chip · another · wrap would grow without lock'
    await nextTick()
    expect(getComputedStyle(lead).height).toBe(emptyH)
    expect(getComputedStyle(lead).maxHeight).toBe(emptyH)
  })

  it('源码：sane-geometry 固定 height；floor 同预算 min-height；理解行定高；邻域 turn 禁 cv 低估', () => {
    const conv = readConv()
    expect(conv).toMatch(
      /\.assistant-turn-candidates--sane-geometry\s*\{[\s\S]*?height:\s*calc\(\s*4\.5rem\s*\*\s*5/
    )
    expect(conv).toMatch(
      /\.assistant-turn-candidates--sane-geometry-floor\s*\{[\s\S]*?min-height:\s*calc\(\s*4\.5rem\s*\*\s*5/
    )
    expect(conv).toMatch(/usesSaneCandidateGeometryFloor/)
    expect(conv).toMatch(/assistant-turn-candidates--sane-screening/)
    expect(conv).toMatch(
      /\.assistant-turn-candidates--sane-screening\s*>\s*li[\s\S]*?max-height:\s*4\.5rem/
    )
    const geoBlock = conv.match(/\.assistant-turn-candidates--sane-geometry\s*\{[^}]*\}/)?.[0]
    expect(geoBlock).toBeTruthy()
    expect(geoBlock).toMatch(/\bheight:\s*calc/)
    // 禁只写 min-height 不定高（初筛大卡仍可撑破）
    expect(geoBlock).not.toMatch(/min-height:\s*calc\(\s*4\.5rem\s*\*\s*5/)
    expect(conv).toMatch(
      /\.assistant-turn-leading\s*\{[\s\S]*?height:\s*calc\(\s*var\(--text-caption\)\s*\*\s*var\(--leading-snug\)\s*\)/
    )
    expect(conv).toMatch(/\.assistant-turn-leading\s*\{[\s\S]*?contain:\s*size\s+layout/)
    expect(conv).toMatch(/\.assistant-turn-leading\s*\{[\s\S]*?flex-wrap:\s*nowrap/)
    expect(conv).toMatch(/data-testid="assistant-turn-leading"/)
    expect(conv).toMatch(
      /\.conversation-turn--assistant:has\(\[data-recall-neighborhood-anchor\]\)\s*\{[\s\S]*?content-visibility:\s*visible/
    )
    // 四轮机制：candidates 预留 = height 定高 + 残差 token（禁仅 min-height）
    expect(conv).toMatch(/usesCandidatesChromeReserve/)
    expect(conv).toMatch(/assistant-turn-candidates--chrome-reserve/)
    expect(conv).toMatch(
      /--recall-candidate-slot-top:\s*calc\([\s\S]*?var\(--leading-relaxed\)\s*\*\s*4/
    )
    expect(conv).toMatch(
      /--recall-candidate-slot-compact:\s*calc\([\s\S]*?var\(--text-meta\)\s*\*\s*var\(--leading-relaxed\)\s*\*\s*2/
    )
    expect(conv).toMatch(/--recall-candidate-residual-note-top/)
    expect(conv).toMatch(/--recall-candidate-residual-open-source/)
    expect(conv).toMatch(/data-cls-chrome-reserve/)
    {
      const reserveBlock = conv.match(
        /\.assistant-turn-candidates--chrome-reserve\s*\{[\s\S]*?\n\}/
      )?.[0]
      expect(reserveBlock).toBeTruthy()
      expect(reserveBlock).toMatch(/\bheight:\s*calc\(/)
      expect(reserveBlock).toMatch(/overflow:\s*hidden/)
      expect(reserveBlock).not.toMatch(/^\s*min-height:\s*calc\(/m)
    }
    expect(conv).not.toMatch(/--recall-candidate-slot-top,\s*9rem/)
    expect(conv).toMatch(/--recall-candidates-n/)
  })

  it('空槽→填充：三件套高度恒等（定高只填充，禁撑高）', async () => {
    const empty = mountNeighborhoodFixture({
      pending: false,
      retain: false,
      cardCount: 2,
      placeholderCount: 0,
      tallCards: false
    })
    mounts.push(empty)
    await nextTick()

    const filledRoot = document.createElement('div')
    document.body.appendChild(filledRoot)
    const style = document.createElement('style')
    style.textContent = SLOT_CSS
    filledRoot.appendChild(style)
    const filledApp = createApp({
      setup() {
        return () =>
          h('div', { class: 'fixture' }, [
            h(
              'div',
              {
                class: 'assistant-turn-show-more',
                'data-testid': 'assistant-turn-show-more'
              },
              [h('button', { class: 'toggle' }, 'Show more matches')]
            ),
            h(
              'div',
              {
                class: 'assistant-turn-copy assistant-turn-copy--after-cards',
                'data-testid': 'assistant-turn-after-cards'
              },
              'Line one of framing copy.\nLine two keeps going with extra words that must clamp and never raise the reserved box height.'
            ),
            h(
              'div',
              {
                class: 'assistant-turn-quick-feedback',
                'data-testid': 'assistant-turn-quick-feedback'
              },
              [
                h('span', { class: 'pill' }, 'narrower topic'),
                h('span', { class: 'pill' }, 'different host'),
                h('span', { class: 'pill' }, 'try another')
              ]
            )
          ])
      }
    })
    filledApp.mount(filledRoot)
    mounts.push({ app: filledApp, root: filledRoot })
    await nextTick()

    for (const id of [
      'assistant-turn-show-more',
      'assistant-turn-after-cards',
      'assistant-turn-quick-feedback'
    ] as const) {
      const a = empty.root.querySelector(`[data-testid="${id}"]`) as HTMLElement
      const b = filledRoot.querySelector(`[data-testid="${id}"]`) as HTMLElement
      expect(a).toBeTruthy()
      expect(b).toBeTruthy()
      expect(b.getBoundingClientRect().height).toBe(a.getBoundingClientRect().height)
    }
  })

  it('源码：三件套 box-sizing + min/max 同高 + contain:size；after-cards 覆盖 pre-wrap', () => {
    const conv = readConv()
    for (const sel of [
      '\\.assistant-turn-copy--after-cards',
      '\\.assistant-turn-quick-feedback',
      '\\.assistant-turn-show-more'
    ]) {
      expect(conv).toMatch(new RegExp(`${sel}\\s*\\{[\\s\\S]*?box-sizing:\\s*border-box`))
      expect(conv).toMatch(new RegExp(`${sel}\\s*\\{[\\s\\S]*?min-height:\\s*calc`))
      expect(conv).toMatch(new RegExp(`${sel}\\s*\\{[\\s\\S]*?max-height:\\s*calc`))
      expect(conv).toMatch(new RegExp(`${sel}\\s*\\{[\\s\\S]*?contain:\\s*size\\s+layout`))
    }
    expect(conv).toMatch(/\.assistant-turn-copy--after-cards\s*\{[\s\S]*?white-space:\s*normal/)
  })
})
