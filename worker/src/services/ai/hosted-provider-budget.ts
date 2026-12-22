/**
 * hosted/complete 上游超时与自动重试预算（deadline 制）。
 *
 * 推导（相对扩展 client `CLUE_LLM_COMPLETE_TIMEOUT_MS=14s`）：
 * - Worker 总 deadline ≈ 11s：留 ≥3s 给 TLS/JSON/配额 KV，避免 client 先 Abort。
 * - 单次 attempt 超时 = deadline 剩余时间（非固定 4.5s）。首次几乎用满 ~11s，
 *   避免历史 ~5–11s 慢成功被误斩。
 * - 失败后仅当剩余 > 3s 才重试；timeout 类通常已耗尽预算 → 自然不重试。
 * - 退避 / Retry-After 封顶 1.5s，且 clamp 到剩余，不睡穿 deadline。
 * - 全 hosted taskKind 同一 deadline：无按输出长度/交互性分档的延迟证据，不分档。
 *
 * 不变量 E：单次 attempt ≤ 剩余预算 < Worker deadline < 扩展 client 超时。
 */

/** Worker 逻辑请求总 deadline（毫秒）。 */
export const HOSTED_WORKER_DEADLINE_MS = 11_000

/**
 * 重试时间门（毫秒）：失败当下剩余预算须严格大于此值才进入重试。
 * timeout 挂满 deadline 后剩余≈0 → 自然不重试。
 */
export const HOSTED_RETRY_MIN_REMAINING_MS = 3_000

/** Retry-After / 退避上限（毫秒）。 */
export const HOSTED_RETRY_AFTER_CAP_MS = 1_500

/** 无 Retry-After 时的基础退避（毫秒）。 */
export const HOSTED_RETRY_BACKOFF_BASE_MS = 200

/** 退避抖动上限（毫秒；实际 = base + floor(random * jitter)）。 */
export const HOSTED_RETRY_BACKOFF_JITTER_MS = 200

/** 逻辑请求最多尝试次数（1 次初试 + 至多 1 次重试）。 */
export const HOSTED_PROVIDER_MAX_ATTEMPTS = 2

/** 当前剩余预算（毫秒）；已过期为 0。 */
export function resolveHostedRemainingMs(deadlineAt: number, nowMs: number): number {
  return Math.max(0, deadlineAt - nowMs)
}

/**
 * 将退避钳到剩余预算内，避免睡穿 deadline。
 * 若退避会吃光剩余（无可做第二次 attempt 的时间）→ 返回 null（调用方应放弃重试）。
 */
export function clampHostedRetryDelayMs(rawDelayMs: number, remainingMs: number): number | null {
  if (remainingMs <= 0) return null
  const delay = Math.min(Math.max(0, Math.floor(rawDelayMs)), remainingMs)
  // 睡完后须仍有正剩余，否则第二次 attempt 超时为 0
  if (delay >= remainingMs) return null
  return delay
}
