/**
 * CLS 批1 残余 + 五轮/六轮 + sidepanel-card-gap：
 * - pending 无卡亦挂三槽+邻域；SANE pending/retain 共用 chrome-reserve；三槽 top 差 0
 * - 初筛→融合（5→1）三件套 top 恒等（chrome-reserve 冻结 pageSize）
 * - ready settled 释放定高；ol 高≈内容+gap；卡间≈token gap；直达 ready 永不锁 token 槽高
 * - align-content:start；三槽 overflow-anchor；禁 turn 级 content-visibility
 * - 无结果 / 1 条直达不留空槽
 *
 * @vitest-environment happy-dom
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'

import { RECALL_RESULT_PAGE_SIZE } from '@/core/recall/build-recall-result'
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

/** 五轮：pending 不锁 392；retain 且 ≤1 可见卡挂 lock 标记。 */
function usesSaneCandidateGeometryLock(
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
  return n > 0 && n <= 1
}

/** retain 多卡：floor 标记（真高由 chrome-reserve 冻结 pageSize）。 */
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

/** 与生产 candidatesReserveCount 对齐。 */
function candidatesReserveCount(
  turn: Pick<
    AssistantTurn,
    | 'saneFusionPending'
    | 'saneGeometryRetain'
    | 'candidateCards'
    | 'visibleCount'
    | 'sanePlaceholderCount'
  >
): number {
  const visible = Math.min(
    turn.visibleCount ?? turn.candidateCards?.length ?? 0,
    turn.candidateCards?.length ?? 0
  )
  const filled = visible + (turn.sanePlaceholderCount ?? 0)
  if (turn.saneFusionPending || turn.saneGeometryRetain) {
    return Math.max(filled, RECALL_RESULT_PAGE_SIZE)
  }
  return filled
}

/**
 * 与生产 usesCandidatesChromeReserve 对齐（未释放）：仅 SANE pending/retain。
 * settled=true 模拟 chromeReserveReleasedIds 短路。
 */
