/**
 * CLS 探针聚合：条目累计、hadRecentInput 过滤、阈值 warn、按文档隔离。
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
  it('条目聚合：同文档多条累加 cumulativeScore', () => {
    let state = createEmptyClsProbeState()
    state = appendClsProbeEntry(
      state,
      entry({ value: 0.02, hadRecentInput: false, documentId: 'doc-a' })
    ).state
    state = appendClsProbeEntry(
      state,
      entry({ value: 0.03, hadRecentInput: false, documentId: 'doc-a' })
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
      entry({ value: 0.08, hadRecentInput: true, documentId: 'doc-a' })
    ).state
    state = appendClsProbeEntry(
      state,
      entry({ value: 0.02, hadRecentInput: false, documentId: 'doc-a' })
    ).state
    expect(state.entries).toHaveLength(2)
    expect(state.cumulativeScore).toBeCloseTo(0.02)
  })

  it('阈值 warn：单条 >0.01；累计跨 0.05 只 warn 一次', () => {
    const empty = createEmptyClsProbeState()
    const single = appendClsProbeEntry(
      empty,
      entry({ value: 0.015, hadRecentInput: false, documentId: 'doc-a' })
    )
    expect(single.warns).toContain('single')
    expect(single.warns).not.toContain('cumulative')

    const crossing = appendClsProbeEntry(
      single.state,
      entry({ value: 0.04, hadRecentInput: false, documentId: 'doc-a' })
    )
    expect(crossing.state.cumulativeScore).toBeCloseTo(0.055)
    expect(crossing.warns).toContain('cumulative')

    const after = appendClsProbeEntry(
      crossing.state,
      entry({ value: 0.02, hadRecentInput: false, documentId: 'doc-a' })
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
      entry({ value: 0.04, hadRecentInput: false, documentId: 'doc-a' })
    ).state
    const b = appendClsProbeEntry(
      state,
      entry({ value: 0.03, hadRecentInput: false, documentId: 'doc-b', page: 'settings.html' })
    )
    expect(b.state.cumulativeScore).toBeCloseTo(0.03)
    expect(b.state.cumulativeDocumentId).toBe('doc-b')
    expect(computeClsCumulativeScore(b.state.entries, 'doc-a')).toBeCloseTo(0.04)
    expect(computeClsCumulativeScore(b.state.entries, 'doc-b')).toBeCloseTo(0.03)
    // B 单独 0.03 未跨 0.05
    expect(b.warns).not.toContain('cumulative')
  })

  it('旧 entry 无 documentId：兼容读取且不污染新文档累计', () => {
    let state = createEmptyClsProbeState()
    state = appendClsProbeEntry(
      state,
      entry({ value: 0.04, hadRecentInput: false /* 无 documentId */ })
    ).state
    expect(state.cumulativeScore).toBeCloseTo(0.04)

    const next = appendClsProbeEntry(
      state,
      entry({ value: 0.03, hadRecentInput: false, documentId: 'doc-new' })
    )
    expect(next.state.cumulativeScore).toBeCloseTo(0.03)
    expect(computeClsCumulativeScore(next.state.entries, 'doc-new')).toBeCloseTo(0.03)
    // 旧条仍在会话历史
    expect(next.state.entries).toHaveLength(2)
    expect(next.state.entries[0]?.documentId).toBeUndefined()
  })
})
