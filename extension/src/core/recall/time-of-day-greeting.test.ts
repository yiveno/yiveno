import { describe, expect, it } from 'vitest'

import { resolveTimeOfDayPeriod } from '@/core/recall/time-of-day-greeting'

describe('resolveTimeOfDayPeriod', () => {
  it('划时段：清晨 / 午后 / 傍晚 / 深夜', () => {
    expect(resolveTimeOfDayPeriod(new Date(2026, 0, 1, 5, 0))).toBe('morning')
    expect(resolveTimeOfDayPeriod(new Date(2026, 0, 1, 11, 59))).toBe('morning')
    expect(resolveTimeOfDayPeriod(new Date(2026, 0, 1, 12, 0))).toBe('afternoon')
    expect(resolveTimeOfDayPeriod(new Date(2026, 0, 1, 16, 59))).toBe('afternoon')
    expect(resolveTimeOfDayPeriod(new Date(2026, 0, 1, 17, 0))).toBe('evening')
    expect(resolveTimeOfDayPeriod(new Date(2026, 0, 1, 21, 59))).toBe('evening')
    expect(resolveTimeOfDayPeriod(new Date(2026, 0, 1, 22, 0))).toBe('night')
    expect(resolveTimeOfDayPeriod(new Date(2026, 0, 1, 4, 59))).toBe('night')
  })
})
