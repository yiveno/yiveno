/**
 * chrome.storage.local / session 用量采样（getBytesInUse + QUOTA_BYTES）。
 * 另采样 `navigator.storage.estimate()`（origin 总占用：IDB + Cache + OPFS 等）。
 * 仅 Background 可观测性；IndexedDB 写失败熔断见 indexeddb-write-quota。
 *
 * 注意：声明 `unlimitedStorage` 时 estimate().quota 多为磁盘可用空间，非固定桶配额。
 */

import { logger } from '@/infrastructure/logging/logger'

/** chrome.storage 用量超过该比例时打 warn（默认 80%）。 */
export const CHROME_STORAGE_QUOTA_WARN_RATIO = 0.8

/** origin 存储（estimate）用量超过该比例时打 warn（默认 80%）。 */
export const ORIGIN_STORAGE_QUOTA_WARN_RATIO = 0.8

export interface ChromeStorageAreaQuotaSnapshot {
  /** 存储分区：local / session */
  area: 'local' | 'session'
  bytesInUse: number
  quotaBytes: number
  /** 0–1，quotaBytes 为 0 时为 0 */
  usageRatio: number
}

/** `navigator.storage.estimate()` 快照。 */
export interface OriginStorageEstimateSnapshot {
  usageBytes: number
  quotaBytes: number
  /** 0–1，quotaBytes 为 0 时为 0 */
  usageRatio: number
}

function resolveChromeStorageArea(area: 'local' | 'session'): chrome.storage.StorageArea {
  return area === 'local' ? chrome.storage.local : chrome.storage.session
}

/** 计算用量比例，避免除零。 */
export function computeChromeStorageUsageRatio(bytesInUse: number, quotaBytes: number): number {
  if (!Number.isFinite(bytesInUse) || bytesInUse < 0) {
    return 0
  }
  if (!Number.isFinite(quotaBytes) || quotaBytes <= 0) {
    return 0
  }
  return bytesInUse / quotaBytes
}

/** 读取单个 chrome.storage 分区用量快照。 */
export async function readChromeStorageAreaQuota(
  area: 'local' | 'session'
): Promise<ChromeStorageAreaQuotaSnapshot> {
  const storage = resolveChromeStorageArea(area)
  const bytesInUse = await storage.getBytesInUse()
  const quotaBytes =
    area === 'local' ? chrome.storage.local.QUOTA_BYTES : chrome.storage.session.QUOTA_BYTES
  return {
    area,
    bytesInUse,
    quotaBytes,
    usageRatio: computeChromeStorageUsageRatio(bytesInUse, quotaBytes)
  }
}

/** 同时采样 local 与 session。 */
export async function sampleChromeStorageQuota(): Promise<ChromeStorageAreaQuotaSnapshot[]> {
  return Promise.all([readChromeStorageAreaQuota('local'), readChromeStorageAreaQuota('session')])
}

/** 是否达到告警阈值。 */
export function isChromeStorageQuotaHigh(
  snapshot: ChromeStorageAreaQuotaSnapshot,
  warnRatio: number = CHROME_STORAGE_QUOTA_WARN_RATIO
): boolean {
  return snapshot.usageRatio >= warnRatio
}

function formatQuotaPercent(ratio: number): string {
  return `${Math.round(ratio * 1000) / 10}%`
}

function snapshotToLogFields(snapshot: ChromeStorageAreaQuotaSnapshot): Record<string, unknown> {
  return {
    bytesInUse: snapshot.bytesInUse,
    quotaBytes: snapshot.quotaBytes,
    usagePercent: formatQuotaPercent(snapshot.usageRatio)
  }
}

/** 读取 origin 存储估算（IDB/Cache/OPFS 合计）；不可用时返回 null。 */
export async function readOriginStorageEstimate(): Promise<OriginStorageEstimateSnapshot | null> {
  const storage = globalThis.navigator?.storage
  if (!storage || typeof storage.estimate !== 'function') {
    return null
  }
  const estimate = await storage.estimate()
  const usageBytes = typeof estimate.usage === 'number' ? estimate.usage : 0
  const quotaBytes = typeof estimate.quota === 'number' ? estimate.quota : 0
  return {
    usageBytes,
    quotaBytes,
    usageRatio: computeChromeStorageUsageRatio(usageBytes, quotaBytes)
  }
}

/** origin 估算是否达到告警阈值。 */
export function isOriginStorageQuotaHigh(
  snapshot: OriginStorageEstimateSnapshot,
  warnRatio: number = ORIGIN_STORAGE_QUOTA_WARN_RATIO
): boolean {
  return snapshot.usageRatio >= warnRatio
}

/**
 * 采样 origin 存储；超阈值打 warn，否则静默。
 * 失败不抛出。
 */
export async function logOriginStorageEstimateSample(scope: string): Promise<void> {
  try {
    const snapshot = await readOriginStorageEstimate()
    if (!snapshot || !isOriginStorageQuotaHigh(snapshot)) {
      return
    }
    logger.warn('ChromeStorageQuota', `${scope}：origin 存储用量偏高`, {
      scope,
      warnRatio: ORIGIN_STORAGE_QUOTA_WARN_RATIO,
      usageBytes: snapshot.usageBytes,
      quotaBytes: snapshot.quotaBytes,
      usagePercent: formatQuotaPercent(snapshot.usageRatio)
    })
  } catch (error) {
    logger.warn('ChromeStorageQuota', `${scope}：origin 存储估算失败`, { scope, error })
  }
}

/**
 * 采样 chrome.storage 用量；超阈值打 warn，否则静默（避免每次 SW 唤醒刷屏）。
 * 同批附带 origin estimate（失败互不影响）。
 * 失败不抛出，仅记 warn。
 */
export async function logChromeStorageQuotaSample(scope: string): Promise<void> {
  try {
    const snapshots = await sampleChromeStorageQuota()
    const highAreas = snapshots.filter(snapshot => isChromeStorageQuotaHigh(snapshot))
    if (highAreas.length > 0) {
      logger.warn('ChromeStorageQuota', `${scope}：chrome.storage 用量偏高`, {
        scope,
        warnRatio: CHROME_STORAGE_QUOTA_WARN_RATIO,
        local: snapshotToLogFields(snapshots.find(s => s.area === 'local')!),
        session: snapshotToLogFields(snapshots.find(s => s.area === 'session')!),
        highAreas: highAreas.map(snapshot => snapshot.area)
      })
    }
  } catch (error) {
    logger.warn('ChromeStorageQuota', `${scope}：chrome.storage 用量采样失败`, { scope, error })
  }
  await logOriginStorageEstimateSample(scope)
}
