/**
 * 合并多个 AbortSignal（优先 AbortSignal.any；无则手动桥接）。
 */

/** 任一信号 abort 则返回的合成 signal abort。 */
export function combineAbortSignals(
  signals: readonly (AbortSignal | undefined | null)[]
): AbortSignal | undefined {
  const active = signals.filter((s): s is AbortSignal => Boolean(s))
  if (active.length === 0) return undefined
  if (active.length === 1) return active[0]
  const anyFn = (AbortSignal as unknown as { any?: (sigs: AbortSignal[]) => AbortSignal }).any
  if (typeof anyFn === 'function') {
    return anyFn.call(AbortSignal, active)
  }
  const controller = new AbortController()
  const onAbort = (): void => {
    controller.abort()
  }
  for (const signal of active) {
    if (signal.aborted) {
      controller.abort()
      return controller.signal
    }
    signal.addEventListener('abort', onAbort, { once: true })
  }
  return controller.signal
}
