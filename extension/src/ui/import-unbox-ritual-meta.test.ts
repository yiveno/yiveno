import { describe, expect, it } from 'vitest'

import {
  formatImportUnboxFailureLine,
  resolveImportUnboxSampling
} from '@/ui/import-unbox-ritual-meta'

describe('resolveImportUnboxSampling', () => {
  it('小批量按比例；大批量 16 张厚叠；时长 ≤ 2500', () => {
    expect(resolveImportUnboxSampling(0)).toEqual({
      sampledSuccessCards: 0,
      shelfFillDepth: 0,
      totalMs: 2200
    })
    expect(resolveImportUnboxSampling(3)).toEqual({
      sampledSuccessCards: 3,
      shelfFillDepth: 1,
      totalMs: 2200
    })
    expect(resolveImportUnboxSampling(8)).toEqual({
      sampledSuccessCards: 8,
      shelfFillDepth: 2,
      totalMs: 2300
    })
    expect(resolveImportUnboxSampling(128)).toEqual({
      sampledSuccessCards: 12,
      shelfFillDepth: 2,
      totalMs: 2360
    })
    expect(resolveImportUnboxSampling(500)).toEqual({
      sampledSuccessCards: 16,
      shelfFillDepth: 3,
      totalMs: 2340
    })
    expect(resolveImportUnboxSampling(500).totalMs).toBeLessThanOrEqual(2500)
    expect(resolveImportUnboxSampling(128).totalMs).toBeLessThanOrEqual(2500)
  })
})

describe('formatImportUnboxFailureLine', () => {
  it('空 path 用序号；短名保留；长名截断', () => {
    expect(formatImportUnboxFailureLine('', 0)).toBe('#1')
    expect(formatImportUnboxFailureLine('notes/a.md', 2)).toBe('a.md')
    expect(formatImportUnboxFailureLine('very-long-filename-that-exceeds-limit.md', 0)).toMatch(
      /…$/
    )
  })
})
