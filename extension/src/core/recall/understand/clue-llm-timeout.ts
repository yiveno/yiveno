/**
 * 线索理解 LLM completer 硬超时（§7.0 在线弱网）。
 * 超时 → Abort → understand 层 rules_fallback；禁止无限挂起。
 *
 * 须大于 Worker hosted 总预算（单次上游 4.5s × 至多 2 次 + ≤1.5s 退避 ≈ 10.5s）。
 * 14s：给 Worker 重试留余量；多数成功路径仍远低于此，仅拖尾变慢。
 */

/** Side Panel 线索理解 fetch 预算（毫秒）。 */
export const CLUE_LLM_COMPLETE_TIMEOUT_MS = 14_000
