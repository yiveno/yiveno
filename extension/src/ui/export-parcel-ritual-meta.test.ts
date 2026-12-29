/**
 * 包裹标签：大小 / 日期 / 校验 / 收件人。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { beforeEach, describe, expect, it, vi } from 'vitest'

const tMock = vi.hoisted(() => vi.fn((key: string) => `t:${key}`))

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (...args: unknown[]) => tMock(...(args as [string]))
}))

import { formatLocalCalendarDay } from '@/core/common/format-local-calendar-day'
import { shortChecksumHex, utf8Bytes } from '@/core/memory/export-checksum'
import {
  buildExportParcelRitualLabel,
  computeExportContentChecksum,
  formatExportParcelByteSize,
  formatExportParcelDate,
  resolveExportParcelRecipientName
} from '@/ui/export-parcel-ritual-meta'

const metaSource = readFileSync(
  resolve(import.meta.dirname, 'export-parcel-ritual-meta.ts'),
  'utf8'
)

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

  it('CHK 内容稳定哈希：同内容同码、不掺时间或随机、不同内容异码', () => {
    // 1. 纯文本与字节视图同内容同码、异内容异码
    const textA = computeExportContentChecksum('# Highlights\n- item 1')
    const textB = computeExportContentChecksum('# Highlights\n- item 1')
    const textC = computeExportContentChecksum('# Highlights\n- item 2')
    const bytesA = computeExportContentChecksum(utf8Bytes('# Highlights\n- item 1'))
    expect(textA).toMatch(/^[0-9a-f]{8}$/)
    expect(textA).toBe(textB)
    expect(textA).toBe(bytesA)
    expect(textA).not.toBe(textC)

    // 2. JSON/对象信封剥离顶层 exportedAt 且键序无关：不同时刻导出同内容必同码
    const jsonT1 = JSON.stringify({
      formatVersion: 2,
      exportedAt: '2026-12-28T08:00:00.000Z',
      ownerId: 'u1',
      items: [{ id: '1', text: 'alpha' }]
    })
    const jsonT2 = JSON.stringify({
      items: [{ text: 'alpha', id: '1' }],
      ownerId: 'u1',
      exportedAt: '2026-12-30T23:59:59.999Z',
      formatVersion: 2
    })
    const jsonMutated = JSON.stringify({
      formatVersion: 2,
      exportedAt: '2026-12-28T08:00:00.000Z',
      ownerId: 'u1',
      items: [{ id: '1', text: 'beta' }]
    })
    expect(computeExportContentChecksum(jsonT1)).toBe(computeExportContentChecksum(jsonT2))
    expect(computeExportContentChecksum(jsonT1)).toBe(
      computeExportContentChecksum({
        formatVersion: 2,
        exportedAt: '2099-01-01T00:00:00.000Z',
        ownerId: 'u1',
        items: [{ id: '1', text: 'alpha' }]
      })
    )
    expect(computeExportContentChecksum(jsonT1)).not.toBe(computeExportContentChecksum(jsonMutated))

    // 3. buildExportParcelRitualLabel 传 content 时 CHK 仅由内容决定，不受 exportedAt 影响
    const labelT1 = buildExportParcelRitualLabel({
      itemCount: 1,
      byteLength: jsonT1.length,
      exportedAt: new Date(2026, 11, 28, 9, 0, 0),
      content: jsonT1
    })
    const labelT2 = buildExportParcelRitualLabel({
      itemCount: 1,
      byteLength: jsonT2.length,
      exportedAt: new Date(2026, 11, 30, 18, 30, 0),
      content: jsonT2
    })
    expect(labelT1.checksumShort).toBe(labelT2.checksumShort)
    expect(labelT1.dateLabel).toBe('2026-12-28')
    expect(labelT2.dateLabel).toBe('2026-12-30')

    // 4. 源码契约：禁掺入系统时间或随机数
    expect(metaSource).not.toMatch(
      /\bDate\.now\s*\(|\bnew Date\s*\(|\bMath\.random\s*\(|randomUUID/
    )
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
