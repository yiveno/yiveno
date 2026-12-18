/**
 * SANE 先选失败熔断：连续失败后冷却一段时间不再触发；成功清零。
 * 进程内态（Service Worker 生命周期）；与 embed 配额熔断分计。
 */

/** 连续失败阈值（达到后开熔断）。 */
export const SANE_CIRCUIT_FAILURE_THRESHOLD = 3

/** 熔断冷却时长（毫秒）。 */
export const SANE_CIRCUIT_COOLDOWN_MS = 60_000

type SaneCircuitState = {
  consecutiveFailures: number
  cooldownUntilMs: number
}

let state: SaneCircuitState = {
  consecutiveFailures: 0,
  cooldownUntilMs: 0
}

/** 当前是否处于熔断冷却（不再触发先选）。 */
export function isSaneFusionCircuitOpen(nowMs: number = Date.now()): boolean {
  return state.cooldownUntilMs > nowMs
}

/** 读当前态（测试 / 观测）。 */
export function getSaneFusionCircuitState(): Readonly<SaneCircuitState> {
  return { ...state }
}

/** 先选成功：清零失败计数与冷却。 */
export function recordSaneFusionCircuitSuccess(): void {
  state = { consecutiveFailures: 0, cooldownUntilMs: 0 }
}

/**
 * 先选失败/超时：累加；达阈值则开冷却。
 * @returns 本记后是否已开熔断
 */
export function recordSaneFusionCircuitFailure(nowMs: number = Date.now()): boolean {
  const next = state.consecutiveFailures + 1
  if (next >= SANE_CIRCUIT_FAILURE_THRESHOLD) {
    state = {
      consecutiveFailures: next,
      cooldownUntilMs: nowMs + SANE_CIRCUIT_COOLDOWN_MS
    }
    return true
  }
  state = {
    consecutiveFailures: next,
    cooldownUntilMs: state.cooldownUntilMs
  }
  return false
}

/** 测试用：重置熔断态。 */
export function resetSaneFusionCircuitForTests(): void {
  state = { consecutiveFailures: 0, cooldownUntilMs: 0 }
}
