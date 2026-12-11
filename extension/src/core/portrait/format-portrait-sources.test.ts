import { describe, expect, it } from 'vitest'

import {
  formatPortraitSourceLine,
  groupPortraitSourcesForDisplay,
  joinMiddleDotSegments
} from '@/core/portrait/format-portrait-sources'

const NOW = '2026-12-11T00:00:00.000Z'
const LATER = '2026-12-12T00:00:00.000Z'

describe('format-portrait-sources', () => {
  it('同类来源合并计数，不重复堆叠日期', () => {
    const groups = groupPortraitSourcesForDisplay([
      { type: 'manual', ref: 'a', score: 0.8, observedAt: NOW },
      { type: 'manual', ref: 'b', score: 0.8, observedAt: LATER },
      { type: 'behavior', ref: 'c', score: 0.8, observedAt: NOW }
    ])
    expect(groups).toEqual([
      { type: 'manual', count: 2, latestObservedAt: LATER },
      { type: 'behavior', count: 1, latestObservedAt: NOW }
    ])
    const line = formatPortraitSourceLine(
      [
        { type: 'manual', ref: 'a', score: 0.8, observedAt: NOW },
        { type: 'manual', ref: 'b', score: 0.8, observedAt: LATER }
      ],
      {
        typeLabel: t => t,
        formatDate: iso => iso.slice(0, 10),
        countLabel: (label, count) => `${label} ×${count}`
      }
    )
    expect(line).toBe('manual ×2')
  })

  it('空来源不尾随间隔点', () => {
    expect(joinMiddleDotSegments(['No longer current', ''])).toBe('No longer current')
    expect(joinMiddleDotSegments(['已失效', '  '])).toBe('已失效')
    expect(joinMiddleDotSegments(['已失效', '亲写 · 2026-12-12'])).toBe(
      '已失效 · 亲写 · 2026-12-12'
    )
  })
})
