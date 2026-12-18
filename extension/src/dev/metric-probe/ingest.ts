/**
 * SW 摄入入口：白名单 → 聚合 → 双 sink；cls 顺带更新 session 历史供 Console。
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
import { isMetricProbeInternalScope, runInMetricProbeScope } from '@/dev/metric-probe/reentrancy'
import { whitelistProbeSample } from '@/dev/metric-probe/whitelist'
import type { ProbeRawSample } from '@/dev/metric-probe/types'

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
  // 仅维护 Console 列表形状；warn 由双 sink 负责（禁止第二层告警）
  const { state } = appendClsProbeEntry(prev, entry)
  await writeClsProbeState(state)
}

/**
 * 处理一条原始样本（页侧 sendMessage 或 synthetic）。
 * 内部 scope / 重入 → 丢弃，防自激。
 */
export async function handleProbeSampleIngest(raw: unknown): Promise<
  | {
      ok: true
      eventCount: number
      droppedUnknownFields: number
    }
  | { ok: false; errorCode: string }
> {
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

    return {
      ok: true,
      eventCount: result.events.length,
      droppedUnknownFields: wl.droppedFieldCount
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

/** synthetic 测试探针（独立键前缀） */
export async function handleProbeSyntheticTrigger(): Promise<
  | {
      ok: true
      eventCount: number
    }
  | { ok: false; errorCode: string }
> {
  const sample: ProbeRawSample = {
    probeId: 'cls-probe',
    value: 0.02,
    page: 'probe-console.html',
    documentId: `synthetic:${Date.now()}`,
    sources: ['synthetic-test'],
    hadRecentInput: false,
    startTime: 0,
    recordedAt: Date.now(),
    synthetic: true
  }
  const result = await handleProbeSampleIngest(sample)
  if (!result.ok) {
    return result
  }
  return { ok: true, eventCount: result.eventCount }
}
