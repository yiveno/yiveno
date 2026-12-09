/**
 * 可结账套餐 id（扩展 / Worker / 官网共用；结账权威在 Dodo Product）。
 * - pro_monthly：标准月付
 * - pro_annual：标准年付
 * - founding_monthly：Founding 月付（实验）
 * - founding_annual：Founding 年付（实验）
 */
export type BillingPlanId =
  | 'pro_monthly' // 标准月付
  | 'pro_annual' // 标准年付
  | 'founding_monthly' // Founding 月付
  | 'founding_annual' // Founding 年付
