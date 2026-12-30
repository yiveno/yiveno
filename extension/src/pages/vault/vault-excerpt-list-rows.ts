import { resolveMemoryItemSavedAtIso } from '@/core/memory/memory-item-saved-at'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { MemoryItemNoteSummary } from '@/core/memory/note-entry'
import type { SupportedMemoryItemType } from '@/core/memory/memory-item-type'
import { isVaultSyntheticBookmarkItem } from '@/core/memory/vault-asset-union'
import {
  resolveTextExcerptSource,
  type TextExcerptCaptureKind
} from '@/core/memory/text-excerpt-source'
import { getMemoryItemDisplay } from '@/core/recall/recall-result'
import {
  formatVaultSavedAt,
  formatVaultSavedAtTitle
} from '@/infrastructure/i18n/format-vault-saved-at'
import { t } from '@/infrastructure/i18n/t'
import { resolveVaultExcerptListRowHref } from '@/pages/vault/vault-bookmark-detail-href'

/** 金库资产流虚拟行（摘录 / 书签平铺；展示字段预计算）。 */
export interface ExcerptVaultListRow {
  id: string
  /** 条目类型（混排流用卡片标记区分）。 */
  kind: SupportedMemoryItemType
  title: string
  subtitle: string
  excerpt: string | null
  note: string | null
  /** 最新一条存活批注原话（不派生标题；无批注为 null）。 */
  latestNote?: string | null | undefined
  /** 存活批注总数（0 表示无批注）。 */
  noteCount?: number | undefined
  href: string
  savedAt: string
  savedAtLabel: string
  /** 绝对时间（悬停 title；与相对主文案配套）。 */
  savedAtTitle: string
  /** 最近更新 ISO（悬浮详情「更新于」；与 savedAt 不同才展示）。 */
  updatedAt: string
  sourceUrl?: string
  /** 域名（卡片 footer / 悬浮详情来源组）。 */
  domain?: string
  /** 非 URL 来源说明（footer / 悬浮详情）。 */
  sourceLabel?: string
  /** 摘录录入方式（页脚纯 icon；书签无）。 */
  captureKind?: TextExcerptCaptureKind
  /** 摘录出处页标题（悬浮详情；书签无）。 */
  pageTitle?: string
  /** Chrome 书签节点 id（文件夹路径现算；合成书签亦有）。 */
  chromeBookmarkId?: string
  /** 是否为打开页自动提炼摘要（自身不再叠「已提炼」徽标）。 */
  isAutoExtract?: boolean
  /**
   * 仅书签树呈现、未入 Memory（合成项）：可打开链接，不可删/改附注/导出。
   */
  chromeOnly?: boolean
  /** Memory 所有者（预览 bkog / 云同步）；合成项无。 */
  ownerId?: string
}

/** 从 MemoryItem 构建金库资产列表行（摘录 / 书签 / 树合成书签均可）。 */
export function buildExcerptVaultListRows(
  items: readonly MemoryItem[],
  noteSummaries?: Readonly<Record<string, MemoryItemNoteSummary>>
): ExcerptVaultListRow[] {
  const detailPageUrl = chrome.runtime.getURL('detail.html')
  return items.map(item => {
    const display = getMemoryItemDisplay(item, t)
    const savedAt = resolveMemoryItemSavedAtIso(item)
    const isAutoExtract =
      item.type === 'text_excerpt' && item.payload.origin === 'auto_extract' ? true : undefined
    const chromeOnly = isVaultSyntheticBookmarkItem(item) ? true : undefined
    const excerptSource = item.type === 'text_excerpt' ? resolveTextExcerptSource(item) : undefined
    const sourceUrl =
      item.type === 'text_excerpt'
        ? excerptSource?.sourceUrl
        : item.type === 'bookmark'
          ? item.payload.url
          : undefined
    const domain =
      item.type === 'text_excerpt'
        ? excerptSource?.domain
        : item.type === 'bookmark'
          ? item.payload.domain
          : undefined
    const sourceLabel = item.type === 'text_excerpt' ? excerptSource?.sourceLabel : undefined
    const captureKind = item.type === 'text_excerpt' ? excerptSource?.kind : undefined
    const pageTitle =
      item.type === 'text_excerpt' ? item.payload.pageTitle.trim() || undefined : undefined
    const chromeBookmarkId =
      item.type === 'bookmark' ? item.payload.chromeBookmarkId?.trim() || undefined : undefined
    const summary = item.type === 'text_excerpt' ? noteSummaries?.[item.id] : undefined
    const fallbackNote = item.clues.note?.trim() || null
    const latestNote =
      summary && summary.latestBody.trim().length > 0 ? summary.latestBody.trim() : fallbackNote
    const noteCount = summary && summary.count > 0 ? summary.count : latestNote ? 1 : 0
    return {
      id: item.id,
      kind: item.type,
      title: display.title,
      subtitle: display.subtitle,
      excerpt: display.excerpt ?? null,
      note: latestNote,
      latestNote,
      noteCount,
      // Vault 平铺专用：入库书签进详情；Recall 仍走 getMemoryItemOpenHref
      href: resolveVaultExcerptListRowHref(item, detailPageUrl),
      savedAt,
      savedAtLabel: formatVaultSavedAt(savedAt),
      savedAtTitle: formatVaultSavedAtTitle(savedAt),
      updatedAt: item.updatedAt,
      ...(sourceUrl ? { sourceUrl } : {}),
      ...(domain ? { domain } : {}),
      ...(sourceLabel ? { sourceLabel } : {}),
      ...(captureKind ? { captureKind } : {}),
      ...(pageTitle ? { pageTitle } : {}),
      ...(chromeBookmarkId ? { chromeBookmarkId } : {}),
      ...(isAutoExtract ? { isAutoExtract: true } : {}),
      ...(chromeOnly ? { chromeOnly: true } : {}),
      ...(!chromeOnly ? { ownerId: item.ownerId } : {})
    }
  })
}

/** 书签索引中可 detail export 的 memoryItemId 列表（加载时算一次）。 */
export function collectBookmarkExportableMemoryIds(
  nodes: ReadonlyArray<{ kind: string; memoryItemId?: string }>
): string[] {
  const ids: string[] = []
  for (const node of nodes) {
    if (node.kind === 'bookmark' && node.memoryItemId) {
      ids.push(node.memoryItemId)
    }
  }
  return ids
}
