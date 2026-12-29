import { describe, expect, test } from 'bun:test'

import {
  listUtcMonthsInclusive,
  nextUtcMonthBoundaryIso,
  readPeriodUsageCount,
  resolveQuotaPeriodBinding,
  utcYmd
} from './quota-billing-cycle'

describe('nextUtcMonthBoundaryIso', () => {
  test('月中 → 下月 1 日', () => {
    expect(nextUtcMonthBoundaryIso(new Date('2026-05-15T12:34:56.789Z'))).toBe(
      '2026-06-01T00:00:00.000Z'
    )
  })

  test('12 月 → 跨年', () => {
    expect(nextUtcMonthBoundaryIso(new Date('2026-12-31T23:59:59.999Z'))).toBe(
      '2027-01-01T00:00:00.000Z'
    )
  })
})

describe('resolveQuotaPeriodBinding', () => {
  test('Free → 自然月后缀 + 下月界', () => {
    const now = new Date('2026-12-30T08:00:00.000Z')
    const binding = resolveQuotaPeriodBinding({ isPro: false, now })
    expect(binding.cycleSuffix).toBe('2026-12')
    expect(binding.resetsAt).toBe('2027-01-01T00:00:00.000Z')
    expect(binding.seedFromLegacy).toBe(false)
  })

  test('Pro 订阅日当天（新订/续订）→ p:日键，不承接旧月', () => {
    const now = new Date('2026-12-15T10:00:00.000Z')
    const binding = resolveQuotaPeriodBinding({
      isPro: true,
      currentPeriodStart: '2026-12-15T00:00:00.000Z',
      currentPeriodEnd: '2027-01-15T00:00:00.000Z',
      now
    })
    expect(binding.cycleSuffix).toBe('p:2026-12-15')
    expect(binding.resetsAt).toBe('2027-01-15T00:00:00.000Z')
    expect(binding.seedFromLegacy).toBe(false)
    expect(binding.legacyMonthSuffixes).toEqual([])
  })

  test('Pro 订阅日前一天仍在上周期 → 上周期终点为续订日', () => {
    const now = new Date('2027-01-14T23:00:00.000Z')
    const binding = resolveQuotaPeriodBinding({
      isPro: true,
      currentPeriodStart: '2026-12-15T00:00:00.000Z',
      currentPeriodEnd: '2027-01-15T00:00:00.000Z',
      now
    })
    expect(binding.cycleSuffix).toBe('p:2026-12-15')
    expect(binding.resetsAt).toBe('2027-01-15T00:00:00.000Z')
    expect(binding.seedFromLegacy).toBe(true)
  })

  test('Pro 跨月 31 号起点：周期后缀用 UTC 日，终点跟订阅', () => {
    const now = new Date('2026-02-10T12:00:00.000Z')
    const binding = resolveQuotaPeriodBinding({
      isPro: true,
      currentPeriodStart: '2026-01-31T00:00:00.000Z',
      currentPeriodEnd: '2026-02-28T00:00:00.000Z',
      now
    })
    expect(binding.cycleSuffix).toBe('p:2026-01-31')
    expect(binding.resetsAt).toBe('2026-02-28T00:00:00.000Z')
    expect(binding.legacyMonthSuffixes).toEqual(['2026-01', '2026-02'])
  })

  test('Pro 闰年 2/29 起点', () => {
    const now = new Date('2028-03-01T00:00:00.000Z')
    const binding = resolveQuotaPeriodBinding({
      isPro: true,
      currentPeriodStart: '2028-02-29T00:00:00.000Z',
      currentPeriodEnd: '2028-03-29T00:00:00.000Z',
      now
    })
    expect(utcYmd('2028-02-29T00:00:00.000Z')).toBe('2028-02-29')
    expect(binding.cycleSuffix).toBe('p:2028-02-29')
    expect(binding.resetsAt).toBe('2028-03-29T00:00:00.000Z')
  })

  test('Pro 缺周期字段 → 退回自然月', () => {
    const now = new Date('2026-12-30T08:00:00.000Z')
    const binding = resolveQuotaPeriodBinding({ isPro: true, now })
    expect(binding.cycleSuffix).toBe('2026-12')
    expect(binding.resetsAt).toBe('2027-01-01T00:00:00.000Z')
  })
})

describe('listUtcMonthsInclusive', () => {
  test('跨月含端点', () => {
    expect(
      listUtcMonthsInclusive('2026-12-15T00:00:00.000Z', new Date('2027-01-10T00:00:00.000Z'))
    ).toEqual(['2026-12', '2027-01'])
  })
})

describe('readPeriodUsageCount 迁移不清零', () => {
  test('周期键已有值 → 直接用，不累加旧月', async () => {
    const store = new Map<string, string>([
      ['period', '7'],
      ['legacy-a', '40'],
      ['legacy-b', '3']
    ])
    const used = await readPeriodUsageCount({
      get: async key => store.get(key) ?? null,
      periodKey: 'period',
      legacyKeys: ['legacy-a', 'legacy-b'],
      seedFromLegacy: true
    })
    expect(used).toBe(7)
  })

  test('周期键未命中 + 允许迁移 → 累加旧自然月', async () => {
    const store = new Map<string, string>([
      ['legacy-a', '40'],
      ['legacy-b', '3']
    ])
    const used = await readPeriodUsageCount({
      get: async key => store.get(key) ?? null,
      periodKey: 'period',
      legacyKeys: ['legacy-a', 'legacy-b'],
      seedFromLegacy: true
    })
    expect(used).toBe(43)
  })

  test('续订日当天不迁移 → 0', async () => {
    const store = new Map<string, string>([['legacy-a', '99']])
    const used = await readPeriodUsageCount({
      get: async key => store.get(key) ?? null,
      periodKey: 'period',
      legacyKeys: ['legacy-a'],
      seedFromLegacy: false
    })
    expect(used).toBe(0)
  })
})
