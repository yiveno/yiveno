/**
 * 批量上报中继：≤20/批；失败暂存补报（replayed=true）；令牌仅内存短用。
 * 结果写入 flush-status（诚实归因，不打令牌日志）。
 */

import {
  noteProbeFlushFailure,
  noteProbeFlushSuccess,
  scheduleProbeFlushAlarm
} from '@/infrastructure/debug/metric-probe/flush-alarm'
import {
  classifyHttpFailure,
  readFlushStatus,
  writeFlushStatus,
  type ProbeFlushFailureKind,
  type ProbeFlushStatusSnapshot
} from '@/infrastructure/debug/metric-probe/flush-status'
import { readReportQueue, writeReportQueue } from '@/infrastructure/debug/metric-probe/report-queue'
import { runInMetricProbeScope } from '@/infrastructure/debug/metric-probe/reentrancy'
import { PROBE_RELAY_URL } from '@/infrastructure/debug/metric-probe/storage-keys'
import type { ProbeAggregateEvent } from '@/infrastructure/debug/metric-probe/types'
import { readProbeWriteToken } from '@/infrastructure/debug/metric-probe/write-token'

const MAX_BATCH = 20

export type ProbeFlushResult = {
  sent: number
  skippedNoToken: boolean
  failed: boolean
  failureKind: ProbeFlushFailureKind | null
  httpStatus: number | null
  queuePending: number
  status: ProbeFlushStatusSnapshot
}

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
    ts: event.ts,
    // error fingerprint：仅白名单字段，绝不带 message / clue / url / note
    ...(event.level ? { level: event.level } : {}),
    ...(event.scope ? { scope: event.scope } : {}),
    ...(event.templateId ? { templateId: event.templateId } : {}),
    ...(event.errorName ? { errorName: event.errorName } : {}),
    ...(event.stackTopFrame ? { stackTopFrame: event.stackTopFrame } : {}),
    ...(event.httpStatus != null ? { httpStatus: event.httpStatus } : {}),
    ...(event.upstreamStatus != null ? { upstreamStatus: event.upstreamStatus } : {}),
    ...(event.errorCode ? { errorCode: event.errorCode } : {}),
    ...(event.storageOp ? { storageOp: event.storageOp } : {}),
    ...(event.host ? { host: event.host } : {}),
    ...(event.linkName ? { linkName: event.linkName } : {}),
    ...(event.cause ? { cause: event.cause } : {}),
    ...(event.sampleCount != null ? { sampleCount: event.sampleCount } : {}),
    ...(event.failureCount != null ? { failureCount: event.failureCount } : {}),
    ...(event.consecutiveFailures != null
      ? { consecutiveFailures: event.consecutiveFailures }
      : {}),
    // bridge-corroboration：仅聚合计数
    ...(event.bridgeTermCount != null ? { bridgeTermCount: event.bridgeTermCount } : {}),
    ...(event.sameLanguageBridgeCount != null
      ? { sameLanguageBridgeCount: event.sameLanguageBridgeCount }
      : {}),
    ...(event.contentHitZeroCount != null
      ? { contentHitZeroCount: event.contentHitZeroCount }
      : {}),
    ...(event.contentHitPositiveCount != null
      ? { contentHitPositiveCount: event.contentHitPositiveCount }
      : {}),
    ...(event.bridgeHitZeroCount != null ? { bridgeHitZeroCount: event.bridgeHitZeroCount } : {}),
    ...(event.bridgeHitOneCount != null ? { bridgeHitOneCount: event.bridgeHitOneCount } : {}),
    ...(event.bridgeHitTwoPlusCount != null
      ? { bridgeHitTwoPlusCount: event.bridgeHitTwoPlusCount }
      : {}),
    ...(event.corroboratedDeliveryCount != null
      ? { corroboratedDeliveryCount: event.corroboratedDeliveryCount }
      : {}),
    ...(event.pureSemanticDeliveryCount != null
      ? { pureSemanticDeliveryCount: event.pureSemanticDeliveryCount }
      : {}),
    ...(event.strongCount != null ? { strongCount: event.strongCount } : {}),
    ...(event.candidateCount != null ? { candidateCount: event.candidateCount } : {}),
    // selection-gesture：仅闭集枚举，无选区原文
    ...(event.selectionSource ? { selectionSource: event.selectionSource } : {}),
    ...(event.selectionLengthBucket ? { selectionLengthBucket: event.selectionLengthBucket } : {}),
    ...(event.selectionMenuOutcome ? { selectionMenuOutcome: event.selectionMenuOutcome } : {})
  }
}

