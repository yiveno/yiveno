import { describe, expect, test } from 'bun:test'

import type { Env } from '../../types/env'
import {
  listPublicPlans,
  parseBillingPlanId,
  resolveBillingPlanIdFromProductId,
  resolveDodoProductId
} from './plans'

function env(overrides: Partial<Env> = {}): Env {
  return {
    BILLING_FOUNDING_ENABLED: 'false',
    DODO_PRODUCT_ID_PRO_MONTHLY: 'pdt_monthly',
    DODO_PRODUCT_ID_PRO_ANNUAL: 'pdt_annual',
    DODO_PRODUCT_ID_FOUNDING_MONTHLY: 'pdt_founding_m',
    DODO_PRODUCT_ID_FOUNDING_ANNUAL: 'pdt_founding_y',
    ...overrides
  } as Env
}

describe('listPublicPlans', () => {
  test('默认只有标准价', () => {
    expect(listPublicPlans(env()).map(plan => plan.id)).toEqual(['pro_monthly', 'pro_annual'])
  })

  test('Founding 打开时追加实验价', () => {
    const ids = listPublicPlans(env({ BILLING_FOUNDING_ENABLED: 'true' })).map(plan => plan.id)
    expect(ids).toContain('founding_monthly')
    expect(ids).toContain('founding_annual')
  })
})

describe('parseBillingPlanId', () => {
  test('未开放 founding → null', () => {
    expect(parseBillingPlanId('founding_monthly', env())).toBeNull()
    expect(parseBillingPlanId('pro_monthly', env())).toBe('pro_monthly')
  })
})

describe('resolveDodoProductId', () => {
  test('空 Product ID → null', () => {
    expect(
      resolveDodoProductId(env({ DODO_PRODUCT_ID_PRO_MONTHLY: '  ' }), 'pro_monthly')
    ).toBeNull()
    expect(resolveDodoProductId(env(), 'pro_monthly')).toBe('pdt_monthly')
  })
})

describe('resolveBillingPlanIdFromProductId', () => {
  test('四套餐命中（founding 不受 BILLING_FOUNDING_ENABLED 影响）', () => {
    const closed = env({ BILLING_FOUNDING_ENABLED: 'false' })
    expect(resolveBillingPlanIdFromProductId(closed, 'pdt_monthly')).toBe('pro_monthly')
    expect(resolveBillingPlanIdFromProductId(closed, 'pdt_annual')).toBe('pro_annual')
    expect(resolveBillingPlanIdFromProductId(closed, 'pdt_founding_m')).toBe('founding_monthly')
    expect(resolveBillingPlanIdFromProductId(closed, 'pdt_founding_y')).toBe('founding_annual')
  })

  test('空 / 未知 productId → null', () => {
    expect(resolveBillingPlanIdFromProductId(env(), '')).toBeNull()
    expect(resolveBillingPlanIdFromProductId(env(), '   ')).toBeNull()
    expect(resolveBillingPlanIdFromProductId(env(), null)).toBeNull()
    expect(resolveBillingPlanIdFromProductId(env(), undefined)).toBeNull()
    expect(resolveBillingPlanIdFromProductId(env(), 'pdt_unknown')).toBeNull()
  })
})
