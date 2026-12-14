/**
 * 存量摘录媒体盘点结果缓存（chrome.storage.session）。
 * 与 vaultRevision 绑定；摘录增删 bump 后失效。
 */

export const EXCERPT_MEDIA_REPAIR_INVENTORY_CACHE_KEY =
  'yiveno.excerptMediaRepairInventoryCache' as const

export type ExcerptMediaRepairInventoryCacheRow = {
  ownerId: string
  vaultRevision: number
  excerptCount: number
  imageCount: number
  scannedAt: string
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
  return {
    ownerId: row.ownerId,
    vaultRevision: Math.floor(row.vaultRevision),
    excerptCount: Math.max(0, Math.floor(row.excerptCount)),
    imageCount: Math.max(0, Math.floor(row.imageCount)),
    scannedAt: row.scannedAt
  }
}

/** 读盘点缓存；损坏则当缺失。 */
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
