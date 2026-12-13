/**
 * Vault / Detail「已提炼」徽标：按 URL 键索引 auto_extract 摘录。
 */

import { normalizePagePreviewUrlKey } from '@/infrastructure/indexeddb/page-preview-types'

export type AutoExtractIndexEntry = {
  id: string
  href: string
}

/** 轻量索引输入（SW LIST_AUTO_EXTRACT_INDEX 出口口径）。 */
export type AutoExtractIndexSource = {
  id: string
  sourceUrl: string
}

/** 从最小条目列表建成 urlKey → auto_extract 详情入口。 */
export function buildAutoExtractUrlIndex(
  entries: readonly AutoExtractIndexSource[],
  detailPageUrl: string
): Map<string, AutoExtractIndexEntry> {
  const map = new Map<string, AutoExtractIndexEntry>()
  for (const entry of entries) {
    const sourceUrl = entry.sourceUrl.trim()
    if (!sourceUrl) {
      continue
    }
    const urlKey = normalizePagePreviewUrlKey(sourceUrl)
    if (!urlKey) {
      continue
    }
    const href = new URL(detailPageUrl)
    href.searchParams.set('id', entry.id)
    href.searchParams.set('type', 'excerpt')
    map.set(urlKey, { id: entry.id, href: href.href })
  }
  return map
}

/** 解析页面/书签 URL 对应的提炼详情；无则 null。 */
export function resolveAutoExtractEntryForUrl(
  index: ReadonlyMap<string, AutoExtractIndexEntry>,
  pageUrl: string | null | undefined
): AutoExtractIndexEntry | null {
  if (!pageUrl) {
    return null
  }
  const urlKey = normalizePagePreviewUrlKey(pageUrl)
  if (!urlKey) {
    return null
  }
  return index.get(urlKey) ?? null
}
