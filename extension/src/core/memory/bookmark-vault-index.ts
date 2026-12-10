/**
 * 金库书签扁平索引（只读视图模型）。
 * 供虚拟列表、SW 缓存 diff、markRaw 消费；避免嵌套树 deep reactive。
 */

import type {
  ChromeBookmarkTreeInput,
  MapChromeBookmarkTreeOptions
} from '@/core/memory/bookmark-vault-tree'
import { normalizeBookmarkSyncUrl } from '@/core/memory/bookmark-vault-tree'

/** 扁平索引版本号（协议变更时递增）。 */
export const BOOKMARK_VAULT_INDEX_VERSION = 2 as const

export interface BookmarkVaultIndexNode {
  chromeId: string
  parentId: string | null
  /** folder：目录；bookmark：http(s) 叶子 */
  kind: 'folder' | 'bookmark'
  title: string
  url?: string
  memoryItemId?: string
  hasNote: boolean
  note?: string
  /** 保存/创建时刻 ISO（书签 chromeCreatedAt 或 Chrome dateAdded） */
  savedAt?: string
  /** 仅 folder：有序子节点 chromeId */
  childIds: string[]
}

export interface BookmarkVaultIndex {
  version: typeof BOOKMARK_VAULT_INDEX_VERSION
  nodes: BookmarkVaultIndexNode[]
  rootIds: string[]
  bookmarkCount: number
}

/** 虚拟列表可见行（由 index + 展开集投影）。 */
export interface BookmarkVaultVisibleRow {
  kind: 'folder' | 'bookmark'
  chromeId: string
  depth: number
  title: string
  url?: string
  memoryItemId?: string
  hasNote: boolean
  note?: string
  savedAt?: string
  /** 仅 folder */
  expanded?: boolean
}

/**
 * 书签/摘录卡片虚拟行内容高（统一；附注全文下沉悬浮卡，行高不再按 hasNote 分支）。
 * 主标识单行（nowrap + ellipsis）后按 token 重算：
 *   卡片开销 26（padding --space-sm×2=24 + border 2）
 *   + 单行标题 14×1.4=19.6 + 卡内 gap 8 + 页脚 12×1.4=16.8
 *   = 70.4 → 71。
 * 单行省略见 `vault-item-card-content.css`；悬浮操作层贴齐首行见 AppVaultItemCard。
 */
export const BOOKMARK_VAULT_ROW_HEIGHT = 71
/** 文件夹行内容高（树节点，非卡片） */
export const BOOKMARK_VAULT_FOLDER_ROW_HEIGHT = 32
/**
 * 书签行间距（px）；与 `VAULT_LIST_ROW_GAP_PX` / `--space-xs` 一致。
 * 虚拟列表 stride = getBookmarkVaultRowHeight + 本值。
 */
export const BOOKMARK_VAULT_ROW_GAP_PX = 8

function isHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function resolveMemoryItemId(
  chromeId: string,
  url: string,
  memoryIdByChromeBookmarkId: ReadonlyMap<string, string>,
  memoryIdByUrl: ReadonlyMap<string, string> | undefined
): string | undefined {
  const byId = memoryIdByChromeBookmarkId.get(chromeId)
  if (byId) {
    return byId
  }
  return memoryIdByUrl?.get(normalizeBookmarkSyncUrl(url))
}

interface MapIndexContext {
  nodes: Map<string, BookmarkVaultIndexNode>
  bookmarkCount: number
  memoryIdByChromeBookmarkId: ReadonlyMap<string, string>
  options: MapChromeBookmarkTreeOptions
}

function resolveBookmarkSavedAt(
  memoryItemId: string | undefined,
  dateAdded: number | undefined,
  savedAtByMemoryId: ReadonlyMap<string, string> | undefined
): string | undefined {
  if (memoryItemId) {
    const fromMemory = savedAtByMemoryId?.get(memoryItemId)
    if (fromMemory) {
      return fromMemory
    }
  }
  if (typeof dateAdded === 'number' && !Number.isNaN(dateAdded)) {
    return new Date(dateAdded).toISOString()
  }
  return undefined
}

