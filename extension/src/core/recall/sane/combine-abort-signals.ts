/**
 * 合并多个 AbortSignal（Chrome 116+ / Node 20+ 原生 AbortSignal.any）。
 */

/** 任一信号 abort 则返回的合成 signal abort。 */
export function combineAbortSignals(
  signals: readonly (AbortSignal | undefined | null)[]
): AbortSignal | undefined {
  const active = signals.filter((s): s is AbortSignal => Boolean(s))
  if (active.length === 0) return undefined
  if (active.length === 1) return active[0]
  return AbortSignal.any(active)
}
