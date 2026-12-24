/**
 * 白名单丢弃：未声明字段不得透传。
 */
import { describe, expect, it } from 'vitest'

import { whitelistProbeSample } from '@/infrastructure/debug/metric-probe/whitelist'

describe('metric-probe 白名单', () => {
  it('丢弃未声明字段并计数', () => {
    const r = whitelistProbeSample({
      probeId: 'cls-probe',
      value: 0.02,
      page: 'sidepanel.html',
      clue: 'MUST_NOT_LEAK',
      title: 'secret',
      url: 'https://example.com'
    })
    expect(r.ok).toBe(true)
    if (!r.ok) {
      return
    }
    expect(r.droppedFieldCount).toBe(3)
    expect(r.sample).toEqual({
      probeId: 'cls-probe',
      value: 0.02,
      page: 'sidepanel.html'
    })
    expect(JSON.stringify(r.sample)).not.toContain('MUST_NOT_LEAK')
    expect(JSON.stringify(r.sample)).not.toContain('example.com')
  })

  it('未知探针整样本丢弃', () => {
    const r = whitelistProbeSample({ probeId: 'not-registered', value: 1 })
    expect(r.ok).toBe(false)
    if (r.ok) {
      return
    }
    expect(r.reason).toBe('unknown_probe')
  })

  it('selection-gesture：三枚举合法值透传', () => {
    const r = whitelistProbeSample({
      probeId: 'selection-gesture',
      value: 1,
      selectionSource: 'dblclick-suppressed',
      selectionLengthBucket: '5-12',
      selectionMenuOutcome: 'none'
    })
    expect(r.ok).toBe(true)
    if (!r.ok) {
      return
    }
    expect(r.droppedFieldCount).toBe(0)
    expect(r.sample).toEqual({
      probeId: 'selection-gesture',
      value: 1,
      selectionSource: 'dblclick-suppressed',
      selectionLengthBucket: '5-12',
      selectionMenuOutcome: 'none'
    })
  })

  it('selection-gesture：枚举外值丢弃该字段且样本仍 ok', () => {
    const r = whitelistProbeSample({
      probeId: 'selection-gesture',
      value: 1,
      selectionSource: 'not-a-source',
      selectionLengthBucket: '99+',
      selectionMenuOutcome: 'shown'
    })
    expect(r.ok).toBe(true)
    if (!r.ok) {
      return
    }
    expect(r.sample.selectionSource).toBeUndefined()
    expect(r.sample.selectionLengthBucket).toBeUndefined()
    expect(r.sample.selectionMenuOutcome).toBe('shown')
  })

  it('selection-gesture：未声明字段（如 selectedText）丢弃计数且不出现', () => {
    const r = whitelistProbeSample({
      probeId: 'selection-gesture',
      value: 1,
      selectionSource: 'drag',
      selectionLengthBucket: '1-4',
      selectionMenuOutcome: 'shown',
      selectedText: 'MUST_NOT_LEAK_SELECTION',
      url: 'https://example.com/secret'
    })
    expect(r.ok).toBe(true)
    if (!r.ok) {
      return
    }
    expect(r.droppedFieldCount).toBe(2)
    expect(JSON.stringify(r.sample)).not.toContain('MUST_NOT_LEAK_SELECTION')
    expect(JSON.stringify(r.sample)).not.toContain('example.com')
    expect(r.sample).toEqual({
      probeId: 'selection-gesture',
      value: 1,
      selectionSource: 'drag',
      selectionLengthBucket: '1-4',
      selectionMenuOutcome: 'shown'
    })
  })
})
