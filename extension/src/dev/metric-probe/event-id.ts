/**
 * 客户端 eventId（中继幂等键）。
 */

export function createProbeEventId(probeId: string, nowMs: number = Date.now()): string {
  return `${probeId}:${nowMs}:${crypto.randomUUID().slice(0, 8)}`
}
