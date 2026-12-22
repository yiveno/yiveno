/**
 * 组合上游 fetch Abort：attempt 超时 + 可选外层 signal（如 IncomingRequest）。
 */

/**
 * 解析上游 fetch 用的 AbortSignal。
 * - 仅超时 / 仅外层 / 两者 any 组合；皆无则 undefined。
 */
export function resolveUpstreamFetchSignal(
  timeoutMs: number | undefined,
  outer: AbortSignal | undefined
): AbortSignal | undefined {
  const parts: AbortSignal[] = []
  if (timeoutMs !== undefined && Number.isFinite(timeoutMs) && timeoutMs > 0) {
    parts.push(AbortSignal.timeout(Math.floor(timeoutMs)))
  }
  if (outer) {
    parts.push(outer)
  }
  if (parts.length === 0) return undefined
  if (parts.length === 1) return parts[0]
  return AbortSignal.any(parts)
}
