import { describe, expect, it } from 'vitest'

import {
  pickRegionPreviewEvictionVictims,
  REGION_PREVIEW_MAX_ENTRIES
} from '@/infrastructure/indexeddb/region-preview-types'

describe('pickRegionPreviewEvictionVictims', () => {
  it('未超限不淘汰', () => {
    const rows = [
      { id: 'a', capturedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'b', capturedAt: '2026-01-02T00:00:00.000Z' }
    ]
    expect(pickRegionPreviewEvictionVictims(rows, 'b', 10)).toEqual([])
  })

  it('超限按 capturedAt 升序淘汰最旧，保留 keepId', () => {
    const rows = [
      { id: 'old', capturedAt: '2026-01-01T00:00:00.000Z' },
      { id: 'mid', capturedAt: '2026-01-02T00:00:00.000Z' },
      { id: 'keep', capturedAt: '2026-01-03T00:00:00.000Z' }
    ]
    expect(pickRegionPreviewEvictionVictims(rows, 'keep', 2)).toEqual(['old'])
  })

  it('默认上限常量可用', () => {
    expect(REGION_PREVIEW_MAX_ENTRIES).toBe(2000)
  })
})
