/**
 * 双 sink：同一聚合事件 → console.warn + 上报队列。
 * 禁止探针自做第二层聚合。
 */

import { emitProbeAggregateToConsole } from '@/infrastructure/debug/metric-probe/console-sink'
import { enqueueReportEvents } from '@/infrastructure/debug/metric-probe/report-queue'
import { scheduleProbeFlushAlarm } from '@/infrastructure/debug/metric-probe/flush-alarm'
import type { ProbeAggregateEvent } from '@/infrastructure/debug/metric-probe/types'
import {
  isMetricProbeInternalScope,
  runInMetricProbeScope
} from '@/infrastructure/debug/metric-probe/reentrancy'

/** 将事件同时送入 console 与上报队列 */
export async function dualSinkProbeEvents(events: ProbeAggregateEvent[]): Promise<void> {
  if (events.length === 0) {
    return
  }
  const run = async (): Promise<void> => {
    for (const event of events) {
      emitProbeAggregateToConsole(event)
    }
    await enqueueReportEvents(events)
    await scheduleProbeFlushAlarm('soon')
  }
  if (isMetricProbeInternalScope()) {
    await run()
    return
  }
  await runInMetricProbeScope(run)
}
