import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const getUILanguageMock = vi.fn(() => 'en-US')

vi.mock('@/infrastructure/i18n/t', () => ({
  getUILanguage: () => getUILanguageMock()
}))

import {
  formatLocalizedDateTime,
  formatVaultSavedAt
} from '@/infrastructure/i18n/format-vault-saved-at'

describe('formatVaultSavedAt', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('当年条目不含年份', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-16T12:00:00.000Z'))
    const label = formatVaultSavedAt('2026-03-10T08:30:00.000Z')
    expect(label).toMatch(/Mar/)
    expect(label).not.toMatch(/2026/)
  })

  it('往年条目含年份', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-16T12:00:00.000Z'))
    const label = formatVaultSavedAt('2025-03-10T08:30:00.000Z')
    expect(label).toMatch(/2025/)
  })

  it('非法 ISO 返回空串', () => {
    expect(formatVaultSavedAt('')).toBe('')
    expect(formatVaultSavedAt('not-a-date')).toBe('')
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
    // 本地时区换算后须含时分（如 5:59 PM）；不锁死具体时区数字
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
