/**
 * SW 侧全部 tab B 路互斥书签叶子缓存 + 活跃 Memory URL/计数轻量缓存。
 *
 * 契约：
 * - B 路仅保留无 memoryItemId 且规范化 URL 未命中活跃 Memory URL 集合的 Chrome 书签叶子；
 * - 按 (ownerId, sessionEpoch, bookmarkStructureHash, memoryUrlRevision) 缓存，命中 O(1)；
 * - 活跃 Memory URL/计数按 (ownerId, sessionEpoch, memoryUrlRevision) 缓存，单次轻量扫描共享给 B 路构筑与顶栏总数；
 * - 异步读回写前校验 sessionEpoch 与 memoryUrlRevision，防止并发写入/换号写回脏缓存。
 */

import { getBookmarkSyncAlignmentCached } from '@/application/memory/bookmark-sync-alignment-cache'
import {
  getLastBuiltBookmarkVaultTree,
  rememberBookmarkVaultTreeBuild
} from '@/application/memory/bookmark-vault-tree-cache'
import { resolveVaultChromeBookmarkReadMode } from '@/application/vault/vault-chrome-bookmark-read-gate'
import { getSessionEpoch, isSessionEpochCurrent } from '@/core/identity/session-epoch'
import {
  computeBookmarkVaultStructureHash,
  createEmptyBookmarkVaultIndex,
  mapChromeBookmarkTreeToVaultIndex,
  type BookmarkVaultIndex
} from '@/core/memory/bookmark-vault-index'
import type { ChromeBookmarkTreeInput } from '@/core/memory/bookmark-vault-tree'
import type { MemoryItem } from '@/core/memory/memory-item'
import { collectChromeBookmarkLeavesFromIndex } from '@/core/memory/vault-asset-union'
import { buildSortedDisjointBookmarkItems } from '@/core/memory/vault-union-cursor-merge'
import { readChromeBookmarkTree } from '@/infrastructure/browser/chrome-bookmark-reader'
import { t } from '@/infrastructure/i18n/t'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { getMemoryUrlRevision } from '@/infrastructure/memory/memory-url-revision'
import { readChromeBookmarkDeleteTombstoneIds } from '@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage'

export interface ActiveMemoryUrlSummary {
  ownerId: string
  memoryUrlRevision: number
  activeMemoryUrls: Set<string>
  activeMemoryCount: number
  activeExcerptCount: number
}

export interface VaultUnionBookmarkStreamSnapshot {
  ownerId: string
  bookmarkStructureHash: string
  memoryUrlRevision: number
  /** 按 (savedAt DESC, id DESC) 排好的 B 路互斥合成书签 */
  itemsDesc: readonly MemoryItem[]
  /** 惰性构造并缓存 (savedAt ASC, id ASC) 视图 */
  getItemsAsc: () => readonly MemoryItem[]
  activeMemoryCount: number
  activeExcerptCount: number
  /** 本次 B 路互斥书签是否命中缓存 */
  fromCache: boolean
}

interface CachedActiveSummaryEntry {
  ownerId: string
  epoch: number
  memoryUrlRevision: number
  activeMemoryUrls: Set<string>
  activeMemoryCount: number
  activeExcerptCount: number
}

interface CachedDisjointBookmarkEntry {
  ownerId: string
  epoch: number
  bookmarkStructureHash: string
  memoryUrlRevision: number
  itemsDesc: MemoryItem[]
  itemsAsc: MemoryItem[] | null
}

let activeSummaryCache: CachedActiveSummaryEntry | null = null
let disjointBookmarkCache: CachedDisjointBookmarkEntry | null = null

function toChromeTreeInput(node: chrome.bookmarks.BookmarkTreeNode): ChromeBookmarkTreeInput {
  return {
    id: node.id,
    ...(node.title !== undefined ? { title: node.title } : {}),
    ...(node.url !== undefined ? { url: node.url } : {}),
    ...(typeof node.dateAdded === 'number' ? { dateAdded: node.dateAdded } : {}),
    ...(node.children ? { children: node.children.map(child => toChromeTreeInput(child)) } : {})
  }
}

/** 获取当前书签扁平索引及结构哈希（优先复用 SW 最近一次构建，未命中时按 ADR-031 门控现建）。 */
async function resolveBookmarkVaultIndexForUnion(): Promise<{
  index: BookmarkVaultIndex
  structureHash: string
}> {
  const existing = getLastBuiltBookmarkVaultTree()
  if (existing) {
    return existing
  }

  if (typeof chrome === 'undefined' || !chrome.bookmarks?.getTree) {
    const empty = createEmptyBookmarkVaultIndex()
    return { index: empty, structureHash: computeBookmarkVaultStructureHash(empty) }
  }

  const alignment = await getBookmarkSyncAlignmentCached()
  const readMode = await resolveVaultChromeBookmarkReadMode(alignment)
  if (readMode === 'empty') {
    const empty = createEmptyBookmarkVaultIndex()
    const structureHash = computeBookmarkVaultStructureHash(empty)
    rememberBookmarkVaultTreeBuild(empty, structureHash)
    return { index: empty, structureHash }
  }

  const [chromeTree, tombstonedChromeBookmarkIds] = await Promise.all([
    readChromeBookmarkTree(),
    readChromeBookmarkDeleteTombstoneIds()
  ])
  const index = mapChromeBookmarkTreeToVaultIndex(
    chromeTree.map(node => toChromeTreeInput(node)),
    alignment.byChromeBookmarkId,
    {
      unnamedFolderTitle: t('vault_folder_unnamed'),
      memoryIdByUrl: alignment.byUrl,
      noteByMemoryId: alignment.noteByMemoryId,
      savedAtByMemoryId: alignment.savedAtByMemoryId,
      tombstonedChromeBookmarkIds,
      ...(readMode === 'aligned_only' ? { onlyAligned: true } : {})
    }
  )
  const structureHash = computeBookmarkVaultStructureHash(index)
  rememberBookmarkVaultTreeBuild(index, structureHash)
  return { index, structureHash }
}