function mapChromeNodeToIndex(
  node: ChromeBookmarkTreeInput,
  parentId: string | null,
  ctx: MapIndexContext
): BookmarkVaultIndexNode | null {
  const url = node.url?.trim()
  if (url) {
    if (!isHttpUrl(url)) {
      return null
    }
    if (ctx.options.tombstonedChromeBookmarkIds?.has(node.id)) {
      return null
    }
    const memoryItemId = resolveMemoryItemId(
      node.id,
      url,
      ctx.memoryIdByChromeBookmarkId,
      ctx.options.memoryIdByUrl
    )
    const note = memoryItemId ? ctx.options.noteByMemoryId?.get(memoryItemId)?.trim() : undefined
    const savedAt = resolveBookmarkSavedAt(
      memoryItemId,
      node.dateAdded,
      ctx.options.savedAtByMemoryId
    )
    const bookmark: BookmarkVaultIndexNode = {
      chromeId: node.id,
      parentId,
      kind: 'bookmark',
      title: node.title?.trim() || url,
      url,
      childIds: [],
      hasNote: Boolean(note),
      ...(memoryItemId ? { memoryItemId } : {}),
      ...(note ? { note } : {}),
      ...(savedAt ? { savedAt } : {})
    }
    ctx.nodes.set(node.id, bookmark)
    ctx.bookmarkCount += 1
    return bookmark
  }

  const childIds: string[] = []
  for (const child of node.children ?? []) {
    const mapped = mapChromeNodeToIndex(child, node.id, ctx)
    if (mapped) {
      childIds.push(mapped.chromeId)
    }
  }

  const folder: BookmarkVaultIndexNode = {
    chromeId: node.id,
    parentId,
    kind: 'folder',
    title: node.title?.trim() || ctx.options.unnamedFolderTitle,
    childIds,
    hasNote: false
  }
  ctx.nodes.set(node.id, folder)
  return folder
}

/**
 * 将 Chrome 书签树映射为扁平索引。
 * 根节点无标题且有子级时，与嵌套 forest 一致：上提子级为 rootIds。
 */
export function mapChromeBookmarkTreeToVaultIndex(
  roots: ChromeBookmarkTreeInput[],
  memoryIdByChromeBookmarkId: ReadonlyMap<string, string>,
  options: MapChromeBookmarkTreeOptions
): BookmarkVaultIndex {
  const ctx: MapIndexContext = {
    nodes: new Map(),
    bookmarkCount: 0,
    memoryIdByChromeBookmarkId,
    options
  }
  const rootIds: string[] = []

  for (const root of roots) {
    const mapped = mapChromeNodeToIndex(root, null, ctx)
    if (!mapped) {
      continue
    }
    if (mapped.kind === 'folder' && !root.title?.trim() && mapped.childIds.length > 0) {
      rootIds.push(...mapped.childIds)
      continue
    }
    rootIds.push(mapped.chromeId)
  }

  return {
    version: BOOKMARK_VAULT_INDEX_VERSION,
    nodes: Array.from(ctx.nodes.values()),
    rootIds,
    bookmarkCount: ctx.bookmarkCount
  }
}

/** chromeId → 节点；UI 侧对 markRaw index 构建一次。 */
export function buildBookmarkVaultNodeMap(
  index: BookmarkVaultIndex
): Map<string, BookmarkVaultIndexNode> {
  return new Map(index.nodes.map(node => [node.chromeId, node]))
}

/** 结构 + 对齐 + 附注指纹；供 SW/UI 条件刷新。 */
export function computeBookmarkVaultStructureHash(index: BookmarkVaultIndex): string {
  let hash = 5381
  const sorted = [...index.nodes].sort((a, b) => a.chromeId.localeCompare(b.chromeId))
  for (const node of sorted) {
    const part = [
      node.chromeId,
      node.parentId ?? '',
      node.kind,
      node.title,
      node.url ?? '',
      node.childIds.join(','),
      node.memoryItemId ?? '',
      node.hasNote ? '1' : '0',
      node.note ?? '',
      node.savedAt ?? ''
    ].join('|')
    for (let i = 0; i < part.length; i += 1) {
      hash = (hash * 33) ^ part.charCodeAt(i)
    }
  }
  return (hash >>> 0).toString(36)
}

export function resolveBookmarkFolderExpanded(
  expandedFolderIds: ReadonlySet<string> | null,
  chromeId: string,
  depth: number,
  /** null 状态下 depth < defaultExpandDepth 的文件夹默认展开（1 = 仅顶层）。 */
  defaultExpandDepth = 1
): boolean {
  if (expandedFolderIds === null) {
    return depth < defaultExpandDepth
  }
  return expandedFolderIds.has(chromeId)
}

/**
 * 将扁平索引投影为可见行（仅遍历已展开分支）。
 * @param nodeById 由 buildBookmarkVaultNodeMap 构建
 */
