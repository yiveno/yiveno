/**
 * 内容提炼：owner 摘录扫描越过历史 5000 硬窗时的可观测状态（session）。
 * 供 Settings / 探针读取；禁止静默当「无提炼」。
 */

import { optionalProp } from '@/core/common/optional-props'

export const CONTENT_EXTRACT_OWNER_SCAN_STATUS_SESSION_KEY =
  'yiveno.contentExtractOwnerScanStatus' as const

/**
 * 跨窗扫描结论。
 * - found_beyond_legacy_cap：越过历史窗后命中已有 auto_extract
 * - miss_beyond_legacy_cap：越过历史窗仍无命中（已分页读全）
 */
export type ContentExtractOwnerScanKind =
  | 'found_beyond_legacy_cap' // 跨窗命中
  | 'miss_beyond_legacy_cap' // 跨窗仍无

export interface ContentExtractOwnerScanStatus {
  kind: ContentExtractOwnerScanKind
  urlKey: string
  scannedCount: number
  recordedAt: string
  /** 命中时的 MemoryItem.id */
  itemId?: string
}

type SessionGetResult = Record<string, unknown>

function getSessionStorage(): chrome.storage.StorageArea | null {
  try {
    return chrome.storage?.session ?? null
  } catch {
    return null
  }
}

function isScanKind(value: unknown): value is ContentExtractOwnerScanKind {
  return value === 'found_beyond_legacy_cap' || value === 'miss_beyond_legacy_cap'
}

function parseStatus(raw: unknown): ContentExtractOwnerScanStatus | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const record = raw as Record<string, unknown>
  if (!isScanKind(record.kind)) {
    return null
  }
  if (typeof record.urlKey !== 'string' || !record.urlKey.trim()) {
    return null
  }
  if (typeof record.scannedCount !== 'number' || !Number.isFinite(record.scannedCount)) {
    return null
  }
  if (typeof record.recordedAt !== 'string' || !record.recordedAt.trim()) {
    return null
  }
  const itemId = typeof record.itemId === 'string' ? record.itemId.trim() : ''
  return {
    kind: record.kind,
    urlKey: record.urlKey.trim(),
    scannedCount: Math.max(0, Math.floor(record.scannedCount)),
    recordedAt: record.recordedAt.trim(),
    ...optionalProp('itemId', itemId || undefined)
  }
}

/** 写入跨窗扫描状态（失败静默：不影响提炼主路径）。 */
export async function writeContentExtractOwnerScanStatus(
  status: ContentExtractOwnerScanStatus
): Promise<void> {
  const session = getSessionStorage()
  if (!session) {
    return
  }
  try {
    await session.set({ [CONTENT_EXTRACT_OWNER_SCAN_STATUS_SESSION_KEY]: status })
  } catch {
    // session 不可用时跳过
  }
}

/** 读取最近一次跨窗扫描状态；无则 null。 */
export async function readContentExtractOwnerScanStatus(): Promise<ContentExtractOwnerScanStatus | null> {
  const session = getSessionStorage()
  if (!session) {
    return null
  }
  try {
    const result = (await session.get(
      CONTENT_EXTRACT_OWNER_SCAN_STATUS_SESSION_KEY
    )) as SessionGetResult
    return parseStatus(result[CONTENT_EXTRACT_OWNER_SCAN_STATUS_SESSION_KEY])
  } catch {
    return null
  }
}

/** 退出 / 换号：清跨窗扫描状态。 */
export async function clearContentExtractOwnerScanStatus(): Promise<void> {
  const session = getSessionStorage()
  if (!session) {
    return
  }
  try {
    await session.remove(CONTENT_EXTRACT_OWNER_SCAN_STATUS_SESSION_KEY)
  } catch {
    // session 不可用时跳过
  }
}