/** 读取当前 owner 的活跃 Memory URL 集合与计数（按 ownerId + epoch + memoryUrlRevision 缓存）。 */
export async function getActiveMemoryUrlSummaryCached(
  ownerId?: string
): Promise<ActiveMemoryUrlSummary> {
  const resolvedOwnerId = ownerId ?? (await getCurrentOwnerId())
  const epochAtStart = getSessionEpoch()
  const revisionAtStart = getMemoryUrlRevision()

  if (
    activeSummaryCache &&
    activeSummaryCache.ownerId === resolvedOwnerId &&
    activeSummaryCache.epoch === epochAtStart &&
    activeSummaryCache.memoryUrlRevision === revisionAtStart &&
    isSessionEpochCurrent(activeSummaryCache.epoch)
  ) {
    return {
      ownerId: resolvedOwnerId,
      memoryUrlRevision: revisionAtStart,
      activeMemoryUrls: activeSummaryCache.activeMemoryUrls,
      activeMemoryCount: activeSummaryCache.activeMemoryCount,
      activeExcerptCount: activeSummaryCache.activeExcerptCount
    }
  }

  const fresh = await memoryItemRepository.getActiveUrlAndCountSummaryLightweight(resolvedOwnerId)
  if (isSessionEpochCurrent(epochAtStart) && getMemoryUrlRevision() === revisionAtStart) {
    activeSummaryCache = {
      ownerId: resolvedOwnerId,
      epoch: epochAtStart,
      memoryUrlRevision: revisionAtStart,
      activeMemoryUrls: fresh.activeMemoryUrls,
      activeMemoryCount: fresh.activeMemoryCount,
      activeExcerptCount: fresh.activeExcerptCount
    }
  }

  return {
    ownerId: resolvedOwnerId,
    memoryUrlRevision: revisionAtStart,
    activeMemoryUrls: fresh.activeMemoryUrls,
    activeMemoryCount: fresh.activeMemoryCount,
    activeExcerptCount: fresh.activeExcerptCount
  }
}

/**
 * 读取 SW 侧 B 路互斥书签叶子流（按 bookmarkStructureHash + memoryUrlRevision 缓存）。
 */
export async function getVaultUnionBookmarkStreamCached(
  ownerId?: string
): Promise<VaultUnionBookmarkStreamSnapshot> {
  const resolvedOwnerId = ownerId ?? (await getCurrentOwnerId())
  const epochAtStart = getSessionEpoch()
  const [{ index, structureHash }, summary] = await Promise.all([
    resolveBookmarkVaultIndexForUnion(),
    getActiveMemoryUrlSummaryCached(resolvedOwnerId)
  ])

  const revision = summary.memoryUrlRevision
  if (
    disjointBookmarkCache &&
    disjointBookmarkCache.ownerId === resolvedOwnerId &&
    disjointBookmarkCache.epoch === epochAtStart &&
    disjointBookmarkCache.bookmarkStructureHash === structureHash &&
    disjointBookmarkCache.memoryUrlRevision === revision &&
    isSessionEpochCurrent(disjointBookmarkCache.epoch)
  ) {
    const hit = disjointBookmarkCache
    return {
      ownerId: resolvedOwnerId,
      bookmarkStructureHash: structureHash,
      memoryUrlRevision: revision,
      itemsDesc: hit.itemsDesc,
      getItemsAsc: () => {
        if (!hit.itemsAsc) {
          hit.itemsAsc = [...hit.itemsDesc].reverse()
        }
        return hit.itemsAsc
      },
      activeMemoryCount: summary.activeMemoryCount,
      activeExcerptCount: summary.activeExcerptCount,
      fromCache: true
    }
  }

  const leaves = collectChromeBookmarkLeavesFromIndex(index)
  const itemsDesc = buildSortedDisjointBookmarkItems(leaves, summary.activeMemoryUrls, 'newest')
  const entry: CachedDisjointBookmarkEntry = {
    ownerId: resolvedOwnerId,
    epoch: epochAtStart,
    bookmarkStructureHash: structureHash,
    memoryUrlRevision: revision,
    itemsDesc,
    itemsAsc: null
  }

  if (isSessionEpochCurrent(epochAtStart) && getMemoryUrlRevision() === revision) {
    disjointBookmarkCache = entry
  }

  return {
    ownerId: resolvedOwnerId,
    bookmarkStructureHash: structureHash,
    memoryUrlRevision: revision,
    itemsDesc: entry.itemsDesc,
    getItemsAsc: () => {
      if (!entry.itemsAsc) {
        entry.itemsAsc = [...entry.itemsDesc].reverse()
      }
      return entry.itemsAsc
    },
    activeMemoryCount: summary.activeMemoryCount,
    activeExcerptCount: summary.activeExcerptCount,
    fromCache: false
  }
}

/** 显式清空 SW 侧全部 tab B 路与活跃 URL 缓存（换号/单测用）。 */
export function invalidateVaultUnionBookmarkCache(): void {
  activeSummaryCache = null
  disjointBookmarkCache = null
}
