/**
 * 探针 / 上报器内部防自激：scope 内免采集 + 防重入。
 */

let depth = 0

/** 是否处于探针通信内部调用栈 */
export function isMetricProbeInternalScope(): boolean {
  return depth > 0
}

/** 在内部 scope 执行（吞采集、防递归） */
export async function runInMetricProbeScope<T>(fn: () => Promise<T>): Promise<T> {
  depth += 1
  try {
    return await fn()
  } finally {
    depth -= 1
  }
}

export function runInMetricProbeScopeSync<T>(fn: () => T): T {
  depth += 1
  try {
    return fn()
  } finally {
    depth -= 1
  }
}
