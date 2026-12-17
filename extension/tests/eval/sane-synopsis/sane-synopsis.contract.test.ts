/**
 * SANE synopsis 探针契约单测（零网络）：挂住 knip entry，并校验 synopsis 解析 / 抽样 / 去锚定。
 */
import { describe, expect, it } from 'vitest'
import { SEED, EXPECTED_CASES, END_ISO } from './lib/pipeline'
import { itemTitle, queryAwareExcerpt } from './lib/item-fields'
// 挂住 Phase 0 入口，避免 knip 报 unused file（不执行 run）
import { run as runPhase0 } from './phase0/run-phase0'
import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import { mulberry32, fisherYatesPerm, applyPerm } from './lib/sample.mjs'
import { buildSynopsisPrompt, formatSynopsisLine, applyLeaderGuard } from './lib/synopsis.mjs'
import {
  extractRuntimeSignals,
  fuseA0PrefixA1Fill,
  applyStrategy,
  applyS4AbstainGate,
  applyS4ProtectedSkip,
  applyS4Combo,
  RESCUE_ROUTERS,
  hitAt
} from './lib/offline-reagg.mjs'

describe('sane-synopsis contract', () => {
  it('pipeline 常量与 stage-removal 语料口径对齐', () => {
    expect(SEED).toBe(42)
    expect(EXPECTED_CASES).toBe(1040)
    expect(END_ISO).toBe('2026-11-28')
    expect(typeof runPhase0).toBe('function')
  })

  it('queryAwareExcerpt：重叠句优先，否则首句，截断 120', () => {
    const excerpt =
      'Unrelated opener. The retention policy for cloud recordings is 30 days. Trailing noise.'
    const hit = queryAwareExcerpt('cloud recording retention', excerpt, 120)
    expect(hit.toLowerCase()).toContain('retention')
    expect(hit.length).toBeLessThanOrEqual(120)
  })

  it('itemTitle 读 clues.title', () => {
    const item = createTextExcerptMemoryItem({
      ownerId: '00000000-0000-4000-8000-000000000001',
      sourceLocalProfileId: '00000000-0000-4000-8000-000000000002',
      payload: {
        selectedText: 'body text about retention policy',
        pageTitle: 'Page fallback'
      },
      clues: { title: 'Clues title wins' }
    })
    expect(itemTitle(item)).toBe('Clues title wins')
  })

  it('fisherYatesPerm：是置换且不同种子不同序', () => {
    const n = 12
    const p1 = fisherYatesPerm(n, mulberry32(10007))
    const p2 = fisherYatesPerm(n, mulberry32(20011))
    expect(p1).toHaveLength(n)
    expect([...p1].sort((a, b) => a - b)).toEqual([...Array(n).keys()])
    expect(p1).not.toEqual(p2)
    expect(p1.every((v, i) => v === i)).toBe(false)
    const src = Array.from({ length: n }, (_, i) => `c${i}`)
    expect(applyPerm(src, p1)).toHaveLength(n)
    expect(new Set(applyPerm(src, p1)).size).toBe(n)
  })

  it('synopsis 文本不含分/RRF/rrfRank；护栏按 leaderId 非呈现位', () => {
    const cands = [
      {
        id: 'a',
        type: 'text_excerpt',
        domain: 'ex.com',
        date: '2024-01-01',
        title: 'Alpha',
        note: '',
        excerpt: 'alpha body',
        keywordScore: 999,
        semanticCosine: 0.99,
        rrfRank: 1
      },
      {
        id: 'b',
        type: 'bookmark',
        domain: 'ex.com',
        date: '2024-02-01',
        title: 'Beta',
        note: 'n',
        excerpt: 'beta body',
        keywordScore: 1,
        semanticCosine: 0.1,
        rrfRank: 2
      }
    ]
    const line = formatSynopsisLine(cands[0]!, 'alpha', 1)
    expect(line).not.toMatch(/rrf|score|cosine|999|0\.99/i)
    const built = buildSynopsisPrompt('alpha', cands)
    const blob = built.messages.map(m => m.content).join('\n')
    expect(blob).not.toMatch(/rrfRank|keywordScore|semanticCosine/i)
    expect(built.idMap['1']).toBe('a')

    const guarded = applyLeaderGuard(['b', 'a'], { leaderId: 'a', protected: true }, false)
    expect(guarded[0]).toBe('a')
    const noop = applyLeaderGuard(['a', 'b'], { leaderId: 'a', protected: true }, false)
    expect(noop[0]).toBe('a')
    const off = applyLeaderGuard(['b', 'a'], { leaderId: 'a', protected: false }, false)
    expect(off[0]).toBe('b')
  })

  it('offline-reagg：分流信号不读 gold；融合保留 A0 top1', () => {
    const frozen = {
      keywordLeader: {
        leaderId: 'L',
        leaderScore: 40,
        margin: 20,
        protected: true
      },
      unionIds: ['a', 'b', 'c'],
      candidates: [
        { id: 'a', keywordScore: 10, semanticCosine: 0.9 },
        { id: 'b', keywordScore: 0, semanticCosine: 0.2 }
      ],
      goldId: 'SHOULD_NOT_APPEAR_IN_SIGNALS',
      fullRankStrict: 99
    }
    const signals = extractRuntimeSignals(frozen, { a0Top5: ['a', 'b'] })
    expect(signals.keywordLeaderProtected).toBe(true)
    expect(signals.keywordHitCount).toBe(1)
    expect(signals.a0Empty).toBe(false)
    expect(JSON.stringify(signals)).not.toMatch(/SHOULD_NOT_APPEAR|fullRankStrict|99/)

    expect(RESCUE_ROUTERS.not_protected.trigger(signals)).toBe(false)
    expect(
      RESCUE_ROUTERS.empty_or_kw_weak.trigger(
        extractRuntimeSignals(
          {
            ...frozen,
            keywordLeader: { ...frozen.keywordLeader, leaderScore: 5, protected: false }
          },
          { a0Top5: [] }
        )
      )
    ).toBe(true)

    const fused = fuseA0PrefixA1Fill(['a0', 'x'], ['a1', 'a0', 'a2'], false, 1)
    expect(fused[0]).toBe('a0')
    expect(fused).toEqual(['a0', 'a1', 'a2', 'x'])

    const s4 = applyStrategy(
      'S4:a0_top1_a1_fill',
      { a0Top5: ['a0'], a1Top5: ['a1'], abstain: false },
      signals
    )
    expect(s4.llmCall).toBe(1)
    expect(s4.rankedIds[0]).toBe('a0')
    expect(hitAt(['g', 'x'], 'g', 1)).toBe(true)
  })

  it('offline-reagg：abstain 门与 protected 跳过只读运行时信号', () => {
    const protSignals = extractRuntimeSignals({
      keywordLeader: { leaderId: 'L', leaderScore: 40, margin: 20, protected: true },
      unionIds: ['a'],
      candidates: [{ id: 'a', keywordScore: 40 }]
    })
    const weakSignals = extractRuntimeSignals({
      keywordLeader: { leaderId: null, leaderScore: 5, margin: 1, protected: false },
      unionIds: ['a'],
      candidates: [{ id: 'a', keywordScore: 5 }]
    })

    // abstain ∧ !protected → 诚实空
    const empty = applyS4AbstainGate(
      { a0Top5: ['a0', 'x'], a1Top5: ['a1'], abstain: true },
      weakSignals
    )
    expect(empty.mode).toBe('abstain_empty')
    expect(empty.rankedIds).toEqual([])
    expect(empty.llmCall).toBe(1)

    // abstain ∧ protected → 保留 top1
    const keep = applyS4AbstainGate(
      { a0Top5: ['a0', 'x'], a1Top5: ['a1'], abstain: true },
      protSignals
    )
    expect(keep.mode).toBe('abstain_keep_top1')
    expect(keep.rankedIds).toEqual(['a0'])

    // protected 跳过：不调 LLM，纯 A0
    const skipped = applyS4ProtectedSkip(
      { a0Top5: ['a0', 'x'], a1Top5: ['a1'], abstain: false },
      protSignals
    )
    expect(skipped.mode).toBe('skip_a1')
    expect(skipped.llmCall).toBe(0)
    expect(skipped.rankedIds).toEqual(['a0', 'x'])

    // 组合：prot 跳过优先于 abstain 门
    const comboSkip = applyS4Combo({ a0Top5: ['a0'], a1Top5: [], abstain: true }, protSignals, {
      protectedSkip: true
    })
    expect(comboSkip.mode).toBe('skip_a1')
    expect(comboSkip.llmCall).toBe(0)

    const comboGate = applyStrategy(
      'S4:combo_gate',
      { a0Top5: ['a0'], a1Top5: ['a1'], abstain: true },
      weakSignals
    )
    expect(comboGate.mode).toBe('abstain_empty')
    expect(comboGate.rankedIds).toEqual([])
  })
})
