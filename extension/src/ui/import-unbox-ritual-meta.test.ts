import { beforeEach, describe, expect, it, vi } from 'vitest'

const tMock = vi.hoisted(() => vi.fn((key: string) => `t:${key}`))

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (...args: unknown[]) => tMock(...(args as [string]))
}))

import {
  formatImportUnboxFooterFailLabel,
  formatImportUnboxFailureLine,
  formatImportUnboxOwnerPrintLabel,
  resolveImportUnboxOwnerInitial,
  resolveImportUnboxOwnerLabel,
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

describe('formatImportUnboxFooterFailLabel', () => {
  const labels = {
    failedBoth: (total: string, dup: string, unrec: string) =>
      `失败 ${total} 条（重复 ${dup}、无法识别 ${unrec}）`,
    failedDupOnly: (total: string, dup: string) => `失败 ${total} 条（重复 ${dup}）`,
    failedUnrecOnly: (total: string, unrec: string) => `失败 ${total} 条（无法识别 ${unrec}）`
  }

  it('双分 / 仅重复 / 仅无法识别；全 0 空串', () => {
    expect(formatImportUnboxFooterFailLabel(2, 3, labels)).toBe('失败 5 条（重复 2、无法识别 3）')
    expect(formatImportUnboxFooterFailLabel(4, 0, labels)).toBe('失败 4 条（重复 4）')
    expect(formatImportUnboxFooterFailLabel(0, 2, labels)).toBe('失败 2 条（无法识别 2）')
    expect(formatImportUnboxFooterFailLabel(0, 0, labels)).toBe('')
  })
})

describe('箱体用户标识解析', () => {
  beforeEach(() => {
    tMock.mockClear()
    tMock.mockImplementation((key: string) => `t:${key}`)
  })

  it('resolveImportUnboxOwnerLabel：显示名 → 邮箱前缀 → 匿名', () => {
    expect(resolveImportUnboxOwnerLabel({ displayName: 'Ada', email: 'ada@example.com' })).toBe(
      'Ada'
    )
    expect(resolveImportUnboxOwnerLabel({ displayName: '  ', email: 'bob@x.io' })).toBe('bob')
    expect(resolveImportUnboxOwnerLabel({ displayName: null, email: null })).toBe(
      't:export_parcel_ritual_to_anonymous'
    )
    expect(tMock).toHaveBeenCalledWith('export_parcel_ritual_to_anonymous')
  })

  it('首字按码点；印刷字标截断', () => {
    expect(resolveImportUnboxOwnerInitial('张三')).toBe('张')
    expect(resolveImportUnboxOwnerInitial('Ada')).toBe('A')
    expect(resolveImportUnboxOwnerInitial('')).toBe('?')
    expect(formatImportUnboxOwnerPrintLabel('Short')).toBe('Short')
    expect(formatImportUnboxOwnerPrintLabel('abcdefghijklmnop')).toBe('abcdefghijklm…')
    expect(formatImportUnboxOwnerPrintLabel('abcdefghijklmnop', 10)).toBe('abcdefghi…')
  })
})
