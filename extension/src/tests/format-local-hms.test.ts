import { describe, expect, it } from 'vitest'

import { formatLocalHms } from '../../vite/format-local-hms'

describe('formatLocalHms', () => {
  it('本地时区零填充 HH:MM:SS', () => {
    const d = new Date(2026, 0, 1, 9, 5, 7)
    expect(formatLocalHms(d)).toBe('09:05:07')
  })

  it('不走 UTC / toISOString', () => {
    expect(formatLocalHms.toString()).toMatch(/getHours/)
    expect(formatLocalHms.toString()).toMatch(/getMinutes/)
    expect(formatLocalHms.toString()).toMatch(/getSeconds/)
    expect(formatLocalHms.toString()).not.toMatch(/toISOString/)
  })
})
