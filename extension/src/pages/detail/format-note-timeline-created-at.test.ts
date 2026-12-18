/**
 * 时间轴时间列三档（今天 / 今年非今天 / 跨年）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  formatNoteTimelineCreatedAt,
  formatNoteTimelineFullAt
} from '@/pages/detail/format-note-timeline-created-at'

vi.mock('@/infrastructure/i18n/t', () => ({
  getUILanguage: () => 'en-US',
  t: (key: string) => key
}))

describe('formatNoteTimelineCreatedAt', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('今天：仅时分', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 18, 21, 30, 0))
    const label = formatNoteTimelineCreatedAt('2026-12-18T10:05:00.000')
    // en-US 2-digit hour/minute；含冒号分隔
    expect(label).toMatch(/\d{1,2}:\d{2}/)
    expect(label).not.toMatch(/2026/)
    expect(label).not.toMatch(/12/)
  })

  it('今年非今天：月日+时分，不含年', () => {
    const now = new Date(2026, 11, 18, 12, 0, 0)
    const label = formatNoteTimelineCreatedAt('2026-03-05T08:09:00.000', now)
    expect(label).toMatch(/03/)
    expect(label).toMatch(/05/)
    expect(label).toMatch(/\d{1,2}:\d{2}/)
    expect(label).not.toMatch(/2026/)
  })

  it('跨年：含年的日期，无时分', () => {
    const now = new Date(2026, 11, 18, 12, 0, 0)
    const label = formatNoteTimelineCreatedAt('2025-11-02T15:40:00.000', now)
    expect(label).toMatch(/2025/)
    expect(label).toMatch(/11/)
    expect(label).toMatch(/02/)
    expect(label).not.toMatch(/:/)
  })

  it('完整档：含年月日时分', () => {
    const full = formatNoteTimelineFullAt('2026-03-05T08:09:00.000')
    expect(full).toMatch(/2026/)
    expect(full).toMatch(/03/)
    expect(full).toMatch(/05/)
    expect(full).toMatch(/\d{1,2}:\d{2}/)
  })
})
