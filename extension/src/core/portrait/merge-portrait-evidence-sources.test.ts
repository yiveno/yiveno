import { describe, expect, it } from 'vitest'

import {
  countPortraitEvidenceBySourceType,
  mergePortraitEvidenceSources
} from '@/core/portrait/merge-portrait-evidence-sources'
import { groupPortraitSourcesForDisplay } from '@/core/portrait/format-portrait-sources'

describe('merge-portrait-evidence-sources', () => {
  it('按 type+ref 去重，同键取较新 observedAt', () => {
    const merged = mergePortraitEvidenceSources(
      [
        {
          type: 'inference',
          ref: 'note:1',
          score: 0.4,
          observedAt: '2026-12-01T00:00:00.000Z'
        },
        { type: 'manual', ref: 'preference:1', score: 0.8, observedAt: '2026-12-02T00:00:00.000Z' }
      ],
      [
        {
          type: 'inference',
          ref: 'note:1',
          score: 0.5,
          observedAt: '2026-12-10T00:00:00.000Z'
        },
        {
          type: 'inference',
          ref: 'note:2',
          score: 0.4,
          observedAt: '2026-12-11T00:00:00.000Z'
        }
      ]
    )
    expect(merged).toHaveLength(3)
    const note1 = merged.find(s => s.ref === 'note:1')
    expect(note1?.score).toBe(0.5)
    expect(countPortraitEvidenceBySourceType(merged).get('inference')).toBe(2)
  })

  it('与 A4 展示分组计数一致', () => {
    const sources = mergePortraitEvidenceSources(
      [],
      [
        {
          type: 'behavior',
          ref: 'behavior:a.com',
          score: 0.8,
          observedAt: '2026-12-11T00:00:00.000Z'
        },
        {
          type: 'behavior',
          ref: 'behavior:b.com',
          score: 0.8,
          observedAt: '2026-12-12T00:00:00.000Z'
        }
      ]
    )
    const groups = groupPortraitSourcesForDisplay(sources)
    expect(groups).toEqual([
      {
        type: 'behavior',
        count: 2,
        latestObservedAt: '2026-12-12T00:00:00.000Z'
      }
    ])
  })
})
