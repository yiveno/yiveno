/**
 * 客户端 eventId（中继幂等键）。
 */

export function createProbeEventId(probeId: string, nowMs: number = Date.now()): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10)
  return `${probeId}:${nowMs}:${rand}`
}
