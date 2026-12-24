/**
 * SW 单写者聚合器（纯函数核心）：首报 / 60s 窗汇总 / 超阶梯 / burst / overflow / cumulative。
 */

import { getProbeBuildId } from '@/infrastructure/debug/metric-probe/build-id'
import { createProbeEventId } from '@/infrastructure/debug/metric-probe/event-id'
import {
  getProbeRegistryEntry,
  type ProbeRegistryEntry
} from '@/infrastructure/debug/metric-probe/registry'
import type {
  ProbeAggregateEvent,
  ProbeAggregatorPersistedState,
  ProbeRawSample,
  ProbeWindowState
} from '@/infrastructure/debug/metric-probe/types'
import { createEmptyAggregatorState } from '@/infrastructure/debug/metric-probe/types'

export type IngestProbeSampleResult = {
  state: ProbeAggregatorPersistedState
  events: ProbeAggregateEvent[]
}

function ladderIndexForValue(ladder: readonly number[], value: number): number {
  let idx = -1
  for (let i = 0; i < ladder.length; i++) {
    const thr = ladder[i]
    if (thr != null && value > thr) {
      idx = i
    }
  }
  return idx
}

function pruneTimestamps(timestamps: number[], nowMs: number): number[] {
  const floor = nowMs - 60_000
  return timestamps.filter(t => t >= floor)
}

function baseEventFields(
  entry: ProbeRegistryEntry,
  sample: ProbeRawSample,
  aggregateKey: string,
  buildId: string,
  nowMs: number
): Pick<
  ProbeAggregateEvent,
  | 'eventId'
  | 'probeId'
  | 'category'
  | 'severity'
  | 'aggregateKey'
  | 'page'
  | 'synthetic'
  | 'buildId'
  | 'ts'
  | 'sources'
  | 'hadRecentInput'
  | 'startTime'
  | 'linkName'
  | 'cause'
  | 'sampleCount'
  | 'failureCount'
  | 'consecutiveFailures'
  | 'backlogAgeMinutes'
  | 'backlogCount'
  | 'bridgeTermCount'
  | 'sameLanguageBridgeCount'
  | 'contentHitZeroCount'
  | 'contentHitPositiveCount'
  | 'bridgeHitZeroCount'
  | 'bridgeHitOneCount'
  | 'bridgeHitTwoPlusCount'
  | 'corroboratedDeliveryCount'
  | 'pureSemanticDeliveryCount'
  | 'strongCount'
  | 'candidateCount'
  | 'selectionSource'
  | 'selectionLengthBucket'
  | 'selectionMenuOutcome'
