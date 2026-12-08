import type { BillingPlanId } from '@/core/identity/subscription-snapshot'

export type { BillingPlanId }

/**
 * 套餐展示价（美元数字字面，不含 $）。
 * 须与 worker/src/services/billing/plans.ts STANDARD_PLANS / FOUNDING_PLANS 同步。
 */
export const BILLING_PLAN_DISPLAY: Record<
  BillingPlanId,
  { displayUsd: string; interval: 'month' | 'year' }
> = {
  pro_monthly: { displayUsd: '7.99', interval: 'month' },
  pro_annual: { displayUsd: '59.99', interval: 'year' },
  founding_monthly: { displayUsd: '5.99', interval: 'month' },
  founding_annual: { displayUsd: '49.99', interval: 'year' }
}
