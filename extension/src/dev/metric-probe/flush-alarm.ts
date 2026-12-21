/**
 * chrome.alarms 驱动 flush 与退避。
 */

import {
  PROBE_FLUSH_ALARM_NAME,
  PROBE_REPORTER_BACKOFF_STORAGE_KEY
} from '@/dev/metric-probe/storage-keys'

export type ProbeFlushSchedule = 'soon' | 'backoff'

type BackoffState = {
  failures: number
  nextDelaySec: number
}

const SOON_DELAY_MINUTES = 0.05 // ~3s（Chrome alarms 最小粒度约 1 分钟在部分版本，用 when）
const BASE_BACKOFF_SEC = 15
const MAX_BACKOFF_SEC = 15 * 60

async function readBackoff(): Promise<BackoffState> {
  const bag = await chrome.storage.local.get(PROBE_REPORTER_BACKOFF_STORAGE_KEY)
  const raw = bag[PROBE_REPORTER_BACKOFF_STORAGE_KEY]
  if (!raw || typeof raw !== 'object') {
    return { failures: 0, nextDelaySec: BASE_BACKOFF_SEC }
  }
  const b = raw as Record<string, unknown>
  return {
    failures: typeof b.failures === 'number' ? b.failures : 0,
    nextDelaySec: typeof b.nextDelaySec === 'number' ? b.nextDelaySec : BASE_BACKOFF_SEC
  }
}

async function writeBackoff(state: BackoffState): Promise<void> {
  await chrome.storage.local.set({ [PROBE_REPORTER_BACKOFF_STORAGE_KEY]: state })
}

export async function noteProbeFlushSuccess(): Promise<void> {
  await writeBackoff({ failures: 0, nextDelaySec: BASE_BACKOFF_SEC })
}

export async function noteProbeFlushFailure(): Promise<number> {
  const prev = await readBackoff()
  const failures = prev.failures + 1
  const nextDelaySec = Math.min(MAX_BACKOFF_SEC, Math.max(BASE_BACKOFF_SEC, prev.nextDelaySec * 2))
  await writeBackoff({ failures, nextDelaySec })
  return nextDelaySec
}

/** 调度下一次 flush（soon≈数秒；backoff 用失败退避） */
export async function scheduleProbeFlushAlarm(mode: ProbeFlushSchedule): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.alarms?.create) {
    return
  }
  let delayMs = SOON_DELAY_MINUTES * 60_000
  if (mode === 'backoff') {
    const b = await readBackoff()
    delayMs = b.nextDelaySec * 1000
  }
  // 用 when 避开 periodInMinutes 最小 1 分钟限制
  await chrome.alarms.create(PROBE_FLUSH_ALARM_NAME, {
    when: Date.now() + Math.max(1000, delayMs)
  })
}

/** 探针周期 flush 闹钟名与周期（分钟）。 */
const PROBE_PERIODIC_FLUSH_ALARM_NAME = `${PROBE_FLUSH_ALARM_NAME}.periodic` as const
const PROBE_PERIODIC_FLUSH_PERIOD_MINUTES = 1 as const

/**
 * 周期兜底（窗末汇总）：每分钟一次。
 * 已存在且周期一致时不重建（避免 SW 冷启动反复重置）。
 * one-shot `scheduleProbeFlushAlarm(when)` 故意每次重排，不在此守卫范围。
 */
export async function ensureProbePeriodicFlushAlarm(): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.alarms?.create) {
    return
  }
  if (chrome.alarms.get) {
    const existing = await chrome.alarms.get(PROBE_PERIODIC_FLUSH_ALARM_NAME)
    if (existing != null && existing.periodInMinutes === PROBE_PERIODIC_FLUSH_PERIOD_MINUTES) {
      return
    }
  }
  await chrome.alarms.create(PROBE_PERIODIC_FLUSH_ALARM_NAME, {
    periodInMinutes: PROBE_PERIODIC_FLUSH_PERIOD_MINUTES
  })
}

export function isProbeFlushAlarmName(name: string): boolean {
  return name === PROBE_FLUSH_ALARM_NAME || name === `${PROBE_FLUSH_ALARM_NAME}.periodic`
}
