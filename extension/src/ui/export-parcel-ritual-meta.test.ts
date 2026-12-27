/**
 * 包裹标签：大小 / 日期 / 校验 / 收件人。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const tMock = vi.hoisted(() => vi.fn((key: string) => `t:${key}`))

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (...args: unknown[]) => tMock(...(args as [string]))
}))

import { formatLocalCalendarDay } from '@/core/common/format-local-calendar-day'
import { shortChecksumHex, utf8Bytes } from '@/core/memory/export-checksum'
import {
  buildExportParcelRitualLabel,
  formatExportParcelByteSize,
  formatExportParcelDate,
  resolveExportParcelRecipientName
} from '@/ui/export-parcel-ritual-meta'

describe('export-parcel-ritual-meta', () => {
  beforeEach(() => {
    tMock.mockClear()
    tMock.mockImplementation((key: string) => `t:${key}`)
  })

  it('shortChecksumHex 稳定 8 位（core；标签用）', () => {
    const a = shortChecksumHex(utf8Bytes('hello'))
    const b = shortChecksumHex(utf8Bytes('hello'))
    const c = shortChecksumHex(utf8Bytes('world'))
    expect(a).toMatch(/^[0-9a-f]{8}$/)
    expect(a).toBe(b)
    expect(a).not.toBe(c)
  })

  it('formatExportParcelByteSize 分档', () => {
    expect(formatExportParcelByteSize(512)).toBe('512 B')
    expect(formatExportParcelByteSize(2048)).toBe('2.0 KB')
    expect(formatExportParcelByteSize(2 * 1024 * 1024)).toBe('2.0 MB')
  })

  it('formatExportParcelDate 委托 formatLocalCalendarDay（本地日，非 UTC）', () => {
    const local = new Date(2026, 11, 28, 22, 30, 0)
    expect(formatExportParcelDate(local)).toBe('2026-12-28')
    expect(formatExportParcelDate(local)).toBe(formatLocalCalendarDay(local))
    // 包装层直调共用函数；实现细节锁在 format-local-calendar-day
    expect(formatExportParcelDate.toString()).toContain('formatLocalCalendarDay')
  })

  it('buildExportParcelRitualLabel 汇总字段', () => {
    const exportedAt = new Date(2026, 11, 28, 9, 0, 0)
    const label = buildExportParcelRitualLabel({
      itemCount: 7,
      byteLength: 4096,
      checksumShort: 'deadbeef99',
      exportedAt
    })
    expect(label.itemCount).toBe(7)
    expect(label.sizeLabel).toBe('4.0 KB')
    expect(label.dateLabel).toBe(formatExportParcelDate(exportedAt))
    expect(label.checksumShort).toBe('deadbeef')
  })

  it('resolveExportParcelRecipientName：显示名 → 邮箱前缀 → 匿名', () => {
    expect(resolveExportParcelRecipientName({ displayName: 'Ada', email: 'ada@example.com' })).toBe(
      'Ada'
    )
    expect(resolveExportParcelRecipientName({ displayName: '  ', email: 'bob@x.io' })).toBe('bob')
    expect(resolveExportParcelRecipientName({ displayName: null, email: null })).toBe(
      't:export_parcel_ritual_to_anonymous'
    )
    expect(tMock).toHaveBeenCalledWith('export_parcel_ritual_to_anonymous')
  })
})
