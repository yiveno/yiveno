/**
 * 包裹标签：大小 / 日期 / 校验。
 */
import { describe, expect, it } from 'vitest'

import {
  buildExportPackageRitualLabel,
  formatExportByteSize,
  formatExportPackageDate,
  shortChecksumHex,
  utf8Bytes
} from '@/ui/export-package-ritual-meta'

describe('export-package-ritual-meta', () => {
  it('shortChecksumHex 稳定 8 位', () => {
    const a = shortChecksumHex(utf8Bytes('hello'))
    const b = shortChecksumHex(utf8Bytes('hello'))
    const c = shortChecksumHex(utf8Bytes('world'))
    expect(a).toMatch(/^[0-9a-f]{8}$/)
    expect(a).toBe(b)
    expect(a).not.toBe(c)
  })

  it('formatExportByteSize 分档', () => {
    expect(formatExportByteSize(512)).toBe('512 B')
    expect(formatExportByteSize(2048)).toBe('2.0 KB')
    expect(formatExportByteSize(2 * 1024 * 1024)).toBe('2.0 MB')
  })

  it('formatExportPackageDate 用本地时区日历日（非 toISOString UTC）', () => {
    const local = new Date(2026, 11, 28, 22, 30, 0)
    expect(formatExportPackageDate(local)).toBe('2026-12-28')
    // 源码契约：走 getFullYear/getMonth/getDate
    expect(formatExportPackageDate.toString()).toMatch(/getFullYear/)
    expect(formatExportPackageDate.toString()).toMatch(/getMonth/)
    expect(formatExportPackageDate.toString()).toMatch(/getDate/)
    expect(formatExportPackageDate.toString()).not.toMatch(/toISOString/)
  })

  it('buildExportPackageRitualLabel 汇总字段', () => {
    const exportedAt = new Date(2026, 11, 28, 9, 0, 0)
    const label = buildExportPackageRitualLabel({
      itemCount: 7,
      byteLength: 4096,
      checksumShort: 'deadbeef99',
      exportedAt
    })
    expect(label.itemCount).toBe(7)
    expect(label.sizeLabel).toBe('4.0 KB')
    expect(label.dateLabel).toBe(formatExportPackageDate(exportedAt))
    expect(label.checksumShort).toBe('deadbeef')
  })
})
