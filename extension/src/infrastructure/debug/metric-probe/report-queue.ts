/**
 * 上报暂存队列（chrome.storage.local，防 SW 回收丢失）。
 */

import type { ProbeAggregateEvent } from '@/infrastructure/debug/metric-probe/types'
import { PROBE_REPORT_QUEUE_STORAGE_KEY } from '@/infrastructure/debug/metric-probe/storage-keys'

export type ProbeReportQueueState = {
  events: ProbeAggregateEvent[]
}

function parseQueue(raw: unknown): ProbeReportQueueState {
  if (!raw || typeof raw !== 'object') {
    return { events: [] }
  }
  const bag = raw as Record<string, unknown>
  if (!Array.isArray(bag.events)) {
    return { events: [] }
  }
  const events: ProbeAggregateEvent[] = []
  for (const item of bag.events) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const e = item as ProbeAggregateEvent
    if (
      typeof e.eventId === 'string' &&
      typeof e.probeId === 'string' &&
      typeof e.aggregateKey === 'string' &&
      typeof e.kind === 'string'
    ) {
      events.push(e)
    }
  }
  return { events }
}

export async function readReportQueue(): Promise<ProbeReportQueueState> {
  const bag = await chrome.storage.local.get(PROBE_REPORT_QUEUE_STORAGE_KEY)
  return parseQueue(bag[PROBE_REPORT_QUEUE_STORAGE_KEY])
}

export async function writeReportQueue(state: ProbeReportQueueState): Promise<void> {
  await chrome.storage.local.set({ [PROBE_REPORT_QUEUE_STORAGE_KEY]: state })
}

/** 入队；不读令牌、不打日志 */
export async function enqueueReportEvents(events: ProbeAggregateEvent[]): Promise<void> {
  if (events.length === 0) {
    return
  }
  const prev = await readReportQueue()
  await writeReportQueue({ events: [...prev.events, ...events] })
}
