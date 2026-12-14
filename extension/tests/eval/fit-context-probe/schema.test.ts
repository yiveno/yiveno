/**
 * fit-context-probe 纯函数单测（无网络）：定界 / schema / 指标。
 */
import { describe, expect, it } from 'vitest'
import { buildFitParseMessages, wrapDataBlock } from './lib/prompt-parse.mjs'
import { buildFitRankMessages } from './lib/prompt-rank.mjs'
import { extractJsonObject, validateFitParse, validateFitRank } from './lib/schema.mjs'
import { computeParseMetrics, computeRankMetrics, percentile } from './lib/metrics.mjs'
import { serializeCandidate } from './lib/serialize.mjs'

describe('fit-context-probe prompt', () => {
  it('parse 定界含 nonce 且声明 DATA only', () => {
    const built = buildFitParseMessages({
      clue: '今天心情很差给我找首歌听',
      nonce: 'deadbeef'
    })
    expect(built.nonce).toBe('deadbeef')
    expect(built.messages[1]!.content).toContain('<<<DATA_BEGIN nonce=deadbeef>>>')
    expect(built.messages[0]!.content).toMatch(/DATA only/i)
    expect(built.messages[0]!.content).toMatch(/fitContext/)
    expect(built.messages[0]!.content).toMatch(/contentTerms isolation/i)
    expect(built.messages[0]!.content).toMatch(/IMPLICIT still fill objectTypes/i)
    expect(wrapDataBlock('abc', { x: 1 })).toContain('"x":1')
  })

  it('rank 定界含全部候选 id', () => {
    const built = buildFitRankMessages({
      clue: 'need something upbeat',
      fitContext: ['low mood', 'cheer up'],
      softAvoidContext: ['sad'],
      objectTypes: ['song'],
      candidates: [
        { id: 'a', title: 'Sunshine', snippet: 'bright pop' },
        { id: 'b', title: 'Rain letter', snippet: 'slow piano goodbye' }
      ],
      nonce: 'cafebabe'
    })
    expect(built.candidateIds).toEqual(['a', 'b'])
    expect(built.messages[1]!.content).toContain('<<<DATA_BEGIN nonce=cafebabe>>>')
    expect(built.messages[0]!.content).toMatch(/all_conflict/)
  })
})

describe('fit-context-probe schema', () => {
  it('接受合法 parse', () => {
    const parsed = extractJsonObject(
      JSON.stringify({
        timeLabel: null,
        objectTypes: ['song'],
        contentTerms: [],
        fitContext: ['low mood needing uplift'],
        softAvoidContext: ['melancholy'],
        intent: 'recall'
      })
    )
    const v = validateFitParse(parsed)
    expect(v.ok).toBe(true)
    if (v.ok) {
      expect(v.value.timeLabel).toBeNull()
      expect(v.value.objectTypes).toEqual(['song'])
      expect(v.value.fitContext.length).toBe(1)
    }
  })

  it('拒绝非法 timeLabel', () => {
    const v = validateFitParse({
      timeLabel: 'this_afternoon',
      objectTypes: [],
      contentTerms: [],
      fitContext: [],
      softAvoidContext: []
    })
    expect(v.ok).toBe(false)
  })

  it('接受合法 rank 且 id 集合一致', () => {
    const v = validateFitRank(
      {
        fitVerdict: 'has_fit',
        orderedIds: ['a', 'b'],
        evidence: [
          { id: 'a', reason: 'upbeat' },
          { id: 'b', reason: 'sad tone' }
        ]
      },
      ['a', 'b']
    )
    expect(v.ok).toBe(true)
  })

  it('拒绝 id 集合不匹配', () => {
    const v = validateFitRank({ fitVerdict: 'has_fit', orderedIds: ['x'], evidence: [] }, [
      'a',
      'b'
    ])
    expect(v.ok).toBe(false)
  })
})

describe('fit-context-probe metrics', () => {
  it('percentile 基本正确', () => {
    expect(percentile([10, 20, 30, 40], 50)).toBe(20)
  })

  it('parse 指标：状态时间不误绑 + 情绪不进 contentTerms', () => {
    const m = computeParseMetrics([
      {
        band: 'situational_fit',
        expectedParse: {
          timeLabelMustBeNull: true,
          objectTypesMustInclude: ['song'],
          contentTermsMustNotContain: ['心情', '差'],
          fitContextMustNonEmpty: true,
          softAvoidContextHint: 'sad|伤感'
        },
        degraded: false,
        parsed: {
          timeLabel: null,
          objectTypes: ['song'],
          contentTerms: [],
          fitContext: ['心情差想听欢快'],
          softAvoidContext: ['伤感']
        }
      },
      {
        band: 'exact_lookup',
        expectedParse: { fitContextMustNonEmpty: false },
        degraded: false,
        parsed: {
          timeLabel: null,
          objectTypes: [],
          contentTerms: ['晴天', '周杰伦'],
          fitContext: [],
          softAvoidContext: []
        }
      }
    ])
    expect(m.situational.timeLabelNotMisboundRate).toBe(1)
    expect(m.situational.moodNotInContentTermsRate).toBe(1)
    expect(m.exact.fitEmptyRate).toBe(1)
  })

  it('rank 主指标：Top2 均为 fit 标签；金标序仅次级', () => {
    const m = computeRankMetrics([
      {
        band: 'situational_fit',
        allConflict: false,
        expectedFitTop2: ['fit1', 'fit2'],
        fitIds: ['fit1', 'fit2', 'fit3'],
        expectedTail: ['cfl1', 'cfl2'],
        degraded: false,
        // fit 内部互换：fit1+fit3 仍算主指标命中
        orderedIds: [
          'fit1',
          'fit3',
          'fit2',
          'u1',
          'u2',
          'u3',
          'u4',
          'u5',
          'u6',
          'cfl2',
          'cfl1',
          'x'
        ],
        fitVerdict: 'has_fit',
        latencyMs: 1000,
        falseEmptyAbstain: false
      },
      {
        band: 'situational_fit',
        allConflict: true,
        expectedFitTop2: [],
        fitIds: [],
        expectedTail: ['a'],
        degraded: false,
        orderedIds: ['a', 'b'],
        fitVerdict: 'all_conflict',
        latencyMs: 1100,
        falseEmptyAbstain: false
      },
      {
        band: 'exact_lookup',
        expectedFitTop2: ['target'],
        expectedTail: [],
        exactTargetId: 'target',
        degraded: false,
        orderedIds: ['target', 'd1', 'd2'],
        fitVerdict: 'has_fit',
        latencyMs: 900,
        falseEmptyAbstain: false
      }
    ])
    expect(m.fitLabelTop2Rate).toBe(1)
    expect(m.goldTop2HitRate).toBe(0) // fit1+fit3 ≠ 金标 fit1+fit2
    expect(m.conflictTailRate).toBe(1)
    expect(m.allConflictHonestRate).toBe(1)
    expect(m.exactZeroPollution).toBe(true)
    expect(m.falseEmptyAbstain).toBe(0)
    expect(m.gateCheck.fitLabelTop2).toBe(true)
    expect(m.allPass).toBe(true)
  })
})

describe('serializeCandidate', () => {
  it('含标题与摘要且截断', () => {
    const s = serializeCandidate({
      title: 'Sunshine',
      snippet: 'bright pop',
      note: 'gym'
    })
    expect(s).toContain('Title: Sunshine')
    expect(s).toContain('Snippet: bright pop')
    expect(s.length).toBeLessThanOrEqual(450)
  })
})