async function persistFlushOutcome(partial: {
  ok: boolean
  sent: number
  failureKind: ProbeFlushFailureKind | null
  httpStatus: number | null
}): Promise<ProbeFlushStatusSnapshot> {
  const queue = await readReportQueue()
  const prev = await readFlushStatus()
  const now = Date.now()
  const next: ProbeFlushStatusSnapshot = {
    queuePending: queue.events.length,
    lastFlushAt: now,
    lastFlushOk: partial.ok,
    lastSent: partial.sent,
    lastFailureKind: partial.failureKind,
    lastSuccessAt: partial.ok ? now : prev.lastSuccessAt,
    lastHttpStatus: partial.httpStatus
  }
  await writeFlushStatus(next)
  return next
}

/**
 * flush 上报队列。无令牌则跳过（保留队列）并记 no_token。
 * 成功从队列头移除；失败整批标 replayed 并退避。
 */
export async function flushProbeReportQueue(): Promise<ProbeFlushResult> {
  return runInMetricProbeScope(async () => {
    const token = await readProbeWriteToken()
    if (!token) {
      const status = await persistFlushOutcome({
        ok: false,
        sent: 0,
        failureKind: 'no_token',
        httpStatus: null
      })
      return {
        sent: 0,
        skippedNoToken: true,
        failed: true,
        failureKind: 'no_token',
        httpStatus: null,
        queuePending: status.queuePending,
        status
      }
    }

    const queue = await readReportQueue()
    if (queue.events.length === 0) {
      const status = await persistFlushOutcome({
        ok: true,
        sent: 0,
        failureKind: null,
        httpStatus: null
      })
      // 空队列不算失败；lastFlushOk=true / sent=0
      return {
        sent: 0,
        skippedNoToken: false,
        failed: false,
        failureKind: null,
        httpStatus: null,
        queuePending: 0,
        status: { ...status, lastFlushOk: true, lastFailureKind: null }
      }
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
        const kind = classifyHttpFailure(res.status)
        const marked = batch.map(e => ({ ...e, replayed: true as const }))
        await writeReportQueue({ events: [...marked, ...rest] })
        await noteProbeFlushFailure()
        await scheduleProbeFlushAlarm('backoff')
        const status = await persistFlushOutcome({
          ok: false,
          sent: 0,
          failureKind: kind,
          httpStatus: res.status
        })
        return {
          sent: 0,
          skippedNoToken: false,
          failed: true,
          failureKind: kind,
          httpStatus: res.status,
          queuePending: status.queuePending,
          status
        }
      }
      await writeReportQueue({ events: rest })
      await noteProbeFlushSuccess()
      if (rest.length > 0) {
        await scheduleProbeFlushAlarm('soon')
      }
      const status = await persistFlushOutcome({
        ok: true,
        sent: batch.length,
        failureKind: null,
        httpStatus: res.status
      })
      return {
        sent: batch.length,
        skippedNoToken: false,
        failed: false,
        failureKind: null,
        httpStatus: res.status,
        queuePending: status.queuePending,
        status
      }
    } catch {
      const marked = batch.map(e => ({ ...e, replayed: true as const }))
      await writeReportQueue({ events: [...marked, ...rest] })
      await noteProbeFlushFailure()
      await scheduleProbeFlushAlarm('backoff')
      const status = await persistFlushOutcome({
        ok: false,
        sent: 0,
        failureKind: 'network',
        httpStatus: null
      })
      return {
        sent: 0,
        skippedNoToken: false,
        failed: true,
        failureKind: 'network',
        httpStatus: null,
        queuePending: status.queuePending,
        status
      }
    }
  })
}
