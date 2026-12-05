import type { BookmarkVaultIndex, BookmarkVaultIndexNode } from '@/core/memory/bookmark-vault-index'
import { normalizeBookmarkSyncUrl } from '@/core/memory/bookmark-vault-tree'
import type { MemoryItem } from '@/core/memory/memory-item'
import { extractDomainFromUrl } from '@/core/memory/payload'
import { sliceVaultPage } from '@/core/memory/vault-list-pagination'
import { resolveMemoryItemSavedAtIso } from '@/core/memory/memory-item-saved-at'

/** Vault 读路径专用：合成 Memory 的占位 owner（不入库）。 */
export const VAULT_SYNTHETIC_BOOKMARK_OWNER_ID = '00000000-0000-4000-8000-0000000000b1'
/** Vault 读路径专用：合成 Memory 的占位 profile（不入库）。 */
export const VAULT_SYNTHETIC_BOOKMARK_PROFILE_ID = '00000000-0000-4000-8000-0000000000b2'

/** 书签树叶子（含已对齐 memoryItemId 的叶子；并集时优先用 Memory）。 */
export interface VaultChromeBookmarkLeaf {
  chromeId: string
  title: string
  url: string
  domain: string
  /** ISO；来自 dateAdded / 对齐表 */
  savedAt: string
  memoryItemId?: string
  note?: string
}

export type VaultBrowseSort = 'newest' | 'oldest'

