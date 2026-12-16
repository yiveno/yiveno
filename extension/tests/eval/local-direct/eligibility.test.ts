/**
 * 资格门词表与上下文标志单测（探针非生产代码）。
 */

import { describe, expect, it } from 'vitest'

import {
  DEFAULT_PROBE_CONTEXT,
  NEGATION_MARKERS,
  TIME_MARKERS,
  QUESTION_COMMAND_MARKERS,
  TYPE_WORD_MARKERS,
  PREFERENCE_MOOD_MARKERS,
  clueHasMarker,
  clueEndsWithQuestionMark,
  evaluateLocalDirectEligibility
} from './eligibility'

describe('local-direct eligibility 词表覆盖', () => {
  it('否定标记逐条命中，且 no/not 不误伤 note', () => {
    for (const m of NEGATION_MARKERS) {
      expect(clueHasMarker(`prefix ${m} suffix`, NEGATION_MARKERS), m).toBe(true)
    }
    expect(clueHasMarker('my note about retention', NEGATION_MARKERS)).toBe(false)
    expect(clueHasMarker('nothing special here', NEGATION_MARKERS)).toBe(false)
  })

  it('时间标记逐条命中', () => {
    for (const m of TIME_MARKERS) {
      expect(clueHasMarker(`look at ${m} item`, TIME_MARKERS), m).toBe(true)
    }
  })

  it('疑问指令标记与问号结尾', () => {
    for (const m of QUESTION_COMMAND_MARKERS) {
      expect(clueHasMarker(`${m} find that`, QUESTION_COMMAND_MARKERS), m).toBe(true)
    }
    expect(clueEndsWithQuestionMark('where is it?')).toBe(true)
    expect(clueEndsWithQuestionMark('在哪？')).toBe(true)
    expect(clueEndsWithQuestionMark('plain clue')).toBe(false)
  })

  it('类型词标记逐条命中', () => {
    for (const m of TYPE_WORD_MARKERS) {
      expect(clueHasMarker(`x ${m} y`, TYPE_WORD_MARKERS), m).toBe(true)
    }
  })

  it('代选情绪标记逐条命中', () => {
    for (const m of PREFERENCE_MOOD_MARKERS) {
      expect(clueHasMarker(`x ${m} y`, PREFERENCE_MOOD_MARKERS), m).toBe(true)
    }
  })

  it('上下文标志任一成立即不合格', () => {
    expect(
      evaluateLocalDirectEligibility('Zephyr Retention Playbook', {
        ...DEFAULT_PROBE_CONTEXT,
        hasAccumulated: true
      }).eligible
    ).toBe(false)
    expect(
      evaluateLocalDirectEligibility('Zephyr Retention Playbook', {
        ...DEFAULT_PROBE_CONTEXT,
        dismissedCount: 2
      }).eligible
    ).toBe(false)
    expect(
      evaluateLocalDirectEligibility('Zephyr Retention Playbook', {
        ...DEFAULT_PROBE_CONTEXT,
        hasPreferenceOperator: true
      }).eligible
    ).toBe(false)
    expect(
      evaluateLocalDirectEligibility('Zephyr Retention Playbook', {
        ...DEFAULT_PROBE_CONTEXT,
        pageContextMode: 'page'
      }).eligible
    ).toBe(false)
  })

  it('干净线索合格', () => {
    const r = evaluateLocalDirectEligibility(
      'Zephyr Retention Playbook Alpha',
      DEFAULT_PROBE_CONTEXT
    )
    expect(r.eligible).toBe(true)
    expect(r.reasons).toEqual([])
  })
})
