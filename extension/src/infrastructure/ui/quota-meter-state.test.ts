/**
 * resolveQuotaMeterState：剩余比例 / 语气四态 / 日行 / 耗尽归因契约。
 */
import { describe, expect, it } from 'vitest'
import {
  formatRemainingQuotaPercentLabel,
  resolveQuotaMeterState
} from '@/infrastructure/ui/quota-meter-state'

describe('resolveQuotaMeterState（剩余量语义）', () => {
  it('满额：used=0 → ratio=1 accent', () => {
    expect(
      resolveQuotaMeterState({
        used: 0,
        limit: 60,
        dailyUsed: 0,
        dailyLimit: 10,
        lifetime: false
      })
    ).toEqual({
      ratio: 1,
      remaining: 60,
      tone: 'accent',
      showDaily: false,
      exhaustedBy: null
    })
  })

  it('近满：剩余 90% → accent', () => {
    const state = resolveQuotaMeterState({
      used: 6,
      limit: 60,
      dailyUsed: 0,
      dailyLimit: 10,
      lifetime: false
    })
    expect(state.ratio).toBe(0.9)
    expect(state.remaining).toBe(54)
    expect(state.tone).toBe('accent')
  })

  it('普通态：剩余 70% → accent，不展示日行', () => {
    expect(
      resolveQuotaMeterState({
        used: 30,
        limit: 100,
        dailyUsed: 2,
        dailyLimit: 10,
        lifetime: false
      })
    ).toEqual({
      ratio: 0.7,
      remaining: 70,
      tone: 'accent',
      showDaily: false,
      exhaustedBy: null
    })
  })

  it('近空边界：剩余 21% → accent；剩余 20% → warning', () => {
    expect(
      resolveQuotaMeterState({
        used: 79,
        limit: 100,
        dailyUsed: 0,
        dailyLimit: 10,
        lifetime: false
      }).tone
    ).toBe('accent')
    const nearEmpty = resolveQuotaMeterState({
      used: 80,
      limit: 100,
      dailyUsed: 0,
      dailyLimit: 10,
      lifetime: false
    })
    expect(nearEmpty.tone).toBe('warning')
    expect(nearEmpty.ratio).toBe(0.2)
    expect(nearEmpty.remaining).toBe(20)
  })

  it('耗尽：remaining=0 → danger + exhaustedBy monthly', () => {
    expect(
      resolveQuotaMeterState({
        used: 100,
        limit: 100,
        dailyUsed: 1,
        dailyLimit: 10,
        lifetime: false
      })
    ).toEqual({
      ratio: 0,
      remaining: 0,
      tone: 'danger',
      showDaily: false,
      exhaustedBy: 'monthly'
    })
  })

  it('日先撞线（月剩余 70% 日 100%）→ exhaustedBy daily 且 showDaily', () => {
    expect(
      resolveQuotaMeterState({
        used: 30,
        limit: 100,
        dailyUsed: 10,
        dailyLimit: 10,
        lifetime: false
      })
    ).toEqual({
      ratio: 0.7,
      remaining: 70,
      tone: 'danger',
      showDaily: true,
      exhaustedBy: 'daily'
    })
  })

  it('双耗尽 → 优先 monthly', () => {
    expect(
      resolveQuotaMeterState({
        used: 100,
        limit: 100,
        dailyUsed: 10,
        dailyLimit: 10,
        lifetime: false
      })
    ).toEqual({
      ratio: 0,
      remaining: 0,
      tone: 'danger',
      showDaily: true,
      exhaustedBy: 'monthly'
    })
  })

  it('lifetime 忽略 daily（日已满仍不 showDaily / 不按日 danger）', () => {
    expect(
      resolveQuotaMeterState({
        used: 5,
        limit: 15,
        dailyUsed: 99,
        dailyLimit: 1,
        lifetime: true
      })
    ).toEqual({
      ratio: 10 / 15,
      remaining: 10,
      tone: 'accent',
      showDaily: false,
      exhaustedBy: null
    })
  })

  it('lifetime 耗尽 → exhaustedBy trial', () => {
    expect(
      resolveQuotaMeterState({
        used: 15,
        limit: 15,
        dailyUsed: 0,
        dailyLimit: 0,
        lifetime: true
      }).exhaustedBy
    ).toBe('trial')
  })

  it('limit=0 → 空态 accent', () => {
    expect(
      resolveQuotaMeterState({
        used: 3,
        limit: 0,
        dailyUsed: 1,
        dailyLimit: 5,
        lifetime: false
      })
    ).toEqual({
      ratio: 0,
      remaining: 0,
      tone: 'accent',
      showDaily: false,
      exhaustedBy: null
    })
  })

  it('used 超 limit 时 remaining 夹 0 且 ratio 夹 0', () => {
    expect(
      resolveQuotaMeterState({
        used: 120,
        limit: 100,
        dailyUsed: 0,
        dailyLimit: 10,
        lifetime: false
      })
    ).toEqual({
      ratio: 0,
      remaining: 0,
      tone: 'danger',
      showDaily: false,
      exhaustedBy: 'monthly'
    })
  })
})

describe('formatRemainingQuotaPercentLabel', () => {
  it('已用 8/60 → 剩余 52 → 87%', () => {
    expect(formatRemainingQuotaPercentLabel(8, 60)).toBe('87%')
  })

  it('满额剩余 → 100%', () => {
    expect(formatRemainingQuotaPercentLabel(0, 1000)).toBe('100%')
  })

  it('耗尽 → 0%', () => {
    expect(formatRemainingQuotaPercentLabel(1000, 1000)).toBe('0%')
  })

  it('剩余极小 → <1%（禁四舍五入成 0%）', () => {
    // remaining 4/1000 = 0.4% → <1%
    expect(formatRemainingQuotaPercentLabel(996, 1000)).toBe('<1%')
  })

  it('剩余近满未满 → >99%（禁四舍五入成 100%）', () => {
    // remaining 996/1000 = 99.6% → >99%
    expect(formatRemainingQuotaPercentLabel(4, 1000)).toBe('>99%')
  })
})
