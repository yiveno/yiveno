/**
 * CLS 探针聚合：条目累计、hadRecentInput 过滤、阈值 warn。
 */
import { describe, expect, it } from 'vitest'

import {
  appendClsProbeEntry,
  clearClsProbeState,
  computeClsCumulativeScore,
  createEmptyClsProbeState,
  isScoreableClsEntry,
  type ClsProbeEntry
} from '@/dev/cls-probe/cls-probe-aggregate'

function entry(
  partial: Partial<ClsProbeEntry> & Pick<ClsProbeEntry, 'value' | 'hadRecentInput'>
): ClsProbeEntry {
  return {
    startTime: 0,
    recordedAt: 1,
    sources: [],
    page: 'sidepanel.html',
    ...partial
  }
}

describe('CLS 探针聚合', () => {
  it('条目聚合：多条累加 cumulativeScore', () => {
    let state = createEmptyClsProbeState()
    state = appendClsProbeEntry(state, entry({ value: 0.02, hadRecentInput: false })).state
    state = appendClsProbeEntry(state, entry({ value: 0.03, hadRecentInput: false })).state
    expect(state.entries).toHaveLength(2)
    expect(state.cumulativeScore).toBeCloseTo(0.05)
    expect(computeClsCumulativeScore(state.entries)).toBeCloseTo(0.05)
  })

  it('hadRecentInput 过滤：true 落库但不计分', () => {
    expect(isScoreableClsEntry({ hadRecentInput: false })).toBe(true)
    expect(isScoreableClsEntry({ hadRecentInput: true })).toBe(false)

    let state = createEmptyClsProbeState()
    state = appendClsProbeEntry(state, entry({ value: 0.08, hadRecentInput: true })).state
    state = appendClsProbeEntry(state, entry({ value: 0.02, hadRecentInput: false })).state
    expect(state.entries).toHaveLength(2)
    expect(state.cumulativeScore).toBeCloseTo(0.02)
  })

  it('阈值 warn：单条 >0.01 与累计 >0.05 各触发', () => {
    const empty = createEmptyClsProbeState()
    const single = appendClsProbeEntry(empty, entry({ value: 0.015, hadRecentInput: false }))
    expect(single.warns).toContain('single')
    expect(single.warns).not.toContain('cumulative')

    const next = appendClsProbeEntry(single.state, entry({ value: 0.04, hadRecentInput: false }))
    expect(next.state.cumulativeScore).toBeCloseTo(0.055)
    expect(next.warns).toContain('cumulative')

    const cleared = clearClsProbeState()
    expect(cleared.entries).toHaveLength(0)
    expect(cleared.cumulativeScore).toBe(0)
  })
})
