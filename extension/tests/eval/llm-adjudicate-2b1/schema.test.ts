/**
 * 2B-1 纯函数单测（无网络）：nonce 定界 / schema / Top5 / 指标 / 触发。
 */
import { describe, expect, it } from 'vitest'
import { buildAdjudicationMessages, wrapDataBlock } from './lib/prompt.mjs'
import { extractJsonObject, validateAdjudication } from './lib/schema.mjs'
import { selectTopK, lexicalOverlapScore } from './lib/select-top5.mjs'
import { computeMetrics, percentile } from './lib/metrics.mjs'
import { shouldTrigger, WEAK_BANDS } from './lib/trigger-sim.mjs'

describe('llm-adjudicate-2b1 prompt', () => {
  it('定界块含 nonce 且候选 JSON 可解析', () => {
    const built = buildAdjudicationMessages({
      clue: 'songs that ease anxiety',
      candidates: [
        {
          id: 'a',
          doc: { title: 'Playlist', hitWindow: 'soft songs ease anxiety', note: 'night' }
        },
        {
          id: 'b',
          doc: { title: 'Neural', hitWindow: 'neural pressure mood', note: 'pdf' }
        }
      ],
      nonce: 'deadbeef'
    })
    expect(built.nonce).toBe('deadbeef')
    const user = built.messages[1]!.content
    expect(user).toContain('<<<DATA_BEGIN nonce=deadbeef>>>')
    expect(user).toContain('<<<DATA_END nonce=deadbeef>>>')
    expect(built.messages[0]!.content).toMatch(/DATA only/i)
    expect(built.messages[0]!.content).toMatch(/prefer weak over unrelated/i)
    expect(built.messages[0]!.content).toMatch(/cannot rule the candidate out/i)
    expect(built.messages[0]!.content).toMatch(/Do NOT mark a hard topical mismatch as weak/i)
    const block = wrapDataBlock('abc', { x: 1 })
    expect(block).toContain('"x":1')
  })
})

describe('llm-adjudicate-2b1 schema', () => {
  it('接受合法裁决', () => {
    const parsed = extractJsonObject(
      JSON.stringify({
        verdict: 'found',
        candidates: [
          { id: 'a', judgment: 'strong', reason: 'same playlist topic' },
          { id: 'b', judgment: 'unrelated', reason: 'clinical review' }
        ]
      })
    )
    const v = validateAdjudication(parsed, ['a', 'b'])
    expect(v.ok).toBe(true)
    if (v.ok) {
      expect(v.value.verdict).toBe('found')
      expect(v.value.verdictConsistent).toBe(true)
    }
  })

  it('拒绝 id 集合不匹配且不补问', () => {
    const v = validateAdjudication(
      {
        verdict: 'none',
        candidates: [{ id: 'x', judgment: 'unrelated', reason: 'no' }]
      },
      ['a', 'b']
    )
    expect(v.ok).toBe(false)
  })
})

describe('llm-adjudicate-2b1 select-top5', () => {
  it('词面更高的候选排前且 goldInTopK 可追踪', () => {
    const set = {
      query: 'tomato pasta weeknight',
      goldId: 'gold',
      band: 'exact',
      candidates: [
        {
          id: 'neg',
          label: 'hard_neg',
          doc: { title: 'Unrelated', hitWindow: 'quantum optics', note: '' },
          contentTerms: ['optics']
        },
        {
          id: 'gold',
          label: 'gold',
          doc: {
            title: 'Tomato pasta',
            hitWindow: 'Weeknight tomato pasta dinner',
            note: 'tue'
          },
          contentTerms: ['tomato', 'pasta', 'weeknight']
        },
        {
          id: 'filler',
          label: 'filler',
          doc: { title: 'Bread', hitWindow: 'sourdough tips', note: '' },
          contentTerms: ['bread']
        }
      ]
    }
    expect(lexicalOverlapScore(set.query, set.candidates[1]!)).toBeGreaterThan(
      lexicalOverlapScore(set.query, set.candidates[0]!)
    )
    const sel = selectTopK(set, 2)
    expect(sel.top[0]!.id).toBe('gold')
    expect(sel.goldInTopK).toBe(true)
  })
})

describe('llm-adjudicate-2b1 metrics+trigger', () => {
  it('percentile / 硬负弃答 / exact 误杀', () => {
    expect(percentile([1, 2, 3, 4, 5], 50)).toBe(3)
    const rows = [
      {
        clueId: 'e1',
        band: 'exact',
        goldId: 'g',
        goldInTopK: true,
        degraded: false,
        verdict: 'found' as const,
        judgments: { g: 'strong' as const, n: 'unrelated' as const },
        labels: { g: 'gold', n: 'hard_neg' },
        latencyMs: 100
      },
      {
        clueId: 'v1',
        band: 'vague',
        goldId: 'g2',
        goldInTopK: true,
        degraded: false,
        verdict: 'weak_only' as const,
        judgments: { g2: 'weak' as const, n2: 'unrelated' as const },
        labels: { g2: 'gold', n2: 'hard_neg' },
        latencyMs: 200
      }
    ]
    const m = computeMetrics(rows)
    expect(m.exactKillRate).toBe(0)
    expect(m.hardNegAbstainRate).toBe(1)
    expect(m.vagueRetain).toBe(1)
    expect(m.gateCheck.hardNegAbstain).toBe(true)
  })

  it('弱档或无强词面触发', () => {
    expect(WEAK_BANDS.has('vague')).toBe(true)
    const weak = shouldTrigger({
      band: 'vague',
      query: 'that thing',
      goldId: 'g',
      candidates: [
        {
          id: 'g',
          label: 'gold',
          doc: { title: 'X', hitWindow: 'unrelated body text here', note: '' },
          contentTerms: ['zzz']
        }
      ]
    })
    expect(weak.trigger).toBe(true)
  })
})
