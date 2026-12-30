import type { MemoryItem } from '@/core/memory/memory-item'
import { isVaultSyntheticBookmarkItem } from '@/core/memory/vault-asset-union'
import { getMemoryItemOpenHref } from '@/core/recall/memory-open-href'

/**
 * Vault 专用：入库书签详情页地址（带 type=bookmark 首帧骨架）。
 * Omnibox 直开仍走 `getMemoryItemOpenHref`；Recall 卡面主激活走 `getMemoryItemDetailHref`。
 */
export function buildVaultBookmarkDetailHref(detailPageUrl: string, memoryItemId: string): string {
  const url = new URL(detailPageUrl)
  url.searchParams.set('id', memoryItemId)
  url.searchParams.set('type', 'bookmark')
  return url.href
}

/**
 * Vault 平铺行 `href`：入库书签 → 详情页；合成未入库书签 / 摘录 → 既有 openHref 语义。
 */
export function resolveVaultExcerptListRowHref(item: MemoryItem, detailPageUrl: string): string {
  if (item.type === 'bookmark' && !isVaultSyntheticBookmarkItem(item)) {
    return buildVaultBookmarkDetailHref(detailPageUrl, item.id)
  }
  return getMemoryItemOpenHref(item, { detailPageUrl })
}

/** Vault 书签卡主激活目标：有 memoryItemId → 详情；否则直开原 URL。 */
export type VaultBookmarkCardActivateTarget =
  { kind: 'detail'; memoryItemId: string } | { kind: 'source'; url: string }

export function resolveVaultBookmarkCardActivate(input: {
  memoryItemId?: string | null | undefined
  url: string
}): VaultBookmarkCardActivateTarget {
  const id = input.memoryItemId?.trim()
  if (id) {
    return { kind: 'detail', memoryItemId: id }
  }
  return { kind: 'source', url: input.url }
}