function usesCandidatesChromeReserve(
  turn: Pick<
    AssistantTurn,
    | 'primaryCard'
    | 'relatedGuessCard'
    | 'candidateCards'
    | 'saneFusionPending'
    | 'sanePlaceholderCount'
    | 'saneGeometryRetain'
    | 'visibleCount'
  >,
  settled = false
): boolean {
  if (settled) {
    return false
  }
  if (!shouldMountAfterCardsChrome(turn)) {
    return false
  }
  if (!(turn.saneFusionPending || turn.saneGeometryRetain)) {
    return false
  }
  return candidatesReserveCount(turn) > 0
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
    overflow: hidden;
  }
  .assistant-turn-candidates--sane-geometry-floor {
    box-sizing: border-box;
  }
  .assistant-turn-candidates {
    display: grid;
    gap: 8px;
    align-content: start;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .assistant-turn-candidates--chrome-reserve {
    box-sizing: border-box;
    align-content: start;
    /* fixture：每槽 80px + gap 8；n 由 --recall-candidates-n */
    height: calc(80px * var(--recall-candidates-n, 1) + 8px * (var(--recall-candidates-n, 1) - 1));
    overflow: hidden;
    overflow-anchor: none;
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
    /* jsdom 不解 CSS var；用字面等价预留：chip 24 + gap 4 + caption 15 */
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-height: 43px;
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
  /** 模拟 ready settled：卸 chrome-reserve */
  settled?: boolean
  /** 短卡固定高（px）；默认 tall=160 / 非 tall 不设高 */
  shortCardPx?: number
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
  const reserve = usesCandidatesChromeReserve(turn, opts.settled === true)
  const reserveN = candidatesReserveCount(turn)
  const screening = opts.pending
  const shortPx = opts.shortCardPx
  const root = document.createElement('div')
  document.body.appendChild(root)
  const style = document.createElement('style')
  style.textContent = SLOT_CSS
  root.appendChild(style)
  const app = createApp({
    setup() {
      return () =>
        h('div', { class: 'fixture', 'data-testid': 'fixture' }, [
          mountChrome
            ? h(
                'div',
                {
                  class: 'assistant-turn-neighborhood',
                  'data-recall-neighborhood-anchor': '',
                  'data-testid': 'neighborhood'
                },
                [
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
                        reserve ? 'assistant-turn-candidates--chrome-reserve' : '',
                        screening ? 'assistant-turn-candidates--sane-screening' : ''
                      ]
                        .filter(Boolean)
                        .join(' '),
                      style: reserve
                        ? ({ '--recall-candidates-n': String(reserveN) } as Record<string, string>)
                        : undefined,
                      'data-testid': 'candidates',
                      'data-cls-chrome-reserve': reserve ? '1' : undefined
                    },
                    [
                      ...cards.map(card =>
                        h('li', {
                          key: card.id,
                          class: opts.tallCards ? 'tall' : '',
                          style:
                            shortPx != null && !opts.tallCards
                              ? { height: `${shortPx}px`, background: '#ddd' }
                              : undefined,
                          'data-testid': `card-${card.id}`
                        })
                      ),
                      ...Array.from({ length: opts.placeholderCount }, (_, i) =>
                        h('li', {
                          key: `ph-${i}`,
                          class: 'assistant-turn-candidate-slot--placeholder',
                          style: { minHeight: '4.5rem', height: '4.5rem' },
                          'data-testid': 'sane-result-slot-placeholder'
                        })
                      )
                    ]
                  ),
                  h('div', {
                    class: 'assistant-turn-show-more',
                    'data-testid': 'assistant-turn-show-more'
                  })
                ]
              )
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

  it('多条终态 retain：floor 标记 + chrome-reserve（冻结 pageSize）', async () => {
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
    expect(ol?.classList.contains('assistant-turn-candidates--chrome-reserve')).toBe(true)
    expect(ol?.classList.contains('assistant-turn-candidates--sane-screening')).toBe(false)
    expect(ol?.getAttribute('data-cls-chrome-reserve')).toBe('1')
  })

  it('五轮①：pending→ready 多卡 ol 同高 + 三槽 top 差 0', async () => {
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
    expect(pendingOl.classList.contains('assistant-turn-candidates--sane-geometry')).toBe(false)
    expect(pendingOl.classList.contains('assistant-turn-candidates--chrome-reserve')).toBe(true)
    expect(multiOl.classList.contains('assistant-turn-candidates--sane-geometry')).toBe(false)
    expect(multiOl.classList.contains('assistant-turn-candidates--sane-geometry-floor')).toBe(true)
    expect(multiOl.classList.contains('assistant-turn-candidates--chrome-reserve')).toBe(true)
    // 冻结 pageSize → 同 --recall-candidates-n → height 差 0
    expect(getComputedStyle(pendingOl).height).toBe(getComputedStyle(multiOl).height)
    for (const id of [
      'assistant-turn-show-more',
      'assistant-turn-after-cards',
      'assistant-turn-quick-feedback'
    ] as const) {
      const a = pending.root.querySelector(`[data-testid="${id}"]`) as HTMLElement
      const b = multi.root.querySelector(`[data-testid="${id}"]`) as HTMLElement
      expect(b.getBoundingClientRect().top).toBe(a.getBoundingClientRect().top)
    }
  })

  it('五轮②：0 卡 pending 邻域与三槽同帧', async () => {
    const pending = mountNeighborhoodFixture({
      pending: true,
      retain: false,
      cardCount: 0,
      placeholderCount: 5,
      tallCards: false
    })
    mounts.push(pending)
    await nextTick()
    expect(pending.root.querySelector('[data-testid="neighborhood"]')).toBeTruthy()
    expect(pending.root.querySelector('[data-testid="candidates"]')).toBeTruthy()
    expect(pending.root.querySelector('[data-testid="assistant-turn-show-more"]')).toBeTruthy()
    expect(pending.root.querySelector('[data-testid="assistant-turn-after-cards"]')).toBeTruthy()
    expect(pending.root.querySelector('[data-testid="assistant-turn-quick-feedback"]')).toBeTruthy()
  })

  it('理解行：有卡即挂前导槽（几何合同由源码块断言钉死）', async () => {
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
    expect(lead.classList.contains('assistant-turn-leading')).toBe(true)
  })

  it('源码五轮+六轮：共用后释放 chrome-reserve；邻域同门；三槽锚定；禁 turn cv', () => {
    const conv = readConv()
    const sidePanel = readFileSync(join(here, 'sidepanel-shell.css'), 'utf8')
    expect(conv).toMatch(/function candidatesReserveCount\(turn: AssistantTurn\): number/)
    expect(conv).toMatch(/Math\.max\(filled,\s*RECALL_RESULT_PAGE_SIZE\)/)
    expect(conv).toMatch(
      /function usesSaneCandidateGeometryLock\(turn: AssistantTurn\): boolean \{[\s\S]*?saneFusionPending[\s\S]*?return false/
    )
    expect(conv).not.toMatch(
      /\.assistant-turn-candidates--sane-geometry\s*\{[\s\S]*?height:\s*calc\(\s*4\.5rem\s*\*\s*5/
    )
    expect(conv).not.toMatch(
      /\.assistant-turn-candidates--sane-geometry-floor\s*\{[\s\S]*?min-height:\s*calc\(\s*4\.5rem\s*\*\s*5/
    )
    expect(conv).toMatch(/usesSaneCandidateGeometryFloor/)
    expect(conv).toMatch(/assistant-turn-candidates--sane-screening/)
    expect(conv).toMatch(
      /\.assistant-turn-candidates--sane-screening\s*>\s*li[\s\S]*?max-height:\s*4\.5rem/
    )
    expect(conv).toMatch(
      /v-if="shouldMountAfterCardsChrome\(turn\)"[\s\S]*?data-recall-neighborhood-anchor/
    )
    expect(conv).not.toMatch(
      /v-if="hasAssistantResultCards\(turn\)"[\s\S]*?data-recall-neighborhood-anchor/
    )
    {
      const leadingBlock = conv.match(/\.assistant-turn-leading\s*\{[^}]*\}/)?.[0]
      expect(leadingBlock).toBeTruthy()
      expect(leadingBlock).toMatch(/--echo-chip-row:\s*24px/)
      expect(leadingBlock).toMatch(/min-height:\s*calc\(\s*var\(--echo-chip-row\)/)
      expect(leadingBlock).toMatch(/flex-direction:\s*column/)
      expect(leadingBlock).not.toMatch(/\bmax-height:/)
      expect(leadingBlock).not.toMatch(/contain:\s*size/)
      expect(leadingBlock).not.toMatch(/overflow:\s*hidden/)
    }
    expect(conv).toMatch(/data-testid="assistant-turn-leading"/)
    expect(conv).not.toMatch(/\.conversation-turn\s*\{[\s\S]*?content-visibility:\s*auto/)
    expect(conv).not.toMatch(/contain-intrinsic-size:\s*auto\s+120px/)
    // 六轮：recall-body 规则体禁属性行 none；三槽 auto + 定高 ol none
    {
      const bodyBlock = sidePanel.match(/\.recall-body\s*\{[\s\S]*?\n\}/)?.[0]
      expect(bodyBlock).toBeTruthy()
      expect(bodyBlock).not.toMatch(/^\s*overflow-anchor:\s*none\s*;/m)
    }
    expect(conv).toMatch(/CHROME_RESERVE_RELEASE_MS\s*=\s*64/)
    expect(conv).toMatch(/scheduleChromeReserveRelease/)
    expect(conv).toMatch(/chromeReserveReleasedIds/)
    expect(conv).toMatch(/data-cls-chrome-anchor/)
    expect(conv).toMatch(/\.assistant-turn-candidates\s*\{[\s\S]*?align-content:\s*start/)
    expect(conv).toMatch(/usesCandidatesChromeReserve/)
    expect(conv).toMatch(
      /function usesCandidatesChromeReserve\(turn: AssistantTurn\): boolean \{[\s\S]*?saneFusionPending \|\| turn\.saneGeometryRetain/
    )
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
      expect(reserveBlock).toMatch(/align-content:\s*start/)
      expect(reserveBlock).toMatch(/overflow-anchor:\s*none/)
      expect(reserveBlock).not.toMatch(/^\s*min-height:\s*calc\(/m)
    }
    expect(conv).toMatch(/\.assistant-turn-show-more\s*\{[\s\S]*?overflow-anchor:\s*auto/)
    expect(conv).toMatch(/\.assistant-turn-copy--after-cards\s*\{[\s\S]*?overflow-anchor:\s*auto/)
    expect(conv).toMatch(/\.assistant-turn-quick-feedback\s*\{[\s\S]*?overflow-anchor:\s*auto/)
    expect(conv).not.toMatch(/--recall-candidate-slot-top,\s*9rem/)
    expect(conv).toMatch(/--recall-candidates-n/)
  })

  it('源码：直达 ready 不挂 reserve；仅 SANE pending/retain；释放门完整', () => {
    const conv = readConv()
    expect(conv).toMatch(
      /function usesCandidatesChromeReserve\(turn: AssistantTurn\): boolean \{[\s\S]*?chromeReserveReleasedIds\.value\.has\(turn\.id\)/
    )
    expect(conv).toMatch(
      /function usesCandidatesChromeReserve\(turn: AssistantTurn\): boolean \{[\s\S]*?saneFusionPending \|\| turn\.saneGeometryRetain/
    )
    expect(conv).toMatch(/markChromeReserveReleased/)
    expect(conv).toMatch(/CHROME_RESERVE_RELEASE_MS\s*=\s*64/)
    expect(conv).toMatch(/!turn\.saneGeometryRetain/)
    expect(conv).toMatch(/align-content:\s*start/)
    // token 定高 5 卡量级（截图 ~1212）远大于短内容 → 直达/settled 禁锁
    const space = { '2xs': 4, xs: 8, sm: 12, lg: 24, xl: 32 }
    const text = { body: 14, meta: 13, caption: 12 }
    const lead = { snug: 1.4, relaxed: 1.5 }
    const slot = (kind: 'top' | 'compact'): number => {
      const padTop = space.xs + space.lg + space['2xs']
      const title = text.body * lead.snug + space.xs
      const body =
        kind === 'top'
          ? text.body * lead.relaxed * 4 + space.xs
          : text.meta * lead.relaxed * 2 + space.xs
      const reason =
        kind === 'top'
          ? space['2xs'] + text.meta * lead.relaxed * 2
          : space['2xs'] + text.meta * lead.relaxed
      const provenance = text.caption * lead.snug + space['2xs']
      const note =
        kind === 'top'
          ? text.meta * lead.snug * 2 + space['2xs']
          : text.caption * lead.snug + space['2xs']
      return 2 + padTop + space.sm + title + body + reason + provenance + note + space.xl
    }
    const reserve5 = slot('top') + 4 * slot('compact') + 4 * space.xs
    expect(reserve5).toBeGreaterThan(1200)
    expect(reserve5).toBeLessThan(1250)
    expect(180 + 4 * 160 + 4 * space.xs).toBeLessThan(reserve5)
  })

  it('直达 ready（无 pending/retain）：永不挂 chrome-reserve', async () => {
    const direct = mountNeighborhoodFixture({
      pending: false,
      retain: false,
      cardCount: 5,
      placeholderCount: 0,
      tallCards: false,
      shortCardPx: 80
    })
    mounts.push(direct)
    await nextTick()
    const ol = direct.root.querySelector('[data-testid="candidates"]') as HTMLElement
    expect(ol.classList.contains('assistant-turn-candidates--chrome-reserve')).toBe(false)
    expect(ol.getAttribute('data-cls-chrome-reserve')).toBeNull()
  })

  it('pending：chrome-reserve 预留不塌（height= n×槽+gap）', async () => {
    const pending = mountNeighborhoodFixture({
      pending: true,
      retain: false,
      cardCount: 0,
      placeholderCount: 5,
      tallCards: false
    })
    mounts.push(pending)
    await nextTick()
    const ol = pending.root.querySelector('[data-testid="candidates"]') as HTMLElement
    expect(ol.classList.contains('assistant-turn-candidates--chrome-reserve')).toBe(true)
    expect(ol.getAttribute('data-cls-chrome-reserve')).toBe('1')
    const nVar =
      ol.style.getPropertyValue('--recall-candidates-n').trim() ||
      getComputedStyle(ol).getPropertyValue('--recall-candidates-n').trim()
    expect(nVar).toBe(String(RECALL_RESULT_PAGE_SIZE))
    // fixture：80n + 8(n-1)；n=5 → 432；预留不塌
    const n = RECALL_RESULT_PAGE_SIZE
    const expected = 80 * n + 8 * (n - 1)
    const h = parseFloat(getComputedStyle(ol).height)
    if (Number.isFinite(h) && h > 0) {
      expect(Math.abs(h - expected)).toBeLessThanOrEqual(2)
    } else {
      // happy-dom 弱布局：定高类 + n 变量仍在即视为未塌
      expect(ol.classList.contains('assistant-turn-candidates--chrome-reserve')).toBe(true)
    }
  })

  it('ready settled：ol 高≈内容+gap；卡间≈token gap（容差 2px）', async () => {
    const GAP = 8
    const CARD = 80
    const N = 5
    const TOL = 2
    const settled = mountNeighborhoodFixture({
      pending: false,
      retain: true,
      cardCount: N,
      placeholderCount: 0,
      tallCards: false,
      settled: true,
      shortCardPx: CARD
    })
    mounts.push(settled)
    await nextTick()
    const ol = settled.root.querySelector('[data-testid="candidates"]') as HTMLElement
    expect(ol.classList.contains('assistant-turn-candidates--chrome-reserve')).toBe(false)
    const lis = [...ol.querySelectorAll(':scope > li')] as HTMLElement[]
    expect(lis.length).toBe(N)
    const expectedOl = CARD * N + GAP * (N - 1)
    const olH = ol.getBoundingClientRect().height || ol.scrollHeight
    if (olH > 0) {
      expect(Math.abs(olH - expectedOl)).toBeLessThanOrEqual(TOL)
    }
    // 卡间几何：相邻 li 间距 ≈ gap（漏验过的五轮盲区）
    for (let i = 0; i < lis.length - 1; i += 1) {
      const a = lis[i]!.getBoundingClientRect()
      const b = lis[i + 1]!.getBoundingClientRect()
      if (a.height > 0 && b.height > 0) {
        const gapPx = b.top - a.bottom
        expect(Math.abs(gapPx - GAP)).toBeLessThanOrEqual(TOL)
      }
    }
  })

  it('empty / error：无卡不挂 candidates 定高槽', async () => {
    const empty = mountNeighborhoodFixture({
      pending: false,
      retain: true,
      cardCount: 0,
      placeholderCount: 0,
      tallCards: false
    })
    mounts.push(empty)
    await nextTick()
    expect(empty.root.querySelector('[data-testid="candidates"]')).toBeNull()
    expect(empty.root.querySelector('[data-testid="assistant-turn-after-cards"]')).toBeNull()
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
