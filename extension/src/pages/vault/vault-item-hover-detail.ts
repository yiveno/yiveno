/**
 * Vault 资产卡悬浮详情：字段组装（摆放/延迟改 CSS interestfor + popover）。
 * 纯逻辑，便于单测；不拦点击（浮层 pointer-events: none）。
 */

import type { BookmarkVaultIndexNode } from '@/core/memory/bookmark-vault-index'
import { extractDomainFromUrl } from '@/core/memory/payload'
import {
  formatVaultSavedAt,
  formatVaultSavedAtTitle
} from '@/infrastructure/i18n/format-vault-saved-at'

/** 悬停多久后出详情卡（避免快速划过闪烁）。 */
export const VAULT_HOVER_DETAIL_SHOW_DELAY_MS = 280

/** 详情卡目标宽。 */
export const VAULT_HOVER_DETAIL_WIDTH_PX = 360

/** 摘录正文展示上限（字面；过长截断 + 省略提示）。 */
export const VAULT_HOVER_EXCERPT_MAX_CHARS = 600

/** 时间行标签 i18n key（存入于 / 收藏于 / 更新于）。 */
export type VaultHoverTimeLabelKey =
  'vault_hover_label_saved_at' | 'vault_hover_label_bookmarked_at' | 'vault_hover_label_updated_at'

/** 悬浮详情只读字段（空字段在 UI 整行隐藏）。 */
export type VaultHoverDetailFields = {
  kind: 'bookmark' | 'text_excerpt'
  /** 内容主文：摘录全文或书签标题 */
  contentText: string | null
  contentTruncated: boolean
  note: string | null
  /** 有框选裁剪时传 memoryItemId，组件异步拉图；无则 null */
  regionPreviewMemoryItemId: string | null
  /** 摘录出处页标题；书签恒 null */
  sourceTitle: string | null
  domain: string | null
  url: string | null
  folderPath: string | null
  primaryTimeLabelKey: Extract<
    VaultHoverTimeLabelKey,
    'vault_hover_label_saved_at' | 'vault_hover_label_bookmarked_at'
  >
  primaryTimeValue: string | null
  /** 绝对时间悬停（与相对主文案配套）。 */
  primaryTimeTitle: string | null
  updatedTimeValue: string | null
  updatedTimeTitle: string | null
}

export type VaultHoverDetailSourceInput = {
  kind: 'bookmark' | 'text_excerpt'
  /** 书签标题 */
  title?: string | null
  /** 摘录正文 */
  excerpt?: string | null
  note?: string | null
  url?: string | null
  domain?: string | null
  /** 摘录出处页标题（仅 text_excerpt 使用） */
  sourceTitle?: string | null
  folderPath?: string | null
  /** 存入 / 收藏 ISO */
  savedAtIso?: string | null
  /** 更新 ISO；与存入不同才展示 */
  updatedAtIso?: string | null
  /**
   * 可查框选裁剪的 memoryItemId。
   * 合成书签 / 无 UUID 的条目传 null。
   */
  regionPreviewMemoryItemId?: string | null
  /** chromeOnly 合成书签：不查框选图 */
  chromeOnly?: boolean
}

/** 截断过长正文；保留截断标志供「全文见详情」提示。 */
export function truncateVaultHoverContent(
  text: string,
  maxChars: number = VAULT_HOVER_EXCERPT_MAX_CHARS
): { text: string; truncated: boolean } {
  const trimmed = text.trim()
  if (!trimmed) {
    return { text: '', truncated: false }
  }
  if (trimmed.length <= maxChars) {
    return { text: trimmed, truncated: false }
  }
  return { text: `${trimmed.slice(0, maxChars).trimEnd()}…`, truncated: true }
}

/** 存入与更新是否视为不同（精确到秒即可；同秒不展示更新行）。 */
export function shouldShowVaultHoverUpdatedAt(
  savedAtIso: string | null | undefined,
  updatedAtIso: string | null | undefined
): boolean {
  const saved = savedAtIso?.trim()
  const updated = updatedAtIso?.trim()
  if (!saved || !updated) {
    return false
  }
  const savedMs = Date.parse(saved)
  const updatedMs = Date.parse(updated)
  if (Number.isNaN(savedMs) || Number.isNaN(updatedMs)) {
    return saved !== updated
  }
  return updatedMs !== savedMs
}

/**
 * Chrome 无标题顶层根（映射后 title 常为 unnamedLabel、parentId 为 null）。
 * 不计入文件夹路径（避免「未命名文件夹 / 书签栏」）。
 */
function isChromeInvisibleBookmarkRoot(
  node: Pick<BookmarkVaultIndexNode, 'parentId' | 'kind' | 'title'>,
  unnamedLabel: string
): boolean {
  if (node.kind !== 'folder' || node.parentId !== null) {
    return false
  }
  const title = node.title.trim()
  return title.length === 0 || title === unnamedLabel
}