> {
  return {
    eventId: createProbeEventId(entry.id, nowMs),
    probeId: entry.id,
    category: entry.category,
    severity: sample.severity ?? entry.severity,
    aggregateKey,
    page: sample.page ?? null,
    ...(sample.synthetic ? { synthetic: true } : {}),
    buildId,
    ts: nowMs,
    ...(sample.sources ? { sources: sample.sources } : {}),
    ...(sample.hadRecentInput != null ? { hadRecentInput: sample.hadRecentInput } : {}),
    ...(sample.startTime != null ? { startTime: sample.startTime } : {}),
    ...(sample.level ? { level: sample.level } : {}),
    ...(sample.scope ? { scope: sample.scope } : {}),
    ...(sample.templateId ? { templateId: sample.templateId } : {}),
    ...(sample.errorName ? { errorName: sample.errorName } : {}),
    ...(sample.stackTopFrame ? { stackTopFrame: sample.stackTopFrame } : {}),
    ...(sample.httpStatus != null ? { httpStatus: sample.httpStatus } : {}),
    ...(sample.upstreamStatus != null ? { upstreamStatus: sample.upstreamStatus } : {}),
    ...(sample.errorCode ? { errorCode: sample.errorCode } : {}),
    ...(sample.storageOp ? { storageOp: sample.storageOp } : {}),
    ...(sample.host ? { host: sample.host } : {}),
    ...(sample.reasonKind ? { reasonKind: sample.reasonKind } : {}),
    ...(sample.linkName ? { linkName: sample.linkName } : {}),
    ...(sample.cause ? { cause: sample.cause } : {}),
    ...(sample.sampleCount != null ? { sampleCount: sample.sampleCount } : {}),
    ...(sample.failureCount != null ? { failureCount: sample.failureCount } : {}),
    ...(sample.consecutiveFailures != null
      ? { consecutiveFailures: sample.consecutiveFailures }
      : {}),
    ...(sample.backlogAgeMinutes != null ? { backlogAgeMinutes: sample.backlogAgeMinutes } : {}),
    ...(sample.backlogCount != null ? { backlogCount: sample.backlogCount } : {}),
    ...(sample.bridgeTermCount != null ? { bridgeTermCount: sample.bridgeTermCount } : {}),
    ...(sample.sameLanguageBridgeCount != null
      ? { sameLanguageBridgeCount: sample.sameLanguageBridgeCount }
      : {}),
    ...(sample.contentHitZeroCount != null
      ? { contentHitZeroCount: sample.contentHitZeroCount }
      : {}),
    ...(sample.contentHitPositiveCount != null
      ? { contentHitPositiveCount: sample.contentHitPositiveCount }
      : {}),
    ...(sample.bridgeHitZeroCount != null ? { bridgeHitZeroCount: sample.bridgeHitZeroCount } : {}),
    ...(sample.bridgeHitOneCount != null ? { bridgeHitOneCount: sample.bridgeHitOneCount } : {}),
    ...(sample.bridgeHitTwoPlusCount != null
      ? { bridgeHitTwoPlusCount: sample.bridgeHitTwoPlusCount }
      : {}),
    ...(sample.corroboratedDeliveryCount != null
      ? { corroboratedDeliveryCount: sample.corroboratedDeliveryCount }
      : {}),
    ...(sample.pureSemanticDeliveryCount != null
      ? { pureSemanticDeliveryCount: sample.pureSemanticDeliveryCount }
      : {}),
    ...(sample.strongCount != null ? { strongCount: sample.strongCount } : {}),
    ...(sample.candidateCount != null ? { candidateCount: sample.candidateCount } : {}),
    ...(sample.selectionSource ? { selectionSource: sample.selectionSource } : {}),
    ...(sample.selectionLengthBucket
      ? { selectionLengthBucket: sample.selectionLengthBucket }
      : {}),
    ...(sample.selectionMenuOutcome ? { selectionMenuOutcome: sample.selectionMenuOutcome } : {})
  }
}

function bumpLifetime(state: ProbeAggregatorPersistedState, key: string, delta: number): number {
  const next = (state.lifetimeCountByKey[key] ?? 0) + delta
  state.lifetimeCountByKey[key] = next
  return next
}

function updateSessionCumulative(
  state: ProbeAggregatorPersistedState,
  entry: ProbeRegistryEntry,
  sample: ProbeRawSample
): { cumulative: number; maxSessionCumulative: number; crossed: boolean } {
  const docId = sample.documentId
  if (!docId || entry.cumulativeThreshold == null) {
    return { cumulative: 0, maxSessionCumulative: 0, crossed: false }
  }
  const scoreable = entry.isScoreable ? entry.isScoreable(sample) : true
  const prev = state.sessionCumulativeByDoc[docId] ?? 0
  const cumulative = scoreable ? prev + sample.value : prev
  if (scoreable) {
    state.sessionCumulativeByDoc[docId] = cumulative
  }
  const prevMax = state.maxSessionCumulativeByDoc[docId] ?? 0
  const maxSessionCumulative = Math.max(prevMax, cumulative)
  state.maxSessionCumulativeByDoc[docId] = maxSessionCumulative

  const thr = entry.cumulativeThreshold
  const already = state.cumulativeWarnedDocs[docId] === true
  const crossed = scoreable && !already && prev <= thr && cumulative > thr
  if (crossed) {
    state.cumulativeWarnedDocs[docId] = true
  }
  return { cumulative, maxSessionCumulative, crossed }
}

/**
 * 关闭到期窗：count>1 或已有 first 且窗内有后续 → window_summary；否则仅删窗。
 */
