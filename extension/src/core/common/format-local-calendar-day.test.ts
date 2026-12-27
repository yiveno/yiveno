/**
 * 本地日历日：导出文件名与面单共用。
 */
import { describe, expect, it } from 'vitest'

import { formatLocalCalendarDay } from '@/core/common/format-local-calendar-day'

describe('formatLocalCalendarDay', () => {
  it('用本地 getFullYear/Month/Date，不用 toISOString UTC', () => {
    const local = new Date(2026, 11, 28, 22, 30, 0)
    expect(formatLocalCalendarDay(local)).toBe('2026-12-28')
    expect(formatLocalCalendarDay.toString()).toMatch(/getFullYear/)
    expect(formatLocalCalendarDay.toString()).toMatch(/getMonth/)
    expect(formatLocalCalendarDay.toString()).toMatch(/getDate/)
    expect(formatLocalCalendarDay.toString()).not.toMatch(/toISOString/)
  })

  it('非法日期回退占位', () => {
    expect(formatLocalCalendarDay(new Date(Number.NaN))).toBe('----.--.--')
  })
})