/**
 * 由书签索引父链现算文件夹路径（如「书签栏 / Study」）。
 * 从叶子的 parent 向上；跳过 Chrome 无标题顶层根；无名真实文件夹用 unnamedLabel。
 * 跳过根后无真实文件夹祖先 → null（整行隐藏）。
 */
export function resolveBookmarkFolderPath(
  nodeById: ReadonlyMap<string, Pick<BookmarkVaultIndexNode, 'parentId' | 'kind' | 'title'>>,
  bookmarkChromeId: string,
  unnamedLabel: string
): string | null {
  const leaf = nodeById.get(bookmarkChromeId)
  if (!leaf || leaf.kind !== 'bookmark') {
    return null
  }
  const parts: string[] = []
  const seen = new Set<string>()
  let parentId = leaf.parentId
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId)
    const parent = nodeById.get(parentId)
    if (!parent || parent.kind !== 'folder') {
      break
    }
    if (!isChromeInvisibleBookmarkRoot(parent, unnamedLabel)) {
      const title = parent.title.trim() || unnamedLabel
      parts.unshift(title)
    }
    parentId = parent.parentId
  }
  return parts.length > 0 ? parts.join(' / ') : null
}

/**
 * 混排/搜索书签行：优先 payload.chromeBookmarkId；缺失或索引无此节点时，
 * 用 memoryItemId 在索引中对齐到叶子 chromeId；仍无则 null。
 */
export function resolveChromeIdForVaultFolderPath(
  nodeById: ReadonlyMap<string, Pick<BookmarkVaultIndexNode, 'kind' | 'memoryItemId'>>,
  input: {
    chromeBookmarkId?: string | null
    memoryItemId?: string | null
  }
): string | null {
  const fromPayload = input.chromeBookmarkId?.trim() || null
  if (fromPayload && nodeById.has(fromPayload)) {
    return fromPayload
  }
  const memoryItemId = input.memoryItemId?.trim() || null
  if (memoryItemId) {
    for (const [chromeId, node] of nodeById) {
      if (node.kind === 'bookmark' && node.memoryItemId === memoryItemId) {
        return chromeId
      }
    }
  }
  return null
}

function resolveDomain(
  url: string | null | undefined,
  domain: string | null | undefined
): string | null {
  const direct = domain?.trim()
  if (direct) {
    return direct
  }
  const rawUrl = url?.trim()
  if (!rawUrl) {
    return null
  }
  try {
    return extractDomainFromUrl(rawUrl)
  } catch {
    return null
  }
}

/** 组装悬浮详情字段；空字段保持 null（UI 整行不渲染）。 */
export function buildVaultHoverDetailFields(
  input: VaultHoverDetailSourceInput
): VaultHoverDetailFields {
  const kind = input.kind
  let contentText: string | null = null
  let contentTruncated = false
  if (kind === 'text_excerpt') {
    const excerpt = input.excerpt?.trim() || ''
    if (excerpt) {
      const clipped = truncateVaultHoverContent(excerpt)
      contentText = clipped.text
      contentTruncated = clipped.truncated
    }
  } else {
    const title = input.title?.trim() || ''
    contentText = title || null
  }

  const note = input.note?.trim() || null
  const url = input.url?.trim() || null
  const domain = resolveDomain(url, input.domain)
  const folderPath = kind === 'bookmark' ? input.folderPath?.trim() || null : null
  const sourceTitle = kind === 'text_excerpt' ? input.sourceTitle?.trim() || null : null

  const savedAtIso = input.savedAtIso?.trim() || null
  const primaryTimeValue = savedAtIso ? formatVaultSavedAt(savedAtIso) || null : null
  const primaryTimeTitle = savedAtIso ? formatVaultSavedAtTitle(savedAtIso) || null : null
  const primaryTimeLabelKey =
    kind === 'bookmark' ? 'vault_hover_label_bookmarked_at' : 'vault_hover_label_saved_at'

  const showUpdated = shouldShowVaultHoverUpdatedAt(savedAtIso, input.updatedAtIso)
  const updatedIso = showUpdated ? input.updatedAtIso?.trim() || null : null
  const updatedTimeValue = updatedIso ? formatVaultSavedAt(updatedIso) || null : null
  const updatedTimeTitle = updatedIso ? formatVaultSavedAtTitle(updatedIso) || null : null

  const canPreviewRegion =
    kind === 'text_excerpt' &&
    input.chromeOnly !== true &&
    Boolean(input.regionPreviewMemoryItemId?.trim())

  return {
    kind,
    contentText,
    contentTruncated,
    note,
    regionPreviewMemoryItemId: canPreviewRegion
      ? (input.regionPreviewMemoryItemId?.trim() ?? null)
      : null,
    sourceTitle,
    domain,
    url,
    folderPath,
    primaryTimeLabelKey,
    primaryTimeValue,
    primaryTimeTitle,
    updatedTimeValue,
    updatedTimeTitle
  }
}
