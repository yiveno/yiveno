/**
 * 导出包裹仪式时序：条数联动、时长封顶、跳过、RM。
 */
import { describe, expect, it } from 'vitest'

import {
  buildExportPackageRitualSchedule,
  EXPORT_PACKAGE_RITUAL_INDIVIDUAL_MAX,
  EXPORT_PACKAGE_RITUAL_MS,
  EXPORT_PACKAGE_RITUAL_TOTAL_CAP_MS,
  resolveExportPackageRitualFlySlots,
  skipExportPackageRitualSchedule
} from '@/ui/export-package-ritual-schedule'

describe('resolveExportPackageRitualFlySlots', () => {
  it('飞入元素条数联动：≤4 仅逐条；>4 加汇流股', () => {
    expect(resolveExportPackageRitualFlySlots(0)).toEqual({
      itemCount: 0,
      individualCount: 0,
      hasStream: false,
      flyElementCount: 0
    })
    expect(resolveExportPackageRitualFlySlots(3)).toEqual({
      itemCount: 3,
      individualCount: 3,
      hasStream: false,
      flyElementCount: 3
    })
    expect(resolveExportPackageRitualFlySlots(4)).toEqual({
      itemCount: 4,
      individualCount: 4,
      hasStream: false,
      flyElementCount: 4
    })
    expect(resolveExportPackageRitualFlySlots(40)).toEqual({
      itemCount: 40,
      individualCount: EXPORT_PACKAGE_RITUAL_INDIVIDUAL_MAX,
      hasStream: true,
      flyElementCount: EXPORT_PACKAGE_RITUAL_INDIVIDUAL_MAX + 1
    })
  })
})

describe('buildExportPackageRitualSchedule', () => {
  it('条数联动：少条仅逐条；多条出现 stream 股', () => {
    const few = buildExportPackageRitualSchedule({ itemCount: 3 })
    expect(few.throws).toHaveLength(3)
    expect(few.throws.every(t => t.kind === 'individual')).toBe(true)
    expect(few.hasStream).toBe(false)
    expect(few.throws[0]?.delayMs).toBe(0)
    expect(few.throws[1]?.delayMs).toBe(EXPORT_PACKAGE_RITUAL_MS.short)
    expect(few.totalMs).toBeGreaterThan(few.throws[2]!.delayMs)

    const many = buildExportPackageRitualSchedule({ itemCount: 40 })
    expect(many.hasStream).toBe(true)
    expect(many.throws.filter(t => t.kind === 'individual')).toHaveLength(
      EXPORT_PACKAGE_RITUAL_INDIVIDUAL_MAX
    )
    expect(many.throws.filter(t => t.kind === 'stream')).toHaveLength(1)
    expect(many.itemCount).toBe(40)
    expect(many.totalMs).toBeGreaterThanOrEqual(few.totalMs)
  })

  it('时长封顶：极大条数 totalMs ≤ cap 且 capped', () => {
    const plan = buildExportPackageRitualSchedule({ itemCount: 10_000 })
    expect(plan.totalMs).toBeLessThanOrEqual(EXPORT_PACKAGE_RITUAL_TOTAL_CAP_MS)
    expect(plan.capped).toBe(true)
    expect(plan.doneAtMs).toBe(plan.totalMs)
    expect(plan.sealAtMs).toBeLessThanOrEqual(plan.labelAtMs)
    expect(plan.labelAtMs).toBeLessThanOrEqual(plan.doneAtMs)
  })

  it('跳过：直落完成态（throws 空、totalMs=0）', () => {
    const plan = buildExportPackageRitualSchedule({ itemCount: 12 })
    const skipped = skipExportPackageRitualSchedule(plan)
    expect(skipped.throws).toEqual([])
    expect(skipped.totalMs).toBe(0)
    expect(skipped.doneAtMs).toBe(0)
    expect(skipped.itemCount).toBe(12)
  })

  it('RM：reducedMotion 直接完成态', () => {
    const plan = buildExportPackageRitualSchedule({ itemCount: 25, reducedMotion: true })
    expect(plan.reducedMotion).toBe(true)
    expect(plan.throws).toEqual([])
    expect(plan.totalMs).toBe(0)
    expect(plan.hasStream).toBe(false)
  })

  it('0 条仍可封箱贴标时序（无投掷）', () => {
    const plan = buildExportPackageRitualSchedule({ itemCount: 0 })
    expect(plan.throws).toEqual([])
    expect(plan.hasStream).toBe(false)
    expect(plan.totalMs).toBeGreaterThan(0)
    expect(plan.sealAtMs).toBeLessThanOrEqual(plan.labelAtMs)
  })
})
