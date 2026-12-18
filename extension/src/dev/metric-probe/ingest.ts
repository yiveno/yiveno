/**
 * SW 摄入入口：白名单 → 聚合 → 双 sink；首报/synthetic 立即 flush。
 */

import { appendClsProbeEntry, type ClsProbeEntryInput } from '@/dev/cls-probe/cls-probe-aggregate'
import { readClsProbeState, writeClsProbeState } from '@/dev/cls-probe/cls-probe-store'
import {
  flushExpiredWindows,
  ingestProbeSample,
  resetAggregatorBaseline
} from '@/dev/metric-probe/aggregator'
import { readAggregatorState, writeAggregatorState } from '@/dev/metric-probe/aggregator-storage'
import { getProbeBuildId } from '@/dev/metric-probe/build-id'
import { dualSinkProbeEvents } from '@/dev/metric-probe/dual-sink'
import {
  formatFlushStatusLine,
  readFlushStatus,
  shouldImmediateFlush,
  type ProbeFlushStatusSnapshot
} from '@/dev/metric-probe/flush-status'
import { isMetricProbeInternalScope, runInMetricProbeScope } from '@/dev/metric-probe/reentrancy'
import type { ProbeFlushResult } from '@/dev/metric-probe/reporter'
import { whitelistProbeSample } from '@/dev/metric-probe/whitelist'
import type { ProbeRawSample } from '@/dev/metric-probe/types'
import { hasProbeWriteToken } from '@/dev/metric-probe/write-token'

async function mirrorClsSessionHistory(sample: ProbeRawSample): Promise<void> {
  if (sample.probeId !== 'cls-probe') {
    return
  }
  const entry: ClsProbeEntryInput = {
    value: sample.value,
    startTime: sample.startTime ?? 0,
    recordedAt: sample.recordedAt ?? Date.now(),
    hadRecentInput: sample.hadRecentInput ?? false,
    sources: sample.sources ?? [],
    page: sample.page ?? 'unknown',
    ...(sample.documentId != null ? { documentId: sample.documentId } : {})
  }
  const prev = await readClsProbeState()
  const { state } = appendClsProbeEntry(prev, entry)
  await writeClsProbeState(state)
}

async function maybeImmediateFlush(
  events: ReadonlyArray<{ kind: string; synthetic?: boolean }>,
  force: boolean
): Promise<ProbeFlushResult | null> {
  if (!force && !shouldImmediateFlush(events)) {
    return null
  }
  const { flushProbeReportQueue } = await import('@/dev/metric-probe/reporter')
  return flushProbeReportQueue()
}

export type ProbeIngestOk = {
  ok: true
  eventCount: number
  droppedUnknownFields: number
  flushedImmediately: boolean
  flush: ProbeFlushResult | null
}

/**
 * 处理一条原始样本（页侧 sendMessage 或 synthetic）。
 * 内部 scope / 重入 → 丢弃，防自激。
 */
export async function handleProbeSampleIngest(
  raw: unknown,
  options?: { forceImmediateFlush?: boolean }
): Promise<ProbeIngestOk | { ok: false; errorCode: string }> {
  if (isMetricProbeInternalScope()) {
    return { ok: false, errorCode: 'PROBE_INTERNAL_SUPPRESSED' }
  }

  return runInMetricProbeScope(async () => {
    const wl = whitelistProbeSample(raw)
    if (!wl.ok) {
      return {
        ok: false,
        errorCode: wl.reason === 'unknown_probe' ? 'UNKNOWN_PROBE' : 'INVALID_SAMPLE'
      }
    }

    const prev = await readAggregatorState()
    let state = prev
    if (wl.droppedFieldCount > 0) {
      state = {
        ...state,
        droppedUnknownFields: state.droppedUnknownFields + wl.droppedFieldCount
      }
    }

    const result = ingestProbeSample(state, wl.sample, Date.now(), getProbeBuildId())
    await writeAggregatorState(result.state)
    await mirrorClsSessionHistory(wl.sample)
    await dualSinkProbeEvents(result.events)

    const force = options?.forceImmediateFlush === true || wl.sample.synthetic === true
    const flush = await maybeImmediateFlush(result.events, force)

    return {
      ok: true,
      eventCount: result.events.length,
      droppedUnknownFields: wl.droppedFieldCount,
      flushedImmediately: flush != null,
      flush
    }
  })
}

/** 定时：关窗汇总 + flush 上报 */
export async function handleProbeFlushTick(): Promise<void> {
  if (isMetricProbeInternalScope()) {
    return
  }
  await runInMetricProbeScope(async () => {
    const prev = await readAggregatorState()
    const flushed = flushExpiredWindows(prev, Date.now(), getProbeBuildId())
    await writeAggregatorState(flushed.state)
    await dualSinkProbeEvents(flushed.events)
  })
  const { flushProbeReportQueue } = await import('@/dev/metric-probe/reporter')
  await flushProbeReportQueue()
}

/** 重置验收基线 */
export async function handleProbeResetBaseline(): Promise<{ ok: true; buildId: string }> {
  return runInMetricProbeScope(async () => {
    const buildId = getProbeBuildId()
    await writeAggregatorState(resetAggregatorBaseline(buildId))
    const { writeReportQueue } = await import('@/dev/metric-probe/report-queue')
    await writeReportQueue({ events: [] })
    return { ok: true as const, buildId }
  })
}

export type ProbeSyntheticOk = {
  ok: true
  eventCount: number
  triggeredAt: number
  triggerId: string
  flushedImmediately: boolean
  flush: ProbeFlushResult | null
  status: ProbeFlushStatusSnapshot
  statusLine: string
}

/** synthetic 测试探针：无令牌拒发；触发后立即 flush；每次唯一 triggerId */
export async function handleProbeSyntheticTrigger(): Promise<
  ProbeSyntheticOk | { ok: false; errorCode: string; statusLine?: string }
> {
  const configured = await hasProbeWriteToken()
  if (!configured) {
    const status = await readFlushStatus()
    return {
      ok: false,
      errorCode: 'NO_WRITE_TOKEN',
      statusLine: `请先录入写令牌 · ${formatFlushStatusLine(status)}`
    }
  }

  const triggeredAt = Date.now()
  const triggerId = `syn-${triggeredAt}-${Math.random().toString(36).slice(2, 8)}`
  const sample: ProbeRawSample = {
    probeId: 'cls-probe',
    value: 0.02,
    page: 'probe-console.html',
    documentId: `synthetic:${triggerId}`,
    sources: ['synthetic-test', triggerId],
    hadRecentInput: false,
    startTime: 0,
    recordedAt: triggeredAt,
    synthetic: true
  }
  const result = await handleProbeSampleIngest(sample, { forceImmediateFlush: true })
  if (!result.ok) {
    return result
  }
  const status = result.flush?.status ?? (await readFlushStatus())
  return {
    ok: true,
    eventCount: result.eventCount,
    triggeredAt,
    triggerId,
    flushedImmediately: result.flushedImmediately,
    flush: result.flush,
    status,
    statusLine: formatFlushStatusLine(status)
  }
}

/** 读 flush 状态快照 */
export async function handleProbeGetFlushStatus(): Promise<{
  ok: true
  status: ProbeFlushStatusSnapshot
  statusLine: string
  tokenConfigured: boolean
}> {
  const [status, tokenConfigured] = await Promise.all([readFlushStatus(), hasProbeWriteToken()])
  return {
    ok: true,
    status,
    statusLine: formatFlushStatusLine(status),
    tokenConfigured
  }
}
