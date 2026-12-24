/**
 * 上报 flush 诚实状态（持久化，供 Probe Console 展示）。
 */

import { PROBE_FLUSH_STATUS_STORAGE_KEY } from '@/infrastructure/debug/metric-probe/storage-keys'
import { readReportQueue } from '@/infrastructure/debug/metric-probe/report-queue'

/** 失败原因分类（用户可见，不含令牌） */
export type ProbeFlushFailureKind =
  | 'no_token' // 无写令牌
  | 'unauthorized' // 401
  | 'network' // fetch 抛错
  | 'server_5xx' // 中继 5xx
  | 'client_4xx' // 其它 4xx
  | 'unknown'

export type ProbeFlushStatusSnapshot = {
  queuePending: number
  lastFlushAt: number | null
  lastFlushOk: boolean | null
  lastSent: number
  lastFailureKind: ProbeFlushFailureKind | null
  lastSuccessAt: number | null
  lastHttpStatus: number | null
}

export function createEmptyFlushStatus(): ProbeFlushStatusSnapshot {
  return {
    queuePending: 0,
    lastFlushAt: null,
    lastFlushOk: null,
    lastSent: 0,
    lastFailureKind: null,
    lastSuccessAt: null,
    lastHttpStatus: null
  }
}

function parseStatus(raw: unknown): ProbeFlushStatusSnapshot {
  if (!raw || typeof raw !== 'object') {
    return createEmptyFlushStatus()
  }
  const b = raw as Record<string, unknown>
  return {
    queuePending: typeof b.queuePending === 'number' ? b.queuePending : 0,
    lastFlushAt: typeof b.lastFlushAt === 'number' ? b.lastFlushAt : null,
    lastFlushOk: typeof b.lastFlushOk === 'boolean' ? b.lastFlushOk : null,
    lastSent: typeof b.lastSent === 'number' ? b.lastSent : 0,
    lastFailureKind:
      typeof b.lastFailureKind === 'string' ? (b.lastFailureKind as ProbeFlushFailureKind) : null,
    lastSuccessAt: typeof b.lastSuccessAt === 'number' ? b.lastSuccessAt : null,
    lastHttpStatus: typeof b.lastHttpStatus === 'number' ? b.lastHttpStatus : null
  }
}

export async function readFlushStatus(): Promise<ProbeFlushStatusSnapshot> {
  const bag = await chrome.storage.local.get(PROBE_FLUSH_STATUS_STORAGE_KEY)
  const snap = parseStatus(bag[PROBE_FLUSH_STATUS_STORAGE_KEY])
  const queue = await readReportQueue()
  return { ...snap, queuePending: queue.events.length }
}

export async function writeFlushStatus(status: ProbeFlushStatusSnapshot): Promise<void> {
  await chrome.storage.local.set({ [PROBE_FLUSH_STATUS_STORAGE_KEY]: status })
}

/** 由 HTTP 状态归类失败原因 */
export function classifyHttpFailure(status: number): ProbeFlushFailureKind {
  if (status === 401) {
    return 'unauthorized'
  }
  if (status >= 500) {
    return 'server_5xx'
  }
  if (status >= 400) {
    return 'client_4xx'
  }
  return 'unknown'
}

/** 状态行文案（禁止含令牌） */
export function formatFlushStatusLine(snap: ProbeFlushStatusSnapshot): string {
  const parts: string[] = [`队列待发=${snap.queuePending}`]
  if (snap.lastFlushAt == null) {
    parts.push('尚未 flush')
  } else if (snap.lastFlushOk === true) {
    parts.push(`上次成功 sent=${snap.lastSent}`)
    if (snap.lastSuccessAt != null) {
      parts.push(`成功于 ${new Date(snap.lastSuccessAt).toISOString()}`)
    }
  } else if (snap.lastFlushOk === false) {
    const kind = snap.lastFailureKind ?? 'unknown'
    const http = snap.lastHttpStatus != null ? ` http=${snap.lastHttpStatus}` : ''
    parts.push(`上次失败 ${kind}${http}`)
  }
  return parts.join(' · ')
}

/** 首报类事件应立即 flush（窗末汇总可等 alarm） */
export function shouldImmediateFlush(
  events: ReadonlyArray<{ kind: string; synthetic?: boolean }>
): boolean {
  return events.some(
    e =>
      e.synthetic === true ||
      e.kind === 'first' ||
      e.kind === 'escalate' ||
      e.kind === 'cumulative' ||
      e.kind === 'overflow'
  )
}
