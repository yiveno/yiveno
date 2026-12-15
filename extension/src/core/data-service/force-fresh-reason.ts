/**
 * force-fresh 原因闭集。调用方强制刷新必须传其一；契约测试拦截闭集外字面量。
 */

/** force-fresh 合法原因。 */
export const FORCE_FRESH_REASONS = [
  'user_explicit_retry', // 用户显式重试
  'post_checkout_return', // 结账返回
  'billing_portal_return', // 账单门户返回
  'sensitive_gate_check', // 敏感门禁（不认长 stale）
  'auth_401_recovery', // 401 后恢复
  'mutation_reconcile' // 写后对账
] as const

export type ForceFreshReason = (typeof FORCE_FRESH_REASONS)[number]

const FORCE_FRESH_REASON_SET = new Set<string>(FORCE_FRESH_REASONS)

/** 是否为闭集内 force reason。 */
export function isForceFreshReason(value: unknown): value is ForceFreshReason {
  return typeof value === 'string' && FORCE_FRESH_REASON_SET.has(value)
}

/** 解析 force reason；非法 → null。 */
export function parseForceFreshReason(value: unknown): ForceFreshReason | null {
  return isForceFreshReason(value) ? value : null
}
