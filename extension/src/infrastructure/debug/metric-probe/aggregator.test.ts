/**
 * 共享聚合器：首报 / 窗汇总 / 新源 / 超阶梯 / burst / overflow / cumulative / buildId。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  flushExpiredWindows,
  ingestProbeSample,
  resetAggregatorBaseline
} from '@/infrastructure/debug/metric-probe/aggregator'
import {
  createEmptyAggregatorState,
  type ProbeRawSample
} from '@/infrastructure/debug/metric-probe/types'

function clsSample(
  partial: Partial<ProbeRawSample> & Pick<ProbeRawSample, 'value'>
): ProbeRawSample {
  return {
    probeId: 'cls-probe',
    hadRecentInput: false,
    page: 'sidepanel.html',
    documentId: 'doc-a',
    sources: ['div.a'],
    startTime: 0,
    recordedAt: 1,
    ...partial
  }
}

describe('metric-probe 共享聚合器', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-19T00:00:00.000Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('首报：新键 value>0.01 立即 first', () => {
    const r = ingestProbeSample(
      createEmptyAggregatorState(),
      clsSample({ value: 0.015 }),
      Date.now(),
      'abc1234'
    )
    expect(r.events.some(e => e.kind === 'first')).toBe(true)
    expect(r.events[0]?.buildId).toBe('abc1234')
    expect(r.events[0]?.aggregateKey).toContain('cls-probe|')
  })

  it('窗内同源后续只计数；60s 后 window_summary', () => {
    const t0 = Date.now()
    let state = createEmptyAggregatorState()
    const first = ingestProbeSample(state, clsSample({ value: 0.02, sources: ['div.x'] }), t0, 'b1')
    state = first.state
    expect(first.events.filter(e => e.kind === 'first')).toHaveLength(1)

    const mid = ingestProbeSample(
      state,
      clsSample({ value: 0.03, sources: ['div.x'] }),
      t0 + 10_000,
      'b1'
    )
    state = mid.state
    expect(mid.events.filter(e => e.kind === 'first' || e.kind === 'window_summary')).toHaveLength(
      0
    )
    const key = Object.keys(state.windows)[0]!
    expect(state.windows[key]?.count).toBe(2)
    expect(state.windows[key]?.maxValue).toBeCloseTo(0.03)

    const flushed = flushExpiredWindows(state, t0 + 60_000, 'b1')
    expect(flushed.events.some(e => e.kind === 'window_summary')).toBe(true)
    const summary = flushed.events.find(e => e.kind === 'window_summary')
    expect(summary?.count).toBe(2)
    expect(summary?.maxValue).toBeCloseTo(0.03)
    expect(summary?.repeatCount).toBe(2)
  })

  it('新来源键立即 first', () => {
    let state = createEmptyAggregatorState()
    const t0 = Date.now()
    state = ingestProbeSample(state, clsSample({ value: 0.02, sources: ['div.a'] }), t0, 'b').state
    const neu = ingestProbeSample(
      state,
      clsSample({ value: 0.012, sources: ['div.brand-new'] }),
      t0 + 100,
      'b'
    )
    expect(neu.events.some(e => e.kind === 'first')).toBe(true)
    expect(Object.keys(neu.state.windows).length).toBe(2)
  })

  it('同键 value 跨更高阶梯（>0.05）立即 escalate', () => {
    const t0 = Date.now()
    let state = createEmptyAggregatorState()
    state = ingestProbeSample(state, clsSample({ value: 0.02, sources: ['div.e'] }), t0, 'b').state
    const esc = ingestProbeSample(
      state,
      clsSample({ value: 0.06, sources: ['div.e'] }),
      t0 + 1000,
      'b'
    )
    expect(esc.events.some(e => e.kind === 'escalate')).toBe(true)
  })

  it('burst cap：每分钟新键首报上限 5，超限进 overflow', () => {
    const t0 = Date.now()
    let state = createEmptyAggregatorState()
    for (let i = 0; i < 5; i++) {
      const r = ingestProbeSample(
        state,
        clsSample({ value: 0.02, sources: [`div.burst-${i}`] }),
        t0 + i,
        'b'
      )
      state = r.state
      expect(r.events.some(e => e.kind === 'first')).toBe(true)
    }
    const over = ingestProbeSample(
      state,
      clsSample({ value: 0.02, sources: ['div.burst-overflow'] }),
      t0 + 10,
      'b'
    )
    expect(over.events.some(e => e.kind === 'first')).toBe(false)
    expect(over.state.overflowPending['cls-probe']?.droppedKeys).toBe(1)

    const flushed = flushExpiredWindows(over.state, t0 + 60_000, 'b')
    expect(flushed.events.some(e => e.kind === 'overflow')).toBe(true)
  })

  it('cumulative：同 documentId 跨 0.05 只发一次', () => {
    const t0 = Date.now()
    let state = createEmptyAggregatorState()
    const a = ingestProbeSample(state, clsSample({ value: 0.03, sources: ['div.a'] }), t0, 'b')
    state = a.state
    const b = ingestProbeSample(state, clsSample({ value: 0.03, sources: ['div.b'] }), t0 + 1, 'b')
    expect(b.events.some(e => e.kind === 'cumulative')).toBe(true)
    state = b.state
    const c = ingestProbeSample(state, clsSample({ value: 0.02, sources: ['div.c'] }), t0 + 2, 'b')
    expect(c.events.some(e => e.kind === 'cumulative')).toBe(false)
  })

  it('synthetic 键前缀独立', () => {
    const r = ingestProbeSample(
      createEmptyAggregatorState(),
      clsSample({ value: 0.02, synthetic: true, sources: ['synthetic-test'] }),
      Date.now(),
      'b'
    )
    expect(r.events[0]?.aggregateKey.startsWith('synthetic:')).toBe(true)
    expect(r.events[0]?.synthetic).toBe(true)
  })

  it('reset 基线记下 buildId 并清空窗', () => {
    const reset = resetAggregatorBaseline('deadbeef')
    expect(reset.buildIdBaseline).toBe('deadbeef')
    expect(Object.keys(reset.windows)).toHaveLength(0)
  })

  it('lifetimeCount 跨摄入累计', () => {
    const t0 = Date.now()
    let state = createEmptyAggregatorState()
    state = ingestProbeSample(
      state,
      clsSample({ value: 0.02, sources: ['div.life'] }),
      t0,
      'b'
    ).state
    const key = Object.keys(state.windows)[0]!
    expect(state.lifetimeCountByKey[key]).toBe(1)
    state = ingestProbeSample(
      state,
      clsSample({ value: 0.02, sources: ['div.life'] }),
      t0 + 1,
      'b'
    ).state
    expect(state.lifetimeCountByKey[key]).toBe(2)
  })
})
