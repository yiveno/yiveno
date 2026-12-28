import { describe, expect, it } from 'vitest'

import {
  formatImportUnboxFailureLine,
  resolveImportUnboxSampling
} from '@/ui/import-unbox-ritual-meta'

describe('resolveImportUnboxSampling', () => {
  it('1 条 = 1 张占 1 格；小批量按比例封顶 16；大批量厚叠；时长 ≤ 2500', () => {
    expect(resolveImportUnboxSampling(0)).toEqual({
      sampledSuccessCards: 0,
      occupiedCubbies: 0,
      shelfFillDepth: 0,
      visibleShelfCards: 0,
      totalMs: 2200
    })
    expect(resolveImportUnboxSampling(1)).toEqual({
      sampledSuccessCards: 1,
      occupiedCubbies: 1,
      shelfFillDepth: 1,
      visibleShelfCards: 1,
      totalMs: 2200
    })
    expect(resolveImportUnboxSampling(3)).toEqual({
      sampledSuccessCards: 3,
      occupiedCubbies: 3,
      shelfFillDepth: 1,
      visibleShelfCards: 3,
      totalMs: 2200
    })
    expect(resolveImportUnboxSampling(8)).toEqual({
      sampledSuccessCards: 8,
      occupiedCubbies: 8,
      shelfFillDepth: 1,
      visibleShelfCards: 8,
      totalMs: 2200
    })
    expect(resolveImportUnboxSampling(16).sampledSuccessCards).toBe(16)
    expect(resolveImportUnboxSampling(128)).toEqual({
      sampledSuccessCards: 16,
      occupiedCubbies: 12,
      shelfFillDepth: 2,
      visibleShelfCards: 24,
      totalMs: 2360
    })
    expect(resolveImportUnboxSampling(500)).toEqual({
      sampledSuccessCards: 16,
      occupiedCubbies: 12,
      shelfFillDepth: 3,
      visibleShelfCards: 36,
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
