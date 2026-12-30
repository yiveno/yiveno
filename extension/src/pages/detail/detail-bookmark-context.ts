import type { BookmarkVaultIndex, BookmarkVaultIndexNode } from '@/core/memory/bookmark-vault-index'
import { normalizeBookmarkSyncUrl } from '@/core/memory/bookmark-vault-tree'
import type {
  BookmarkMemoryItem,
  MemoryItem,
  TextExcerptMemoryItem
} from '@/core/memory/memory-item'
import { buildVaultBookmarkDetailHref } from '@/pages/vault/vault-bookmark-detail-href'

/** 书签详情「同站其他收藏」展示项。 */
export interface SameSiteBookmarkEntry {
  id: string
  title: string
  savedAt: string
  href: string
}

/** 书签详情正文摘要解析结果。 */
export interface BookmarkSummaryDisplay {
  text: string
  source: 'bookmark' | 'auto_extract'
}

/** 同站收藏默认最多展示条数，避免附栏无限拉长。 */
export const DETAIL_SAME_SITE_BOOKMARK_LIMIT = 5

/** 归一化域名（去前导 www. 与大小写），用于同站归集。 */
export function normalizeBookmarkHost(domain: string): string {
  return domain
    .trim()
    .toLowerCase()
    .replace(/^www\./, '')
}

/**
 * 从金库书签扁平索引解析当前书签的来源文件夹路径（从顶层目录到直接父目录）。
 * 匹配优先级：memoryItemId → chromeBookmarkId → 归一化 URL。找不到或无父文件夹返回空数组。
 */
export function resolveBookmarkFolderPath(
  index: BookmarkVaultIndex,
  target: {
    id: string
    chromeBookmarkId?: string | undefined
    url: string
  }
): string[] {
  const byChromeId = new Map<string, BookmarkVaultIndexNode>()
  let matched: BookmarkVaultIndexNode | null = null
  const normalizedTargetUrl = normalizeBookmarkSyncUrl(target.url)

  for (const node of index.nodes) {
    byChromeId.set(node.chromeId, node)
    if (node.kind !== 'bookmark') {
      continue
    }
    if (node.memoryItemId && node.memoryItemId === target.id) {
      matched = node
    } else if (!matched && target.chromeBookmarkId && node.chromeId === target.chromeBookmarkId) {
      matched = node
    } else if (!matched && node.url && normalizeBookmarkSyncUrl(node.url) === normalizedTargetUrl) {
      matched = node
    }
  }

  if (!matched) {
    return []
  }

  const segments: string[] = []
  const visited = new Set<string>()
  const visibleRootIds = new Set(index.rootIds)
  let cursorParentId = matched.parentId
  while (cursorParentId && !visited.has(cursorParentId)) {
    visited.add(cursorParentId)
    const parent = byChromeId.get(cursorParentId)
    if (!parent) {
      break
    }
    if (parent.kind === 'folder') {
      const name = parent.title.trim()
      if (name) {
        segments.push(name)
      }
    }
    // Chrome 无标题虚拟根节点（id=0）的子目录已上提为 rootIds，到达可见根即停止，不拼接「未命名文件夹」
    if (visibleRootIds.has(parent.chromeId)) {
      break
    }
    cursorParentId = parent.parentId
  }

  return segments.reverse()
}

/**
 * 从已入库书签中筛选同站其他收藏（排除当前条目，按收藏时间倒序，最多取 limit 条）。
 */
export function selectSameSiteBookmarks(
  items: readonly MemoryItem[],
  current: BookmarkMemoryItem,
  detailPageUrl: string,
  limit = DETAIL_SAME_SITE_BOOKMARK_LIMIT
): SameSiteBookmarkEntry[] {
  const currentHost = normalizeBookmarkHost(current.payload.domain)
  if (!currentHost || limit <= 0) {
    return []
  }

  const candidates: Array<{ item: BookmarkMemoryItem; savedAt: string; ts: number }> = []
  for (const item of items) {
    if (item.type !== 'bookmark' || item.id === current.id || item.deletedAt) {
      continue
    }
    if (normalizeBookmarkHost(item.payload.domain) !== currentHost) {
      continue
    }
    const savedAt = item.payload.chromeCreatedAt?.trim() || item.createdAt
    const parsedTs = Date.parse(savedAt)
    candidates.push({
      item,
      savedAt,
      ts: Number.isNaN(parsedTs) ? 0 : parsedTs
    })
  }

  candidates.sort((a, b) => b.ts - a.ts)

  return candidates.slice(0, limit).map(({ item, savedAt }) => ({
    id: item.id,
    title: item.payload.title.trim() || item.payload.url,
    savedAt,
    href: buildVaultBookmarkDetailHref(detailPageUrl, item.id)
  }))
}

/**
 * 解析书签正文摘要：优先读 `bookmark.clues.summary`，其次回退同 URL 自动提炼摘录。
 */
export function resolveBookmarkSummaryDisplay(
  bookmark: BookmarkMemoryItem,
  autoExtractItem?: TextExcerptMemoryItem | null
): BookmarkSummaryDisplay | null {
  const ownSummary = bookmark.clues.summary?.trim()
  if (ownSummary) {
    return { text: ownSummary, source: 'bookmark' }
  }
  const extractSummary =
    autoExtractItem?.clues.summary?.trim() || autoExtractItem?.payload.selectedText.trim()
  if (extractSummary) {
    return { text: extractSummary, source: 'auto_extract' }
  }
  return null
}

/**
 * 格式化书签展示用精简 URL（去掉协议与孤立尾斜杠，保留域名与路径）。
 */
export function formatBookmarkDisplayUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim()
  if (!trimmed) {
    return ''
  }
  try {
    const parsed = new URL(trimmed)
    const path = parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, '')
    return `${parsed.host}${path}`
  } catch {
    return trimmed.replace(/^https?:\/\//i, '').replace(/\/+$/, '')
  }
}
