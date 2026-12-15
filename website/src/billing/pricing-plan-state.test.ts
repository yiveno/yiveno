import { describe, expect, it } from 'vitest'

import {
  buildPricingNextPath,
  isValidPeriodEndIso,
  resolvePricingPlanState,
  sanitizePricingCycle,
  type ResolvePricingPlanStateInput
} from './pricing-plan-state'

function state(partial: ResolvePricingPlanStateInput) {
  return resolvePricingPlanState(partial)
}

describe('resolvePricingPlanState', () => {
  it('unknown：两卡无标记，CTA 均为 skeleton', () => {
    expect(
      state({
        authPhase: 'unknown',
        subscription: { status: 'pending' },
        checkoutHint: null
      })
    ).toEqual({
      currentPlan: null,
      freeCta: { kind: 'skeleton' },
      proCta: { kind: 'skeleton' },
      proUntilFreeIso: null
    })
  })

  it('signed_out：无标记；Free 登录 / Pro 登录后升级', () => {
    expect(
      state({
        authPhase: 'signed_out',
        subscription: { status: 'pending' },
        checkoutHint: null
      })
    ).toEqual({
      currentPlan: null,
      freeCta: { kind: 'sign_in' },
      proCta: { kind: 'sign_in_subscribe' },
      proUntilFreeIso: null
    })
  })

  it('confirmed Free：标 Free；Pro 可升级', () => {
    expect(
      state({
        authPhase: 'signed_in',
        subscription: {
          status: 'ok',
          isPro: false,
          cancelAtPeriodEnd: false,
          currentPeriodEnd: null
        },
        checkoutHint: null
      })
    ).toEqual({
      currentPlan: 'free',
      freeCta: { kind: 'current_status' },
      proCta: { kind: 'subscribe' },
      proUntilFreeIso: null
    })
  })

  it('confirmed Pro：标 Pro；Free 为已包含；无 until 行', () => {
    expect(
      state({
        authPhase: 'signed_in',
        subscription: {
          status: 'ok',
          isPro: true,
          cancelAtPeriodEnd: false,
          currentPeriodEnd: '2027-01-01T00:00:00.000Z'
        },
        checkoutHint: null
      })
    ).toEqual({
      currentPlan: 'pro',
      freeCta: { kind: 'included_in_pro' },
      proCta: { kind: 'manage_note' },
      proUntilFreeIso: null
    })
  })

  it('Pro 且 cancelAtPeriodEnd：仍标 Pro；合法日期给出 until iso', () => {
    const end = '2026-12-31T00:00:00.000Z'
    expect(
      state({
        authPhase: 'signed_in',
        subscription: {
          status: 'ok',
          isPro: true,
          cancelAtPeriodEnd: true,
          currentPeriodEnd: end
        },
        checkoutHint: null
      })
    ).toEqual({
      currentPlan: 'pro',
      freeCta: { kind: 'included_in_pro' },
      proCta: { kind: 'manage_note' },
      proUntilFreeIso: end
    })
  })

  it('Pro 周期末取消但日期非法：不编造 until', () => {
    expect(
      state({
        authPhase: 'signed_in',
        subscription: {
          status: 'ok',
          isPro: true,
          cancelAtPeriodEnd: true,
          currentPeriodEnd: 'not-a-date'
        },
        checkoutHint: null
      }).proUntilFreeIso
    ).toBeNull()
  })

  it('error（鉴权阶段）：无标记；Free 未知 / Pro 重试', () => {
    expect(
      state({
        authPhase: 'error',
        subscription: { status: 'error' },
        checkoutHint: null
      })
    ).toEqual({
      currentPlan: null,
      freeCta: { kind: 'plan_unknown' },
      proCta: { kind: 'retry' },
      proUntilFreeIso: null
    })
  })

  it('signed_in 订阅拉取失败：同 error CTA', () => {
    expect(
      state({
        authPhase: 'signed_in',
        subscription: { status: 'error' },
        checkoutHint: null
      })
    ).toEqual({
      currentPlan: null,
      freeCta: { kind: 'plan_unknown' },
      proCta: { kind: 'retry' },
      proUntilFreeIso: null
    })
  })

  it('checkout pending 且尚未 Pro：不标；Free skeleton / Pro confirming', () => {
    expect(
      state({
        authPhase: 'signed_in',
        subscription: {
          status: 'ok',
          isPro: false,
          cancelAtPeriodEnd: false,
          currentPeriodEnd: null
        },
        checkoutHint: 'pending'
      })
    ).toEqual({
      currentPlan: null,
      freeCta: { kind: 'skeleton' },
      proCta: { kind: 'confirming' },
      proUntilFreeIso: null
    })
  })

  it('checkout pending 但已验为 Pro：切 confirmed Pro', () => {
    expect(
      state({
        authPhase: 'signed_in',
        subscription: {
          status: 'ok',
          isPro: true,
          cancelAtPeriodEnd: false,
          currentPeriodEnd: null
        },
        checkoutHint: 'pending'
      }).currentPlan
    ).toBe('pro')
  })

  it('checkout failed 后按真实套餐恢复（Free）', () => {
    expect(
      state({
        authPhase: 'signed_in',
        subscription: {
          status: 'ok',
          isPro: false,
          cancelAtPeriodEnd: false,
          currentPeriodEnd: null
        },
        checkoutHint: 'failed'
      })
    ).toEqual({
      currentPlan: 'free',
      freeCta: { kind: 'current_status' },
      proCta: { kind: 'subscribe' },
      proUntilFreeIso: null
    })
  })

  it('checkout failed 后按真实套餐恢复（Pro）', () => {
    expect(
      state({
        authPhase: 'signed_in',
        subscription: {
          status: 'ok',
          isPro: true,
          cancelAtPeriodEnd: false,
          currentPeriodEnd: null
        },
        checkoutHint: 'failed'
      }).currentPlan
    ).toBe('pro')
  })
})

describe('sanitizePricingCycle / buildPricingNextPath', () => {
  it('年付意图路径带 cycle=year', () => {
    expect(buildPricingNextPath('year')).toBe('/pricing?cycle=year')
    expect(sanitizePricingCycle('year')).toBe('year')
  })

  it('非法 cycle 回落 month', () => {
    expect(sanitizePricingCycle('week')).toBe('month')
    expect(sanitizePricingCycle(null)).toBe('month')
    expect(sanitizePricingCycle('')).toBe('month')
    expect(buildPricingNextPath(sanitizePricingCycle('nope'))).toBe('/pricing?cycle=month')
  })
})

describe('isValidPeriodEndIso', () => {
  it('合法 ISO 通过，非法拒绝', () => {
    expect(isValidPeriodEndIso('2026-12-31T00:00:00.000Z')).toBe(true)
    expect(isValidPeriodEndIso(null)).toBe(false)
    expect(isValidPeriodEndIso('tomorrow')).toBe(false)
  })
})