export function flushExpiredWindows(
  prev: ProbeAggregatorPersistedState,
  nowMs: number,
  buildId: string = getProbeBuildId()
): IngestProbeSampleResult {
  const state: ProbeAggregatorPersistedState = {
    ...prev,
    windows: { ...prev.windows },
    newKeyFirstTimestamps: { ...prev.newKeyFirstTimestamps },
    overflowPending: { ...prev.overflowPending },
    sessionCumulativeByDoc: { ...prev.sessionCumulativeByDoc },
    maxSessionCumulativeByDoc: { ...prev.maxSessionCumulativeByDoc },
    cumulativeWarnedDocs: { ...prev.cumulativeWarnedDocs },
    lifetimeCountByKey: { ...prev.lifetimeCountByKey }
  }
  const events: ProbeAggregateEvent[] = []

  for (const [key, win] of Object.entries(state.windows)) {
    const entry = getProbeRegistryEntry(win.probeId)
    if (!entry) {
      delete state.windows[key]
      continue
    }
    if (nowMs - win.windowStartedAt < entry.windowMs) {
      continue
    }
    // 窗末：有后续样本才发汇总（首条已单独发出）
    if (win.count > 1) {
      const lifetimeCount = bumpLifetime(state, key, 0)
      const docId = win.documentId
      events.push({
        eventId: createProbeEventId(entry.id, nowMs),
        probeId: entry.id,
        category: entry.category,
        severity: entry.severity,
        aggregateKey: key,
        page: win.page ?? null,
        ...(win.synthetic ? { synthetic: true } : {}),
        kind: 'window_summary',
        value: win.firstValue,
        maxValue: win.maxValue,
        count: win.count,
        repeatCount: win.count,
        ...(docId != null
          ? {
              maxSessionCumulative: state.maxSessionCumulativeByDoc[docId],
              cumulative: state.sessionCumulativeByDoc[docId]
            }
          : {}),
        lifetimeCount,
        buildId,
        ts: nowMs,
        ...(win.sources ? { sources: win.sources } : {}),
        ...(win.hadRecentInput != null ? { hadRecentInput: win.hadRecentInput } : {}),
        ...(win.startTime != null ? { startTime: win.startTime } : {})
      })
    }
    delete state.windows[key]
  }

  // overflow 汇总：有挂起则发出
  for (const [probeId, bag] of Object.entries(state.overflowPending)) {
    if (bag.droppedKeys <= 0) {
      continue
    }
    const entry = getProbeRegistryEntry(probeId)
    if (!entry) {
      delete state.overflowPending[probeId]
      continue
    }
    const overflowKey = `overflow:${probeId}`
    events.push({
      eventId: createProbeEventId(probeId, nowMs),
      probeId,
      category: entry.category,
      severity: entry.severity,
      aggregateKey: overflowKey,
      page: bag.page ?? null,
      kind: 'overflow',
      value: bag.maxValue,
      maxValue: bag.maxValue,
      count: bag.count,
      lifetimeCount: bumpLifetime(state, overflowKey, bag.count),
      buildId,
      ts: nowMs
    })
    delete state.overflowPending[probeId]
  }

  return { state, events }
}

/**
 * 摄入一条样本；先 flush 到期窗，再处理本条。
 */
