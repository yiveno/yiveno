/**
 * 回合几何时间线：差分归因 + fixture 阶段推挤源（禁盲钉；先仪器后定点修）。
 */
import { afterEach, describe, expect, it } from 'vitest'

import {
  captureRoundGeometrySnapshot,
  clearRoundGeometryTimeline,
  diffRoundGeometry,
  formatRoundGeometryDiffLine,
  formatRoundGeometrySnapshotLine,
  getRoundGeometryTimeline,
  type RoundGeometrySnapshot
} from '@/infrastructure/debug/cls-probe/cls-round-geometry-timeline'

function rect(top: number, height: number, present = true) {
  return { present, top, height }
}

function snap(
  partial: Partial<RoundGeometrySnapshot> & Pick<RoundGeometrySnapshot, 'stage' | 't'>
): RoundGeometrySnapshot {
  return {
    turn: rect(0, 400),
    pending: rect(0, 0, false),
    leading: rect(10, 16),
    candidates: rect(30, 200),
    showMore: rect(240, 40),
    afterCards: rect(290, 40),
    quickFeedback: rect(340, 36),
    saneLock: false,
    saneFloor: false,
    chromeReserve: true,
    cardCount: 4,
    cardHeights: [200, 0, 0, 0],
    reservePx: 328,
    reserveKind: 'height',
    reserveOn: 'ol',
    contentPx: 328,
    overrunPx: 0,
    contentOverrunPx: 0,
    chromeMounted: true,
    reserveMounted: true,
    orderOk: true,
    scrollRegionTop: 0,
    bodyScrollTop: 0,
    ...partial
  }
}

describe('cls-round-geometry-timeline · 差分归因', () => {
  it('候选区长高且三槽下移 → pushSource=candidates', () => {
    const prev = snap({ stage: 'cards_first_frame', t: 1, candidates: rect(30, 200) })
    const next = snap({
      stage: 'cards_settled',
      t: 2,
      candidates: rect(30, 360),
      showMore: rect(400, 40),
      afterCards: rect(450, 40),
      quickFeedback: rect(500, 36),
      turn: rect(0, 560)
    })
    const diff = diffRoundGeometry(prev, next)
    expect(diff.chromeTopDelta).toBeGreaterThan(50)
    expect(diff.heightDeltas.candidates).toBe(160)
    expect(diff.pushSource).toBe('candidates')
    expect(formatRoundGeometryDiffLine(diff)).toContain('pushSource=candidates')
  })

  it('理解行长高推三槽 → pushSource=leading', () => {
    const prev = snap({ stage: 'chrome_mount', t: 1, leading: rect(10, 16) })
    const next = snap({
      stage: 'understanding_row',
      t: 2,
      leading: rect(10, 48),
      candidates: rect(62, 200),
      showMore: rect(272, 40),
      afterCards: rect(322, 40),
      quickFeedback: rect(372, 36)
    })
    const diff = diffRoundGeometry(prev, next)
    expect(diff.pushSource).toBe('leading')
  })

  it('retain 锁卸候选坍缩 → 三槽上移 pushSource=candidates', () => {
    const prev = snap({
      stage: 'cards_first_frame',
      t: 1,
      saneLock: true,
      candidates: rect(30, 392),
      showMore: rect(430, 40),
      afterCards: rect(480, 40),
      quickFeedback: rect(530, 36)
    })
    const next = snap({
      stage: 'retain_unlock',
      t: 2,
      saneLock: false,
      saneFloor: false,
      candidates: rect(30, 200),
      showMore: rect(240, 40),
      afterCards: rect(290, 40),
      quickFeedback: rect(340, 36)
    })
    const diff = diffRoundGeometry(prev, next)
    expect(diff.chromeTopDelta).toBeLessThan(-50)
    expect(diff.pushSource).toBe('candidates')
  })

  it('三槽自身定高不变且上方无 Δh → pushSource null', () => {
    const prev = snap({ stage: 'chrome_mount', t: 1 })
    const next = snap({
      stage: 'mutation',
      t: 2,
      // 仅改文案类、几何不变
      showMore: rect(240, 40),
      afterCards: rect(290, 40),
      quickFeedback: rect(340, 36)
    })
    const diff = diffRoundGeometry(prev, next)
    expect(diff.chromeTopDelta).toBe(0)
    expect(diff.pushSource).toBeNull()
  })
})

