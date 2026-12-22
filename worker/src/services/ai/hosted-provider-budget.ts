/**
 * hosted/complete 上游超时与自动重试预算（与扩展 client 外层超时对齐）。
 *
 * 不变量 E：单次上游超时 < Worker 总预算（含重试+退避）< 扩展 client 超时。
 * 当前：4.5s + ≤1.5s 退避 + 4.5s ≈ 10.5s < 扩展 14s。
 */

/** 单次上游 fetch Abort 超时（毫秒）。 */
export const HOSTED_UPSTREAM_ATTEMPT_TIMEOUT_MS = 4_500

/** Retry-After / 退避上限（毫秒）。 */
export const HOSTED_RETRY_AFTER_CAP_MS = 1_500

/** 无 Retry-After 时的基础退避（毫秒）。 */
export const HOSTED_RETRY_BACKOFF_BASE_MS = 200

/** 退避抖动上限（毫秒；实际 = base + floor(random * jitter)）。 */
export const HOSTED_RETRY_BACKOFF_JITTER_MS = 200

/** 逻辑请求最多尝试次数（1 次初试 + 至多 1 次重试）。 */
export const HOSTED_PROVIDER_MAX_ATTEMPTS = 2
