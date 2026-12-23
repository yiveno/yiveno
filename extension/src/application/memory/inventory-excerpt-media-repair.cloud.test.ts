import { describe, expect, it } from 'vitest'

import { isExcerptMediaRefRepairableGap } from '@/application/memory/inventory-excerpt-media-repair'

describe('inventory-excerpt-media-repair cloud 态', () => {
  it('cloud_pending 不计入修复认领', () => {
    expect(isExcerptMediaRefRepairableGap('cloud_pending')).toBe(false)
    expect(isExcerptMediaRefRepairableGap('cloud_fetching')).toBe(false)
    expect(isExcerptMediaRefRepairableGap('cloud_failed')).toBe(false)
  })
})
