import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const getUILanguageMock = vi.fn(() => 'en')
const tMock = vi.fn((key: string, subs?: string | string[]) => {
  const s = Array.isArray(subs) ? subs : subs != null ? [subs] : []
  if (key === 'relative_time_just_now') return 'just now'
  if (key === 'relative_time_month_day') return `${s[0]}/${s[1]}`
  if (key === 'relative_time_year_month_day') return `${s[0]}-${s[1]}-${s[2]}`
  return key
})

vi.mock('@/infrastructure/i18n/t', () => ({
  getUILanguage: () => getUILanguageMock(),
  t: (key: string, subs?: string | string[]) => tMock(key, subs)
}))

import {
  formatLocalizedDateTime,
  formatVaultSavedAt,
  formatVaultSavedAtTitle
} from '@/infrastructure/i18n/format-vault-saved-at'

describe('formatVaultSavedAt', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('当年条目相对月日（非绝对 Mar）', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 10, 16, 12, 0, 0))
    const label = formatVaultSavedAt(new Date(2026, 2, 10, 8, 30, 0).toISOString())
    expect(label).toBe('3/10')
  })

  it('往年条目跨年', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 10, 16, 12, 0, 0))
    const label = formatVaultSavedAt(new Date(2025, 2, 10, 8, 30, 0).toISOString())
    expect(label).toBe('2025-3-10')
  })

  it('非法 ISO 返回空串', () => {
    expect(formatVaultSavedAt('')).toBe('')
    expect(formatVaultSavedAt('not-a-date')).toBe('')
  })
})

describe('formatVaultSavedAtTitle', () => {
  it('返回绝对时间串', () => {
    getUILanguageMock.mockReturnValue('en')
    const title = formatVaultSavedAtTitle('2026-03-10T08:30:00.000Z')
    expect(title.length).toBeGreaterThan(0)
    expect(title).toMatch(/2026/)
  })
})

describe('formatLocalizedDateTime', () => {
  beforeEach(() => {
    getUILanguageMock.mockReset()
    getUILanguageMock.mockReturnValue('en-US')
  })

  it('en：含年月日与时分，非原始 ISO', () => {
    getUILanguageMock.mockReturnValue('en-US')
    const label = formatLocalizedDateTime('2026-12-08T09:59:07.072Z')
    expect(label).toMatch(/2026/)
    expect(label).toMatch(/Dec/)
    expect(label).toMatch(/8/)
    expect(label).toMatch(/\d{1,2}:\d{2}/)
    expect(label).not.toContain('T')
    expect(label).not.toContain('Z')
  })

  it('zh_CN：含年月日与时分，非原始 ISO', () => {
    getUILanguageMock.mockReturnValue('zh-CN')
    const label = formatLocalizedDateTime('2026-12-08T09:59:07.072Z')
    expect(label).toMatch(/2026/)
    expect(label).toMatch(/12/)
    expect(label).toMatch(/8/)
    expect(label).toMatch(/\d{1,2}:\d{2}/)
    expect(label).not.toContain('T09:59:07')
    expect(label).not.toContain('.072Z')
  })

  it('非法 ISO 返回空串', () => {
    expect(formatLocalizedDateTime('')).toBe('')
    expect(formatLocalizedDateTime('not-a-date')).toBe('')
  })
})