export function flattenBookmarkVaultVisibleRows(
  index: BookmarkVaultIndex,
  nodeById: ReadonlyMap<string, BookmarkVaultIndexNode>,
  expandedFolderIds: ReadonlySet<string> | null,
  options: { defaultExpandDepth?: number } = {}
): BookmarkVaultVisibleRow[] {
  const defaultExpandDepth = options.defaultExpandDepth ?? 1
  const rows: BookmarkVaultVisibleRow[] = []

  function walk(ids: readonly string[], depth: number): void {
    for (const id of ids) {
      const node = nodeById.get(id)
      if (!node) {
        continue
      }
      if (node.kind === 'folder') {
        const expanded = resolveBookmarkFolderExpanded(
          expandedFolderIds,
          id,
          depth,
          defaultExpandDepth
        )
        rows.push({
          kind: 'folder',
          chromeId: id,
          depth,
          title: node.title,
          hasNote: false,
          expanded
        })
        if (expanded) {
          walk(node.childIds, depth + 1)
        }
        continue
      }

      rows.push({
        kind: 'bookmark',
        chromeId: id,
        depth,
        title: node.title,
        hasNote: node.hasNote,
        ...(node.url !== undefined ? { url: node.url } : {}),
        ...(node.memoryItemId ? { memoryItemId: node.memoryItemId } : {}),
        ...(node.note ? { note: node.note } : {}),
        ...(node.savedAt ? { savedAt: node.savedAt } : {})
      })
    }
  }

  walk(index.rootIds, 0)
  return rows
}

/** 虚拟列表行高：文件夹紧凑行；书签一律基础卡片高（不含行间距）。 */
export function getBookmarkVaultRowHeight(row: BookmarkVaultVisibleRow): number {
  if (row.kind === 'folder') {
    return BOOKMARK_VAULT_FOLDER_ROW_HEIGHT
  }
  return BOOKMARK_VAULT_ROW_HEIGHT
}

/** 虚拟列表 stride（内容高 + 行间距，与摘录列表 `gap: --space-xs` 对齐）。 */
export function getBookmarkVaultRowStride(row: BookmarkVaultVisibleRow): number {
  return getBookmarkVaultRowHeight(row) + BOOKMARK_VAULT_ROW_GAP_PX
}

/** 单点更新附注，避免全树重建。 */
export function patchBookmarkNoteInIndex(
  index: BookmarkVaultIndex,
  memoryItemId: string,
  note: string | null
): BookmarkVaultIndex {
  const trimmed = note?.trim() || null
  let changed = false
  const nodes = index.nodes.map(node => {
    if (node.memoryItemId !== memoryItemId) {
      return node
    }
    changed = true
    const next: BookmarkVaultIndexNode = {
      ...node,
      hasNote: Boolean(trimmed)
    }
    if (trimmed) {
      next.note = trimmed
    } else {
      delete next.note
    }
    return next
  })
  if (!changed) {
    return index
  }
  return { ...index, nodes }
}

/** 从 index 收集默认展开的顶层文件夹 id。 */
export function collectDefaultExpandedFolderIdsFromIndex(
  index: BookmarkVaultIndex,
  nodeById: ReadonlyMap<string, BookmarkVaultIndexNode>
): Set<string> {
  const ids = new Set<string>()
  for (const rootId of index.rootIds) {
    const node = nodeById.get(rootId)
    if (node?.kind === 'folder') {
      ids.add(rootId)
    }
  }
  return ids
}

/** 收集索引内全部文件夹 chromeId（一键全部展开用）。 */
export function collectAllFolderIdsFromIndex(index: BookmarkVaultIndex): Set<string> {
  const ids = new Set<string>()
  for (const node of index.nodes) {
    if (node.kind === 'folder') {
      ids.add(node.chromeId)
    }
  }
  return ids
}

/**
 * 当前展开集是否已含全部文件夹。
 * `null` = 默认仅顶层：若存在更深文件夹则未全开。
 */
export function isBookmarkVaultTreeFullyExpanded(
  expandedFolderIds: ReadonlySet<string> | null,
  allFolderIds: ReadonlySet<string>,
  defaultExpandedFolderIds: ReadonlySet<string>
): boolean {
  if (allFolderIds.size === 0) {
    return true
  }
  const effective = expandedFolderIds ?? defaultExpandedFolderIds
  if (effective.size < allFolderIds.size) {
    return false
  }
  for (const id of allFolderIds) {
    if (!effective.has(id)) {
      return false
    }
  }
  return true
}

/**
 * 当前是否全部收起。
 * `null` = 默认顶层展开 → 未全收。
 */
export function isBookmarkVaultTreeFullyCollapsed(
  expandedFolderIds: ReadonlySet<string> | null,
  allFolderIds: ReadonlySet<string>
): boolean {
  if (allFolderIds.size === 0) {
    return true
  }
  if (expandedFolderIds === null) {
    return false
  }
  return expandedFolderIds.size === 0
}
