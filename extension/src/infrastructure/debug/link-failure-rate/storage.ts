/**
 * 链路失败率窗态：chrome.storage.local；SW 单写者。
 */

import {
  createEmptyLinkFailureRateState,
  createEmptyLinkState,
  type LinkFailureRateLinkName,
  type LinkFailureRateLinkState,
  type LinkFailureRatePersistedState,
  type SyncBacklogProbeState
} from '@/infrastructure/debug/link-failure-rate/types'
import { LINK_FAILURE_RATE_STORAGE_KEY } from '@/infrastructure/debug/metric-probe/storage-keys'

const LINK_NAMES: readonly LinkFailureRateLinkName[] = [
  'hosted-understand',
  'embed',
  'sync-push',
  'sync-pull',
  'local-save'
]

function isLinkName(value: string): value is LinkFailureRateLinkName {
  return (LINK_NAMES as readonly string[]).includes(value)
}

function parseLinkState(raw: unknown): LinkFailureRateLinkState {
  if (!raw || typeof raw !== 'object') {
    return createEmptyLinkState()
  }
  const b = raw as Record<string, unknown>
  const samples = Array.isArray(b.samples)
    ? b.samples.filter(
        (s): s is { ok: boolean; cause: string | null; at: number; httpStatus?: number } =>
          !!s &&
          typeof s === 'object' &&
          typeof (s as { ok?: unknown }).ok === 'boolean' &&
          typeof (s as { at?: unknown }).at === 'number'
      )
    : []
  return {
    samples: samples.map(s => ({
      ok: s.ok,
      cause: typeof s.cause === 'string' || s.cause === null ? s.cause : null,
      at: s.at,
      ...(typeof s.httpStatus === 'number' ? { httpStatus: s.httpStatus } : {})
    })),
    consecutiveFailures:
      typeof b.consecutiveFailures === 'number' && Number.isFinite(b.consecutiveFailures)
        ? b.consecutiveFailures
        : 0,
    consecutiveSuccesses:
      typeof b.consecutiveSuccesses === 'number' && Number.isFinite(b.consecutiveSuccesses)
        ? b.consecutiveSuccesses
        : 0,
    reportedForBuildId: typeof b.reportedForBuildId === 'string' ? b.reportedForBuildId : null,
    excludedByFamily:
      b.excludedByFamily && typeof b.excludedByFamily === 'object'
        ? (b.excludedByFamily as LinkFailureRateLinkState['excludedByFamily'])
        : {}
  }
}

function parseState(raw: unknown): LinkFailureRatePersistedState {
  if (!raw || typeof raw !== 'object') {
    return createEmptyLinkFailureRateState()
  }
  const root = raw as Record<string, unknown>
  const linksRaw =
    root.links && typeof root.links === 'object' ? (root.links as Record<string, unknown>) : {}
  const links: LinkFailureRatePersistedState['links'] = {}
  for (const [k, v] of Object.entries(linksRaw)) {
    if (isLinkName(k)) {
      links[k] = parseLinkState(v)
    }
  }
  const backlogRaw =
    root.backlog && typeof root.backlog === 'object'
      ? (root.backlog as Record<string, unknown>)
      : {}
  const backlog: SyncBacklogProbeState = {
    reportedForBuildId:
      typeof backlogRaw.reportedForBuildId === 'string' ? backlogRaw.reportedForBuildId : null
  }
  return { links, backlog }
}

export async function readLinkFailureRateState(): Promise<LinkFailureRatePersistedState> {
  const bag = await chrome.storage.local.get(LINK_FAILURE_RATE_STORAGE_KEY)
  return parseState(bag[LINK_FAILURE_RATE_STORAGE_KEY])
}

export async function writeLinkFailureRateState(
  state: LinkFailureRatePersistedState
): Promise<void> {
  await chrome.storage.local.set({ [LINK_FAILURE_RATE_STORAGE_KEY]: state })
}
