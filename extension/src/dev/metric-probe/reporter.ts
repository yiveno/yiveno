/**
 * 批量上报中继：≤20/批；失败暂存补报（replayed=true）；令牌仅内存短用。
 */

import {
  noteProbeFlushFailure,
  noteProbeFlushSuccess,
  scheduleProbeFlushAlarm
} from '@/dev/metric-probe/flush-alarm'
import { readReportQueue, writeReportQueue } from '@/dev/metric-probe/report-queue'
import { runInMetricProbeScope, isMetricProbeInternalScope } from '@/dev/metric-probe/reentrancy'
import { PROBE_RELAY_URL } from '@/dev/metric-probe/storage-keys'
import type { ProbeAggregateEvent } from '@/dev/metric-probe/types'
import { readProbeWriteToken } from '@/dev/metric-probe/write-token'

const MAX_BATCH = 20

function toRelayPayload(event: ProbeAggregateEvent): Record<string, unknown> {
  return {
    eventId: event.eventId,
    probeId: event.probeId,
    category: event.category,
    severity: event.severity,
    aggregateKey: event.aggregateKey,
    page: event.page ?? null,
    synthetic: event.synthetic === true,
    replayed: event.replayed === true,
    kind: event.kind,
    value: event.value,
    maxValue: event.maxValue,
    count: event.count,
    ...(event.maxSessionCumulative != null
      ? { maxSessionCumulative: event.maxSessionCumulative }
      : {}),
    ...(event.lifetimeCount != null ? { lifetimeCount: event.lifetimeCount } : {}),
    buildId: event.buildId,
    ts: event.ts
  }
}

/**
 * flush 上报队列。无令牌则跳过（保留队列）。
 * 成功从队列头移除；失败整批标 replayed 并退避。
 */
export async function flushProbeReportQueue(): Promise<{
  sent: number
  skippedNoToken: boolean
  failed: boolean
}> {
  if (isMetricProbeInternalScope()) {
    // 已在内部 scope 时仍允许 flush（由 runInMetricProbeScope 包裹）
  }
  return runInMetricProbeScope(async () => {
    const token = await readProbeWriteToken()
    if (!token) {
      return { sent: 0, skippedNoToken: true, failed: false }
    }

    const queue = await readReportQueue()
    if (queue.events.length === 0) {
      return { sent: 0, skippedNoToken: false, failed: false }
    }

    const batch = queue.events.slice(0, MAX_BATCH)
    const rest = queue.events.slice(MAX_BATCH)
    const body = batch.map(toRelayPayload)

    try {
      const res = await fetch(PROBE_RELAY_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      })
      if (!res.ok) {
        const marked = batch.map(e => ({ ...e, replayed: true as const }))
        await writeReportQueue({ events: [...marked, ...rest] })
        const delaySec = await noteProbeFlushFailure()
        await scheduleProbeFlushAlarm('backoff')
        void delaySec
        return { sent: 0, skippedNoToken: false, failed: true }
      }
      await writeReportQueue({ events: rest })
      await noteProbeFlushSuccess()
      if (rest.length > 0) {
        await scheduleProbeFlushAlarm('soon')
      }
      return { sent: batch.length, skippedNoToken: false, failed: false }
    } catch {
      const marked = batch.map(e => ({ ...e, replayed: true as const }))
      await writeReportQueue({ events: [...marked, ...rest] })
      await noteProbeFlushFailure()
      await scheduleProbeFlushAlarm('backoff')
      return { sent: 0, skippedNoToken: false, failed: true }
    }
  })
}
