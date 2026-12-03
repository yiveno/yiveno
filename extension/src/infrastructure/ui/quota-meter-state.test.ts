/**
 * resolveQuotaMeterState：比例 / 语气 / 日行 / 耗尽归因契约。
 */
import { describe, expect, it } from 'vitest'
import { resolveQuotaMeterState } from '@/infrastructure/ui/quota-meter-state'

describe('resolveQuotaMeterState', () => {
  it('普通态：未近上限 → accent，不展示日行', () => {
    expect(
      resolveQuotaMeterState({
        used: 30,
        limit: 100,
        dailyUsed: 2,
        dailyLimit: 10,
        lifetime: false
      })
    ).toEqual({
      ratio: 0.3,
      remaining: 70,
      tone: 'accent',
      showDaily: false,
      exhaustedBy: null
    })
  })

  it('80% 边界：79% → accent', () => {
    expect(
      resolveQuotaMeterState({
        used: 79,
        limit: 100,
        dailyUsed: 0,
        dailyLimit: 10,
        lifetime: false
      }).tone
    ).toBe('accent')
  })

  it('80% 边界：80% → warning', () => {
    const state = resolveQuotaMeterState({
      used: 80,
      limit: 100,
      dailyUsed: 0,
      dailyLimit: 10,
      lifetime: false
    })
    expect(state.tone).toBe('warning')
    expect(state.ratio).toBe(0.8)
    expect(state.remaining).toBe(20)
    expect(state.showDaily).toBe(false)
    expect(state.exhaustedBy).toBeNull()
  })

  it('月耗尽 → danger + exhaustedBy monthly', () => {
    expect(
      resolveQuotaMeterState({
        used: 100,
        limit: 100,
        dailyUsed: 1,
        dailyLimit: 10,
        lifetime: false
      })
    ).toEqual({
      ratio: 1,
      remaining: 0,
      tone: 'danger',
      showDaily: false,
      exhaustedBy: 'monthly'
    })
  })

  it('日先撞线（月 30% 日 100%）→ exhaustedBy daily 且 showDaily', () => {
    expect(
      resolveQuotaMeterState({
        used: 30,
        limit: 100,
        dailyUsed: 10,
        dailyLimit: 10,
        lifetime: false
      })
    ).toEqual({
      ratio: 0.3,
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
      ratio: 1,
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
      ratio: 5 / 15,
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

  it('used 超 limit 时 remaining 夹 0 且 ratio 夹 1', () => {
    expect(
      resolveQuotaMeterState({
        used: 120,
        limit: 100,
        dailyUsed: 0,
        dailyLimit: 10,
        lifetime: false
      })
    ).toEqual({
      ratio: 1,
      remaining: 0,
      tone: 'danger',
      showDaily: false,
      exhaustedBy: 'monthly'
    })
  })
})
