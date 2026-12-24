/**
 * 聚合器态 ↔ chrome.storage.local。
 */

import {
  createEmptyAggregatorState,
  type ProbeAggregatorPersistedState,
  type ProbeWindowState
} from '@/infrastructure/debug/metric-probe/types'
import { PROBE_AGGREGATOR_STORAGE_KEY } from '@/infrastructure/debug/metric-probe/storage-keys'

function parseWindow(raw: unknown): ProbeWindowState | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const w = raw as Record<string, unknown>
  if (
    typeof w.aggregateKey !== 'string' ||
    typeof w.probeId !== 'string' ||
    typeof w.firstValue !== 'number' ||
    typeof w.maxValue !== 'number' ||
    typeof w.count !== 'number' ||
    typeof w.windowStartedAt !== 'number' ||
    typeof w.emittedLadderIndex !== 'number' ||
    typeof w.emittedFirst !== 'boolean'
  ) {
    return null
  }
  return {
    aggregateKey: w.aggregateKey,
    probeId: w.probeId,
    firstValue: w.firstValue,
    maxValue: w.maxValue,
    count: w.count,
    windowStartedAt: w.windowStartedAt,
    emittedLadderIndex: w.emittedLadderIndex,
    emittedFirst: w.emittedFirst,
    ...(typeof w.page === 'string' ? { page: w.page } : {}),
    ...(Array.isArray(w.sources)
      ? { sources: w.sources.filter((s): s is string => typeof s === 'string') }
      : {}),
    ...(typeof w.hadRecentInput === 'boolean' ? { hadRecentInput: w.hadRecentInput } : {}),
    ...(typeof w.startTime === 'number' ? { startTime: w.startTime } : {}),
    ...(typeof w.documentId === 'string' ? { documentId: w.documentId } : {}),
    ...(w.synthetic === true ? { synthetic: true } : {})
  }
}

function parseState(raw: unknown): ProbeAggregatorPersistedState {
  if (!raw || typeof raw !== 'object') {
    return createEmptyAggregatorState()
  }
  const bag = raw as Record<string, unknown>
  const windows: Record<string, ProbeWindowState> = {}
  if (bag.windows && typeof bag.windows === 'object') {
    for (const [k, v] of Object.entries(bag.windows as Record<string, unknown>)) {
      const win = parseWindow(v)
      if (win) {
        windows[k] = win
      }
    }
  }
  const empty = createEmptyAggregatorState()
  return {
    windows,
    newKeyFirstTimestamps:
      bag.newKeyFirstTimestamps && typeof bag.newKeyFirstTimestamps === 'object'
        ? (bag.newKeyFirstTimestamps as Record<string, number[]>)
        : empty.newKeyFirstTimestamps,
    overflowPending:
      bag.overflowPending && typeof bag.overflowPending === 'object'
        ? (bag.overflowPending as ProbeAggregatorPersistedState['overflowPending'])
        : empty.overflowPending,
    sessionCumulativeByDoc:
      bag.sessionCumulativeByDoc && typeof bag.sessionCumulativeByDoc === 'object'
        ? (bag.sessionCumulativeByDoc as Record<string, number>)
        : empty.sessionCumulativeByDoc,
    maxSessionCumulativeByDoc:
      bag.maxSessionCumulativeByDoc && typeof bag.maxSessionCumulativeByDoc === 'object'
        ? (bag.maxSessionCumulativeByDoc as Record<string, number>)
        : empty.maxSessionCumulativeByDoc,
    cumulativeWarnedDocs:
      bag.cumulativeWarnedDocs && typeof bag.cumulativeWarnedDocs === 'object'
        ? (bag.cumulativeWarnedDocs as Record<string, true>)
        : empty.cumulativeWarnedDocs,
    lifetimeCountByKey:
      bag.lifetimeCountByKey && typeof bag.lifetimeCountByKey === 'object'
        ? (bag.lifetimeCountByKey as Record<string, number>)
        : empty.lifetimeCountByKey,
    ...(typeof bag.buildIdBaseline === 'string' ? { buildIdBaseline: bag.buildIdBaseline } : {}),
    droppedUnknownFields:
      typeof bag.droppedUnknownFields === 'number' ? bag.droppedUnknownFields : 0
  }
}

export async function readAggregatorState(): Promise<ProbeAggregatorPersistedState> {
  const bag = await chrome.storage.local.get(PROBE_AGGREGATOR_STORAGE_KEY)
  return parseState(bag[PROBE_AGGREGATOR_STORAGE_KEY])
}

export async function writeAggregatorState(state: ProbeAggregatorPersistedState): Promise<void> {
  await chrome.storage.local.set({ [PROBE_AGGREGATOR_STORAGE_KEY]: state })
}
