/**
 * 将无原生 AbortSignal 的 IO（KV get / 部分 SDK 查询）钳到超时预算内。
 * AbortSignal.timeout 到期后以 TimeoutError 拒绝；原 promise 仍可能在后台完成（最佳努力取消）。
 */

/** device / trial 鉴权冷路径单次 KV 读超时（毫秒）；超时 → 503 auth_unavailable */
export const AUTH_KV_TIMEOUT_MS = 2_500

/** 是否为 AbortSignal.timeout / Abort 类超时错误。 */
export function isTimeoutAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const name = 'name' in err ? String((err as { name?: unknown }).name) : ''
  if (name === 'TimeoutError' || name === 'AbortError') return true
  if (typeof DOMException !== 'undefined' && err instanceof DOMException) {
    return err.name === 'TimeoutError' || err.name === 'AbortError'
  }
  return false
}

/**
 * 在 timeoutMs 内完成 promise；超时抛 TimeoutError。
 * timeoutMs ≤ 0 时立即拒绝（预算已耗尽）。
 */
export async function raceWithTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  if (!(timeoutMs > 0)) {
    throw new DOMException('The operation was aborted due to timeout', 'TimeoutError')
  }
  const signal = AbortSignal.timeout(Math.floor(timeoutMs))
  return await new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(
        signal.reason ??
          new DOMException('The operation was aborted due to timeout', 'TimeoutError')
      )
    }
    if (signal.aborted) {
      onAbort()
      return
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      value => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      err => {
        signal.removeEventListener('abort', onAbort)
        reject(err)
      }
    )
  })
}
