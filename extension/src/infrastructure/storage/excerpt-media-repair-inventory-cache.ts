/**
 * 存量摘录媒体盘点结果缓存（chrome.storage.session）。
 * 与 vaultRevision + 媒体 meta 指纹绑定；摘录增删或图入本机后失效。
 */

export const EXCERPT_MEDIA_REPAIR_INVENTORY_CACHE_KEY =
  'yiveno.excerptMediaRepairInventoryCache' as const

/** 媒体 meta 指纹（blobCount + totalBytes + updatedAt）。 */
export type ExcerptMediaRepairMediaMetaFingerprint = {
  blobCount: number
  totalBytes: number
  updatedAt: string
}

export type ExcerptMediaRepairInventoryCacheRow = {
  ownerId: string
  vaultRevision: number
  excerptCount: number
  imageCount: number
  scannedAt: string
  /**
   * 媒体 meta 指纹；旧缓存可能缺此字段 → 读侧按未命中处理。
   */
  mediaMetaFingerprint?: ExcerptMediaRepairMediaMetaFingerprint
}

function parseFingerprint(raw: unknown): ExcerptMediaRepairMediaMetaFingerprint | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined
  }
  const fp = raw as Record<string, unknown>
  if (
    typeof fp.blobCount !== 'number' ||
    !Number.isFinite(fp.blobCount) ||
    typeof fp.totalBytes !== 'number' ||
    !Number.isFinite(fp.totalBytes) ||
    typeof fp.updatedAt !== 'string'
  ) {
    return undefined
  }
  return {
    blobCount: Math.max(0, Math.floor(fp.blobCount)),
    totalBytes: Math.max(0, Math.floor(fp.totalBytes)),
    updatedAt: fp.updatedAt
  }
}

function parseCache(raw: unknown): ExcerptMediaRepairInventoryCacheRow | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const row = raw as Record<string, unknown>
  if (
    typeof row.ownerId !== 'string' ||
    typeof row.vaultRevision !== 'number' ||
    !Number.isFinite(row.vaultRevision) ||
    typeof row.excerptCount !== 'number' ||
    !Number.isFinite(row.excerptCount) ||
    typeof row.imageCount !== 'number' ||
    !Number.isFinite(row.imageCount) ||
    typeof row.scannedAt !== 'string'
  ) {
    return null
  }
  const mediaMetaFingerprint = parseFingerprint(row.mediaMetaFingerprint)
  return {
    ownerId: row.ownerId,
    vaultRevision: Math.floor(row.vaultRevision),
    excerptCount: Math.max(0, Math.floor(row.excerptCount)),
    imageCount: Math.max(0, Math.floor(row.imageCount)),
    scannedAt: row.scannedAt,
    ...(mediaMetaFingerprint ? { mediaMetaFingerprint } : {})
  }
}

/** 两枚指纹是否一致（缺任一侧 → 不一致）。 */
export function mediaMetaFingerprintsEqual(
  a: ExcerptMediaRepairMediaMetaFingerprint | undefined,
  b: ExcerptMediaRepairMediaMetaFingerprint | undefined
): boolean {
  if (!a || !b) {
    return false
  }
  return a.blobCount === b.blobCount && a.totalBytes === b.totalBytes && a.updatedAt === b.updatedAt
}

/** 读盘点缓存；损坏则当缺失。旧记录缺指纹仍可解析（命中侧另判）。 */
export async function readExcerptMediaRepairInventoryCache(): Promise<ExcerptMediaRepairInventoryCacheRow | null> {
  if (typeof chrome === 'undefined' || !chrome.storage?.session) {
    return null
  }
  const result = await chrome.storage.session.get(EXCERPT_MEDIA_REPAIR_INVENTORY_CACHE_KEY)
  return parseCache(result[EXCERPT_MEDIA_REPAIR_INVENTORY_CACHE_KEY])
}

/** 写盘点缓存。 */
export async function writeExcerptMediaRepairInventoryCache(
  row: ExcerptMediaRepairInventoryCacheRow
): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.session) {
    return
  }
  await chrome.storage.session.set({ [EXCERPT_MEDIA_REPAIR_INVENTORY_CACHE_KEY]: row })
}

/** 清盘点缓存（摘录增删后或修复完成后）。 */
export async function clearExcerptMediaRepairInventoryCache(): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.storage?.session) {
    return
  }
  await chrome.storage.session.remove(EXCERPT_MEDIA_REPAIR_INVENTORY_CACHE_KEY)
}