export function ingestProbeSample(
  prev: ProbeAggregatorPersistedState,
  sample: ProbeRawSample,
  nowMs: number = Date.now(),
  buildId: string = getProbeBuildId()
): IngestProbeSampleResult {
  const flushed = flushExpiredWindows(prev, nowMs, buildId)
  const state = flushed.state
  const events = [...flushed.events]

  const entry = getProbeRegistryEntry(sample.probeId)
  if (!entry) {
    return { state, events }
  }

  const aggregateKey = entry.buildAggregateKey(sample)
  const { cumulative, maxSessionCumulative, crossed } = updateSessionCumulative(
    state,
    entry,
    sample
  )

  const existing = state.windows[aggregateKey]
  const ladderIdx = ladderIndexForValue(entry.frequencyLadder, sample.value)

  if (!existing) {
    // 新键
    const stamps = pruneTimestamps(state.newKeyFirstTimestamps[entry.id] ?? [], nowMs)
    if (stamps.length >= entry.newKeyBurstCapPerMinute) {
      const prevPending = state.overflowPending[entry.id]
      const pending = {
        count: (prevPending?.count ?? 0) + 1,
        maxValue: Math.max(prevPending?.maxValue ?? 0, sample.value),
        droppedKeys: (prevPending?.droppedKeys ?? 0) + 1,
        ...(sample.page
          ? { page: sample.page }
          : prevPending?.page
            ? { page: prevPending.page }
            : {})
      }
      state.overflowPending[entry.id] = pending
      state.newKeyFirstTimestamps[entry.id] = stamps
      if (crossed) {
        events.push({
          ...baseEventFields(entry, sample, aggregateKey, buildId, nowMs),
          kind: 'cumulative',
          value: sample.value,
          maxValue: sample.value,
          count: 1,
          cumulative,
          maxSessionCumulative,
          lifetimeCount: bumpLifetime(state, aggregateKey, 1)
        })
      }
      return { state, events }
    }

    stamps.push(nowMs)
    state.newKeyFirstTimestamps[entry.id] = stamps
    const lifeAfterFirst = bumpLifetime(state, aggregateKey, 1)

    const shouldEmitFirst = ladderIdx >= 0
    const win: ProbeWindowState = {
      aggregateKey,
      probeId: entry.id,
      firstValue: sample.value,
      maxValue: sample.value,
      count: 1,
      windowStartedAt: nowMs,
      emittedLadderIndex: shouldEmitFirst ? ladderIdx : -1,
      emittedFirst: shouldEmitFirst,
      ...(sample.page != null ? { page: sample.page } : {}),
      ...(sample.sources ? { sources: sample.sources } : {}),
      ...(sample.hadRecentInput != null ? { hadRecentInput: sample.hadRecentInput } : {}),
      ...(sample.startTime != null ? { startTime: sample.startTime } : {}),
      ...(sample.documentId != null ? { documentId: sample.documentId } : {}),
      ...(sample.synthetic ? { synthetic: true } : {})
    }
    state.windows[aggregateKey] = win

    if (shouldEmitFirst) {
      events.push({
        ...baseEventFields(entry, sample, aggregateKey, buildId, nowMs),
        kind: 'first',
        value: sample.value,
        maxValue: sample.value,
        count: 1,
        repeatCount: 1,
        cumulative,
        maxSessionCumulative,
        lifetimeCount: lifeAfterFirst
      })
    }
  } else {
    // 同键：窗内计数 + maxValue；跨更高阶梯立即 escalate
    const win: ProbeWindowState = {
      ...existing,
      count: existing.count + 1,
      maxValue: Math.max(existing.maxValue, sample.value),
      ...(sample.hadRecentInput != null ? { hadRecentInput: sample.hadRecentInput } : {})
    }
    const lifeAfter = bumpLifetime(state, aggregateKey, 1)

    if (ladderIdx > existing.emittedLadderIndex) {
      win.emittedLadderIndex = ladderIdx
      win.emittedFirst = true
      events.push({
        ...baseEventFields(entry, sample, aggregateKey, buildId, nowMs),
        kind: existing.emittedFirst || existing.emittedLadderIndex >= 0 ? 'escalate' : 'first',
        value: sample.value,
        maxValue: win.maxValue,
        count: win.count,
        repeatCount: win.count,
        cumulative,
        maxSessionCumulative,
        lifetimeCount: lifeAfter
      })
    }
    state.windows[aggregateKey] = win
  }

  if (crossed) {
    events.push({
      ...baseEventFields(entry, sample, aggregateKey, buildId, nowMs),
      kind: 'cumulative',
      value: sample.value,
      maxValue: sample.value,
      count: 1,
      cumulative,
      maxSessionCumulative,
      lifetimeCount: state.lifetimeCountByKey[aggregateKey] ?? 0
    })
  }

  return { state, events }
}

/** 重置验收基线：清聚合计数与 buildId 基线 */
export function resetAggregatorBaseline(
  buildId: string = getProbeBuildId()
): ProbeAggregatorPersistedState {
  const empty = createEmptyAggregatorState()
  return { ...empty, buildIdBaseline: buildId }
}