function fnv1a32(input: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/**
 * 未入库书签叶子的确定性合成 UUID（仅 Vault 呈现/打分；禁止写入 IDB）。
 */
export function syntheticMemoryIdForChromeBookmark(chromeId: string): string {
  const a = fnv1a32(`yiveno.vault.chrome:${chromeId}`).toString(16).padStart(8, '0')
  const b = fnv1a32(`yiveno.vault.chrome.b:${chromeId}`).toString(16).padStart(8, '0')
  const c = fnv1a32(`yiveno.vault.chrome.c:${chromeId}`).toString(16).padStart(8, '0')
  const d = fnv1a32(`yiveno.vault.chrome.d:${chromeId}`).toString(16).padStart(8, '0')
  return `${a}-${b.slice(0, 4)}-4${b.slice(4, 7)}-8${c.slice(0, 3)}-${(c.slice(3) + d).slice(0, 12)}`
}

/** 是否为 Vault 读路径合成的未入库书签 MemoryItem。 */
export function isVaultSyntheticBookmarkItem(item: MemoryItem): boolean {
  return item.type === 'bookmark' && item.ownerId === VAULT_SYNTHETIC_BOOKMARK_OWNER_ID
}

/** 从书签扁平索引收集 http(s) 叶子。 */
export function collectChromeBookmarkLeavesFromIndex(
  index: BookmarkVaultIndex | null | undefined
): VaultChromeBookmarkLeaf[] {
  if (!index) {
    return []
  }
  const leaves: VaultChromeBookmarkLeaf[] = []
  for (const node of index.nodes) {
    const leaf = bookmarkIndexNodeToLeaf(node)
    if (leaf) {
      leaves.push(leaf)
    }
  }
  return leaves
}

function bookmarkIndexNodeToLeaf(node: BookmarkVaultIndexNode): VaultChromeBookmarkLeaf | null {
  if (node.kind !== 'bookmark' || !node.url) {
    return null
  }
  let domain: string
  try {
    domain = extractDomainFromUrl(node.url)
  } catch {
    return null
  }
  const savedAt = node.savedAt?.trim() || new Date(0).toISOString()
  return {
    chromeId: node.chromeId,
    title: node.title,
    url: node.url,
    domain,
    savedAt,
    ...(node.memoryItemId ? { memoryItemId: node.memoryItemId } : {}),
    ...(node.note ? { note: node.note } : {})
  }
}

/**
 * 将未入库书签叶子适配为 MemoryItem 形态，供 Vault/Omnibox 全字符匹配复用。
 */
export function chromeBookmarkLeafToSyntheticMemoryItem(leaf: VaultChromeBookmarkLeaf): MemoryItem {
  const savedAt = leaf.savedAt
  return {
    id: syntheticMemoryIdForChromeBookmark(leaf.chromeId),
    ownerId: VAULT_SYNTHETIC_BOOKMARK_OWNER_ID,
    sourceLocalProfileId: VAULT_SYNTHETIC_BOOKMARK_PROFILE_ID,
    type: 'bookmark',
    payload: {
      title: leaf.title,
      url: leaf.url,
      domain: leaf.domain,
      chromeBookmarkId: leaf.chromeId,
      chromeCreatedAt: savedAt
    },
    clues: {
      title: leaf.title,
      sourceUrl: leaf.url,
      domain: leaf.domain,
      keywords: [],
      entities: [],
      tags: ['bookmark'],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0,
      ...(leaf.note ? { note: leaf.note } : {})
    },
    createdAt: savedAt,
    updatedAt: savedAt,
    deletedAt: null
  }
}

/**
 * Memory 条目与书签树叶子并集去重：同 URL（规范化）只留一条，Memory 优先。
 * 已带 memoryItemId 的叶子若对应 Memory 已在集中则跳过；无 Memory 的叶子合成条目。
 */
export function unionMemoryItemsWithChromeBookmarkLeaves(
  memoryItems: readonly MemoryItem[],
  leaves: readonly VaultChromeBookmarkLeaf[]
): MemoryItem[] {
  const byUrl = new Map<string, MemoryItem>()
  const memoryIds = new Set<string>()

  for (const item of memoryItems) {
    memoryIds.add(item.id)
    const url = memoryItemPrimaryUrl(item)
    if (!url) {
      // 无 URL 的摘录仍保留：用 id 作键防丢
      byUrl.set(`id:${item.id}`, item)
      continue
    }
    const key = normalizeBookmarkSyncUrl(url)
    const existing = byUrl.get(key)
    if (!existing || isVaultSyntheticBookmarkItem(existing)) {
      byUrl.set(key, item)
    }
  }

  for (const leaf of leaves) {
    if (leaf.memoryItemId && memoryIds.has(leaf.memoryItemId)) {
      continue
    }
    const key = normalizeBookmarkSyncUrl(leaf.url)
    if (byUrl.has(key)) {
      continue
    }
    byUrl.set(key, chromeBookmarkLeafToSyntheticMemoryItem(leaf))
  }

  return [...byUrl.values()]
}

function memoryItemPrimaryUrl(item: MemoryItem): string | null {
  if (item.type === 'bookmark') {
    return item.payload.url
  }
  if (item.type === 'text_excerpt') {
    return item.payload.sourceUrl ?? null
  }
  return null
}

/** 按保存时间排序（书签用 chromeCreatedAt / createdAt）。 */
export function sortVaultAssetsBySavedAt(
  items: readonly MemoryItem[],
  sort: VaultBrowseSort = 'newest'
): MemoryItem[] {
  const ranked = [...items]
  ranked.sort((left, right) => {
    const cmp = resolveMemoryItemSavedAtIso(left).localeCompare(resolveMemoryItemSavedAtIso(right))
    return sort === 'oldest' ? cmp : -cmp
  })
  return ranked
}

/**
 * 并集总数公式：摘录数 + 书签叶子数 − 同 URL 重叠数。
 * （与 {@link unionMemoryItemsWithChromeBookmarkLeaves} 结果长度一致，供单测对账。）
 */
export function countVaultUnionAfterUrlDedup(
  memoryItems: readonly MemoryItem[],
  leaves: readonly VaultChromeBookmarkLeaf[]
): number {
  return unionMemoryItemsWithChromeBookmarkLeaves(memoryItems, leaves).length
}

/** 浏览/搜索命中全集 → 分页切片。 */
export function paginateVaultUnionAssets(
  items: readonly MemoryItem[],
  offset: number,
  limit: number
): MemoryItem[] {
  return sliceVaultPage(items, offset, limit)
}
