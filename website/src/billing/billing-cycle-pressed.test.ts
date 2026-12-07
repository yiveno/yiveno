import { describe, expect, it } from 'vitest'

import { billingCycleAriaPressed } from './billing-cycle-pressed'

describe('billingCycleAriaPressed', () => {
  it('month 选中时 month=true、year=false', () => {
    expect(billingCycleAriaPressed('month', 'month')).toBe(true)
    expect(billingCycleAriaPressed('month', 'year')).toBe(false)
  })

  it('year 选中时 year=true、month=false', () => {
    expect(billingCycleAriaPressed('year', 'year')).toBe(true)
    expect(billingCycleAriaPressed('year', 'month')).toBe(false)
  })
})