describe('cls-round-geometry-timeline · fixture 阶段（显式 px）', () => {
  const roots: HTMLElement[] = []

  afterEach(() => {
    clearRoundGeometryTimeline()
    expect(getRoundGeometryTimeline()).toEqual([])
    for (const r of roots.splice(0)) {
      r.remove()
    }
  })

  function mountStages(): {
    root: HTMLElement
    setStage: (kind: 'pending' | 'first' | 'settled' | 'unlock_collapse') => void
  } {
    const root = document.createElement('div')
    root.className = 'conversation-list'
    document.body.appendChild(root)
    roots.push(root)
    const style = document.createElement('style')
    style.textContent = `
      .conversation-turn--assistant { position: relative; }
      .assistant-turn--pending { height: 24px; }
      .assistant-turn-leading { height: 16px; overflow: hidden; }
      .assistant-turn-candidates { box-sizing: border-box; }
      .assistant-turn-candidates.short { height: 200px; }
      .assistant-turn-candidates.tall { height: 360px; }
      .assistant-turn-candidates.locked { height: 392px; }
      .assistant-turn-candidates.collapsed { height: 200px; }
      .assistant-turn-show-more,
      .assistant-turn-copy--after-cards,
      .assistant-turn-quick-feedback { height: 40px; }
    `
    root.appendChild(style)

    const turn = document.createElement('div')
    turn.className = 'conversation-turn conversation-turn--assistant'
    root.appendChild(turn)

    function setStage(kind: 'pending' | 'first' | 'settled' | 'unlock_collapse'): void {
      turn.replaceChildren()
      if (kind === 'pending') {
        const pending = document.createElement('div')
        pending.className = 'assistant-turn assistant-turn--pending'
        turn.appendChild(pending)
        return
      }
      const neighborhood = document.createElement('div')
      neighborhood.setAttribute('data-recall-neighborhood-anchor', '')
      const leading = document.createElement('div')
      leading.setAttribute('data-testid', 'assistant-turn-leading')
      leading.className = 'assistant-turn-leading'
      neighborhood.appendChild(leading)
      const block = document.createElement('div')
      block.className = 'assistant-turn-candidates-block'
      const ol = document.createElement('ol')
      ol.className = 'assistant-turn-candidates'
      ol.setAttribute('data-testid', 'assistant-turn-candidates')
      if (kind === 'first') {
        ol.classList.add('short')
        ol.classList.add('assistant-turn-candidates--sane-geometry')
        for (let i = 0; i < 4; i += 1) {
          ol.appendChild(document.createElement('li'))
        }
      } else if (kind === 'settled') {
        ol.classList.add('tall')
        for (let i = 0; i < 4; i += 1) {
          ol.appendChild(document.createElement('li'))
        }
      } else {
        ol.classList.add('collapsed')
        for (let i = 0; i < 4; i += 1) {
          ol.appendChild(document.createElement('li'))
        }
      }
      block.appendChild(ol)
      const showMore = document.createElement('div')
      showMore.className = 'assistant-turn-show-more'
      showMore.setAttribute('data-testid', 'assistant-turn-show-more')
      block.appendChild(showMore)
      neighborhood.appendChild(block)
      turn.appendChild(neighborhood)
      const after = document.createElement('div')
      after.className = 'assistant-turn-copy assistant-turn-copy--after-cards'
      after.setAttribute('data-testid', 'assistant-turn-after-cards')
      turn.appendChild(after)
      const fb = document.createElement('div')
      fb.className = 'assistant-turn-quick-feedback'
      fb.setAttribute('data-testid', 'assistant-turn-quick-feedback')
      turn.appendChild(fb)
    }

    return { root, setStage }
  }

  it('时间线证据：cards_first→settled 候选长高 = 三槽下移源', () => {
    const { root, setStage } = mountStages()
    setStage('first')
    const a = captureRoundGeometrySnapshot(root, 'cards_first_frame', 10)
    expect(a.cardCount).toBe(4)
    expect(a.showMore.present).toBe(true)
    expect(formatRoundGeometrySnapshotLine(a)).toContain('stage=cards_first_frame')

    setStage('settled')
    const b = captureRoundGeometrySnapshot(root, 'cards_settled', 20)
    const diff = diffRoundGeometry(a, b)
    // jsdom 可能量不到 height；若量到则必须归因 candidates
    if (a.candidates.height > 0 && b.candidates.height > a.candidates.height) {
      expect(diff.pushSource).toBe('candidates')
      expect(diff.chromeTopDelta).toBeGreaterThan(0)
    } else {
      // 无布局引擎时仍可用合成矩形路径（上 describe）作证据；此处钉采集字段
      expect(b.stage).toBe('cards_settled')
      expect(b.cardCount).toBe(4)
      expect(diff.heightDeltas.candidates).toBeDefined()
    }
  })

  it('合成证据（强制 px）：候选 +160 → pushSource=candidates（本批根因锚）', () => {
    // 不依赖 jsdom 布局：用 capture 后覆写 rect 语义等价于真机量到的 Δ
    const prev = snap({
      stage: 'cards_first_frame',
      t: 1,
      candidates: rect(80, 200),
      showMore: rect(290, 40),
      afterCards: rect(340, 40),
      quickFeedback: rect(390, 36),
      reservePx: 328,
      overrunPx: 0
    })
    const next = snap({
      stage: 'cards_settled',
      t: 2,
      candidates: rect(80, 360),
      showMore: rect(450, 40),
      afterCards: rect(500, 40),
      quickFeedback: rect(550, 36),
      reservePx: 328,
      overrunPx: 32,
      cardHeights: [120, 110, 100]
    })
    const diff = diffRoundGeometry(prev, next)
    expect(diff.pushSource).toBe('candidates')
    expect(diff.heightDeltas.candidates).toBe(160)
    expect(diff.chromeTopDelta).toBe(160)
    expect(diff.overrunPx).toBe(32)
    expect(formatRoundGeometryDiffLine(diff)).toContain('overrun=32.0')
  })
})

