/**
 * Pricing 周期切换按钮的 aria-pressed 取值（与 cycle 状态一致）。
 */
export type BillingCycle = 'month' | 'year'

/** 当前选中的周期按钮返回 true，另一侧 false。 */
export function billingCycleAriaPressed(cycle: BillingCycle, button: BillingCycle): boolean {
  return cycle === button
}
