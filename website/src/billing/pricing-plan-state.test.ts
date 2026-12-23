import { describe, expect, it } from 'vitest'

import {
  buildPricingNextPath,
  resolvePricingPlanState,
  sanitizePricingCycle,
  type ResolvePricingPlanStateInput
} from './pricing-plan-state'

function state(partial: ResolvePricingPlanStateInput) {
  return resolvePricingPlanState(partial)
}

describe('resolvePricingPlanState', () => {
  it('unknown：Free 安装；Pro skeleton', () => {
    expect(state({ authPhase: 'unknown', checkoutHint: null })).toEqual({
      freeCta: { kind: 'install' },
      proCta: { kind: 'skeleton' }
    })
  })

  it('signed_out：Free 安装；Pro 登录后升级', () => {
    expect(state({ authPhase: 'signed_out', checkoutHint: null })).toEqual({
      freeCta: { kind: 'install' },
      proCta: { kind: 'sign_in_subscribe' }
    })
  })

  it('signed_in：Free 安装；Pro 可升级', () => {
    expect(state({ authPhase: 'signed_in', checkoutHint: null })).toEqual({
      freeCta: { kind: 'install' },
      proCta: { kind: 'subscribe' }
    })
  })

  it('error：Free 安装；Pro 重试', () => {
    expect(state({ authPhase: 'error', checkoutHint: null })).toEqual({
      freeCta: { kind: 'install' },
      proCta: { kind: 'retry' }
    })
  })

  it('checkout pending：Pro confirming（优先于 signed_in CTA）', () => {
    expect(state({ authPhase: 'signed_in', checkoutHint: 'pending' })).toEqual({
      freeCta: { kind: 'install' },
      proCta: { kind: 'confirming' }
    })
  })

  it('checkout failed：按鉴权恢复 subscribe', () => {
    expect(state({ authPhase: 'signed_in', checkoutHint: 'failed' })).toEqual({
      freeCta: { kind: 'install' },
      proCta: { kind: 'subscribe' }
    })
  })

  it('need_session 横幅不影响 CTA（signed_out → sign_in_subscribe）', () => {
    expect(state({ authPhase: 'signed_out', checkoutHint: 'need_session' })).toEqual({
      freeCta: { kind: 'install' },
      proCta: { kind: 'sign_in_subscribe' }
    })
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