describe('cls-round-geometry-timeline · 槽高 token 实测（对齐 chrome-reserve）', () => {
  /** 与 RecallResultCard + brand token 同构（含四轮残差段；禁盲加 rem） */
  function structuralSlotPx(kind: 'top' | 'compact'): number {
    const space = { '2xs': 4, xs: 8, sm: 12, lg: 24, xl: 32 }
    const text = { body: 14, meta: 13, caption: 12 }
    const lead = { snug: 1.4, relaxed: 1.5 }
    const padTop = space.xs + space.lg + space['2xs']
    const padBottom = space.sm
    const borderY = 2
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
    const openSource = space.xl
    return borderY + padTop + padBottom + title + body + reason + provenance + note + openSource
  }

  it('二轮 9rem/5.25rem 相对结构槽高低估；三卡 overrun≈259（残余 CLS 量级）', () => {
    const top = structuralSlotPx('top')
    const compact = structuralSlotPx('compact')
    const oldTop = 9 * 16
    const oldCompact = 5.25 * 16
    expect(top).toBeGreaterThan(oldTop)
    expect(compact).toBeGreaterThan(oldCompact)
    const n = 3
    const oldReserve = oldTop + (n - 1) * oldCompact + (n - 1) * 8
    const actual = top + (n - 1) * compact + (n - 1) * 8
    const overrun = actual - oldReserve
    // 含残差后差额更大；仍证明旧 rem 盲预算不够
    expect(overrun).toBeGreaterThan(200)
  })

  it('源码：chrome-reserve = height 定高 + 残差 token；禁仅 min-height / 禁 9rem 盲预算', async () => {
    const { readFileSync } = await import('node:fs')
    const { join, dirname } = await import('node:path')
    const { fileURLToPath } = await import('node:url')
    const here = dirname(fileURLToPath(import.meta.url))
    const timeline = readFileSync(join(here, 'cls-round-geometry-timeline.ts'), 'utf8')
    expect(timeline).toMatch(/schedulePaintAlignedSample/)
    expect(timeline).toMatch(/scrollRegionTop/)
    expect(timeline).toMatch(/bodyScrollTop/)
    expect(timeline).toMatch(/requestAnimationFrame/)
    const conv = readFileSync(
      join(here, '../../../pages/sidepanel/components/RecallConversation.vue'),
      'utf8'
    )
    expect(conv).toMatch(
      /\.assistant-turn-candidates--chrome-reserve\s*\{[\s\S]*?--recall-candidate-slot-top:\s*calc\(/
    )
    expect(conv).toMatch(
      /--recall-candidate-slot-top:\s*calc\([\s\S]*?var\(--text-body\)\s*\*\s*var\(--leading-relaxed\)\s*\*\s*4/
    )
    expect(conv).toMatch(
      /--recall-candidate-slot-compact:\s*calc\([\s\S]*?var\(--text-meta\)\s*\*\s*var\(--leading-relaxed\)\s*\*\s*2/
    )
    expect(conv).toMatch(/--recall-candidate-residual-note-top/)
    expect(conv).toMatch(/--recall-candidate-residual-note-compact/)
    expect(conv).toMatch(/--recall-candidate-residual-open-source/)
    const block = conv.match(/\.assistant-turn-candidates--chrome-reserve\s*\{[\s\S]*?\n\}/)?.[0]
    expect(block).toBeTruthy()
    expect(block).toMatch(/\bheight:\s*calc\(/)
    expect(block).toMatch(/overflow:\s*hidden/)
    expect(block).toMatch(/contain:\s*size\s+layout/)
    expect(block).toMatch(/align-content:\s*start/)
    expect(block).toMatch(/overflow-anchor:\s*none/)
    // 禁仅 min-height 作预留（可顶开）
    expect(block).not.toMatch(/^\s*min-height:\s*calc\(/m)
    expect(conv).toMatch(/data-cls-chrome-reserve/)
    // 六轮 / card-gap：SANE 窗口定高 + settled 释放 + 三槽锚定；直达 ready 不挂
    expect(conv).toMatch(/CHROME_RESERVE_RELEASE_MS\s*=\s*64/)
    expect(conv).toMatch(/scheduleChromeReserveRelease/)
    expect(conv).toMatch(
      /function usesCandidatesChromeReserve\(turn: AssistantTurn\): boolean \{[\s\S]*?saneFusionPending \|\| turn\.saneGeometryRetain/
    )
    expect(conv).toMatch(/data-cls-chrome-anchor/)
    // 旧盲预算
    expect(conv).not.toMatch(/--recall-candidate-slot-top,\s*9rem/)
    expect(conv).not.toMatch(/--recall-candidate-slot-compact,\s*5\.25rem/)
  })

  it('合成：reserveKind=height 且 orderOk；shift 行含机制字段', () => {
    const s = snap({ stage: 'shift_correlate', t: 9 })
    expect(s.reserveKind).toBe('height')
    expect(s.orderOk).toBe(true)
    const line = formatRoundGeometrySnapshotLine(s)
    expect(line).toContain('reserveKind=height')
    expect(line).toContain('orderOk=1')
    expect(line).toContain('scrollRegionTop=')
    expect(line).toContain('bodyScrollTop=')
    const prev = snap({
      stage: 'cards_first_frame',
      t: 1,
      scrollRegionTop: 48,
      bodyScrollTop: 10
    })
    const next = snap({
      stage: 'shift_correlate',
      t: 2,
      candidates: rect(30, 360),
      showMore: rect(400, 40),
      afterCards: rect(450, 40),
      quickFeedback: rect(500, 36),
      overrunPx: 0,
      contentOverrunPx: 40,
      contentPx: 400,
      scrollRegionTop: 48,
      bodyScrollTop: 40
    })
    const diff = diffRoundGeometry(prev, next)
    expect(formatRoundGeometryDiffLine(diff)).toContain('reserveKind=height')
    expect(formatRoundGeometryDiffLine(diff)).toContain('contentOver=40.0')
    expect(diff.bodyScrollTopDelta).toBe(30)
    expect(diff.scrollRegionTopDelta).toBe(0)
    expect(formatRoundGeometryDiffLine(diff)).toContain('bodyScrollTopΔ=30.0')
  })
})
