/**
 * CLS 探针聚合：条目累计、hadRecentInput 过滤、阈值 warn、按文档隔离、同源降噪。
 */
import { describe, expect, it } from 'vitest'

import {
  appendClsProbeEntry,
  clearClsProbeState,
  clsProbeSourcesKey,
  computeClsCumulativeScore,
  createEmptyClsProbeState,
  isSameClsProbeSourceGroup,
  isScoreableClsEntry,
  type ClsProbeEntryInput
} from '@/infrastructure/debug/cls-probe/cls-probe-aggregate'

function entry(
  partial: Partial<ClsProbeEntryInput> & Pick<ClsProbeEntryInput, 'value' | 'hadRecentInput'>
): ClsProbeEntryInput {
  return {
    startTime: 0,
    recordedAt: 1,
    sources: [],
    page: 'sidepanel.html',
    ...partial
  }
}

describe('CLS 探针聚合', () => {
  it('条目聚合：同文档不同源多条累加 cumulativeScore', () => {
    let state = createEmptyClsProbeState()
    state = appendClsProbeEntry(
      state,
      entry({
        value: 0.02,
        hadRecentInput: false,
        documentId: 'doc-a',
        sources: ['div.a']
      })
    ).state
    state = appendClsProbeEntry(
      state,
      entry({
        value: 0.03,
        hadRecentInput: false,
        documentId: 'doc-a',
        sources: ['div.b']
      })
    ).state
    expect(state.entries).toHaveLength(2)
    expect(state.cumulativeScore).toBeCloseTo(0.05)
    expect(state.cumulativeDocumentId).toBe('doc-a')
    expect(computeClsCumulativeScore(state.entries, 'doc-a')).toBeCloseTo(0.05)
  })

  it('hadRecentInput 过滤：true 落库但不计分', () => {
    expect(isScoreableClsEntry({ hadRecentInput: false })).toBe(true)
    expect(isScoreableClsEntry({ hadRecentInput: true })).toBe(false)

    let state = createEmptyClsProbeState()
    state = appendClsProbeEntry(
      state,
      entry({
        value: 0.08,
        hadRecentInput: true,
        documentId: 'doc-a',
        sources: ['div.a']
      })
    ).state
    state = appendClsProbeEntry(
      state,
      entry({
        value: 0.02,
        hadRecentInput: false,
        documentId: 'doc-a',
        sources: ['div.b']
      })
    ).state
    expect(state.entries).toHaveLength(2)
    expect(state.cumulativeScore).toBeCloseTo(0.02)
  })

  it('阈值 warn：新源单条 >0.01；累计跨 0.05 只 warn 一次', () => {
    const empty = createEmptyClsProbeState()
    const single = appendClsProbeEntry(
      empty,
      entry({
        value: 0.015,
        hadRecentInput: false,
        documentId: 'doc-a',
        sources: ['div.a']
      })
    )
    expect(single.warns).toContain('single')
    expect(single.warns).not.toContain('cumulative')
    expect(single.aggregated).toBe(false)

    const crossing = appendClsProbeEntry(
      single.state,
      entry({
        value: 0.04,
        hadRecentInput: false,
        documentId: 'doc-a',
        sources: ['div.b']
      })
    )
    expect(crossing.state.cumulativeScore).toBeCloseTo(0.055)
    expect(crossing.warns).toContain('cumulative')
    expect(crossing.warns).toContain('single')

    const after = appendClsProbeEntry(
      crossing.state,
      entry({
        value: 0.02,
        hadRecentInput: false,
        documentId: 'doc-a',
        sources: ['div.c']
      })
    )
    expect(after.state.cumulativeScore).toBeCloseTo(0.075)
    expect(after.warns).not.toContain('cumulative')
    expect(after.warns).toContain('single')

    const cleared = clearClsProbeState()
    expect(cleared.entries).toHaveLength(0)
    expect(cleared.cumulativeScore).toBe(0)
  })

  it('跨文档不累计：B 文档不计 A 的分', () => {
    let state = createEmptyClsProbeState()
    state = appendClsProbeEntry(
      state,
      entry({
        value: 0.04,
        hadRecentInput: false,
        documentId: 'doc-a',
        sources: ['div.a']
      })
    ).state
    const b = appendClsProbeEntry(
      state,
      entry({
        value: 0.03,
        hadRecentInput: false,
        documentId: 'doc-b',
        page: 'settings.html',
        sources: ['div.a']
      })
    )
    expect(b.state.cumulativeScore).toBeCloseTo(0.03)
    expect(b.state.cumulativeDocumentId).toBe('doc-b')
    expect(computeClsCumulativeScore(b.state.entries, 'doc-a')).toBeCloseTo(0.04)
    expect(computeClsCumulativeScore(b.state.entries, 'doc-b')).toBeCloseTo(0.03)
    expect(b.warns).not.toContain('cumulative')
  })

  it('旧 entry 无 documentId：兼容读取且不污染新文档累计', () => {
    let state = createEmptyClsProbeState()
    state = appendClsProbeEntry(
      state,
      entry({ value: 0.04, hadRecentInput: false, sources: ['div.old'] })
    ).state
    expect(state.cumulativeScore).toBeCloseTo(0.04)

    const next = appendClsProbeEntry(
      state,
      entry({
        value: 0.03,
        hadRecentInput: false,
        documentId: 'doc-new',
        sources: ['div.new']
      })
    )
    expect(next.state.cumulativeScore).toBeCloseTo(0.03)
    expect(computeClsCumulativeScore(next.state.entries, 'doc-new')).toBeCloseTo(0.03)
    expect(next.state.entries).toHaveLength(2)
    expect(next.state.entries[0]?.documentId).toBeUndefined()
  })

  it('同源降噪：同 page+sources 只记首条；后续聚合计数与 maxValue；不重复 single warn', () => {
    const sources = [
      'div.assistant-turn-copy.assistant-turn-copy--after-cards',
      'div.assistant-turn-quick-feedback'
    ]
    const first = appendClsProbeEntry(
      createEmptyClsProbeState(),
      entry({
        value: 0.015,
        hadRecentInput: false,
        documentId: 'doc-a',
        sources
      })
    )
    expect(first.warns).toContain('single')
    expect(first.aggregated).toBe(false)
    expect(first.state.entries).toHaveLength(1)
    expect(first.state.entries[0]?.repeatCount).toBe(1)
    expect(first.state.entries[0]?.maxValue).toBeCloseTo(0.015)

    const second = appendClsProbeEntry(
      first.state,
      entry({
        value: 0.025,
        hadRecentInput: false,
        documentId: 'doc-a',
        sources: [...sources].reverse()
      })
    )
    expect(second.aggregated).toBe(true)
    expect(second.warns).not.toContain('single')
    expect(second.state.entries).toHaveLength(1)
    expect(second.state.entries[0]?.repeatCount).toBe(2)
    expect(second.state.entries[0]?.maxValue).toBeCloseTo(0.025)
    expect(second.state.entries[0]?.value).toBeCloseTo(0.015)
    expect(second.state.cumulativeScore).toBeCloseTo(0.04)

    const third = appendClsProbeEntry(
      second.state,
      entry({
        value: 0.02,
        hadRecentInput: false,
        documentId: 'doc-a',
        sources
      })
    )
    expect(third.aggregated).toBe(true)
    expect(third.warns).not.toContain('single')
    expect(third.state.entries[0]?.repeatCount).toBe(3)
    expect(third.state.entries[0]?.maxValue).toBeCloseTo(0.025)
    expect(third.state.cumulativeScore).toBeCloseTo(0.06)
  })

  it('同源超更高阈值 >0.05：即使已记过仍立即 single warn', () => {
    const sources = ['div.assistant-turn-quick-feedback']
    const first = appendClsProbeEntry(
      createEmptyClsProbeState(),
      entry({
        value: 0.02,
        hadRecentInput: false,
        documentId: 'doc-a',
        sources
      })
    )
    expect(first.warns).toContain('single')

    const escalate = appendClsProbeEntry(
      first.state,
      entry({
        value: 0.06,
        hadRecentInput: false,
        documentId: 'doc-a',
        sources
      })
    )
    expect(escalate.aggregated).toBe(true)
    expect(escalate.warns).toContain('single')
    expect(escalate.state.entries).toHaveLength(1)
    expect(escalate.state.entries[0]?.repeatCount).toBe(2)
    expect(escalate.state.entries[0]?.maxValue).toBeCloseTo(0.06)
  })

  it('新来源立即 single warn（即使同源组已有其它源）', () => {
    const first = appendClsProbeEntry(
      createEmptyClsProbeState(),
      entry({
        value: 0.02,
        hadRecentInput: false,
        documentId: 'doc-a',
        sources: ['div.after-cards']
      })
    )
    const neu = appendClsProbeEntry(
      first.state,
      entry({
        value: 0.012,
        hadRecentInput: false,
        documentId: 'doc-a',
        sources: ['div.brand-new-shift-source']
      })
    )
    expect(neu.aggregated).toBe(false)
    expect(neu.warns).toContain('single')
    expect(neu.state.entries).toHaveLength(2)
  })

  it('sourcesKey / 同源判定：顺序无关', () => {
    expect(clsProbeSourcesKey(['b', 'a'])).toBe(clsProbeSourcesKey(['a', 'b']))
    expect(
      isSameClsProbeSourceGroup(
        { page: 'sidepanel.html', sources: ['a', 'b'], documentId: 'd' },
        { page: 'sidepanel.html', sources: ['b', 'a'], documentId: 'd' }
      )
    ).toBe(true)
    expect(
      isSameClsProbeSourceGroup(
        { page: 'sidepanel.html', sources: ['a'], documentId: 'd' },
        { page: 'sidepanel.html', sources: ['a'], documentId: 'other' }
      )
    ).toBe(false)
  })
})
