/**
 * RESOLVE_CLUE_URL_DISPLAY：为 composer URL 芯片解析展示标题。
 * 优先级：本机 Memory 标题 → 已打开 tab 标题 → none（UI 回退缩短 host/path）。
 * 不联网抓页；库标题 Map 按 owner 缓存在 SW 生命周期内。
 */

import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import {
  clearClueUrlVaultTitleCache,
  getClueUrlVaultTitleCache,
  setClueUrlVaultTitleCache
} from '@/infrastructure/memory/clue-url-vault-title-cache'
import { flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'
import { clueUrlLookupKey } from '@/core/recall/clue-url-display'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  parseResolveClueUrlDisplayPayload,
  type ClueUrlDisplaySource,
  type ResolveClueUrlDisplayEntry,
  type ResolveClueUrlDisplayResponse
} from '@/core/messaging/recall-messages'

/** 清空 SW 级库标题缓存（退出 / 换号 / 测试）。 */
export function clearClueUrlDisplayVaultCache(): void {
  clearClueUrlVaultTitleCache()
}

/** @deprecated 用 clearClueUrlDisplayVaultCache。 */
export function clearClueUrlDisplayVaultCacheForTests(): void {
  clearClueUrlDisplayVaultCache()
}

function titleFromMemoryItem(item: MemoryItem): string | null {
  if (item.type === 'bookmark') {
    const title = item.payload.title?.trim()
    return title || null
  }
  if (item.type === 'text_excerpt') {
    const pageTitle = item.payload.pageTitle?.trim()
    if (pageTitle) {
      return pageTitle
    }
    const excerpt = item.payload.selectedText?.trim()
    if (!excerpt) {
      return null
    }
    const firstLine = excerpt.split(/\n/)[0]?.trim() ?? ''
    return firstLine || null
  }
  return null
}

function urlFromMemoryItem(item: MemoryItem): string | null {
  if (item.type === 'bookmark') {
    return item.payload.url?.trim() || null
  }
  if (item.type === 'text_excerpt') {
    return item.payload.sourceUrl?.trim() || null
  }
  return null
}

async function ensureVaultTitleCache(): Promise<Map<string, string>> {
  const ownerId = await getCurrentOwnerId()
  const cached = getClueUrlVaultTitleCache(ownerId)
  if (cached) {
    return cached
  }

  const items = await memoryItemRepository.listAllByOwnerId(ownerId, { includeDeleted: false })
  const map = new Map<string, string>()
  for (const item of items) {
    const url = urlFromMemoryItem(item)
    const title = titleFromMemoryItem(item)
    if (!url || !title) {
      continue
    }
    const key = clueUrlLookupKey(url)
    // 先写入的保留（list 无强序保证；同 key 多条时用已有即可）
    if (!map.has(key)) {
      map.set(key, title)
    }
  }
  setClueUrlVaultTitleCache(ownerId, map)
  logger.info('Recall', 'URL 芯片库标题缓存已建', { ownerId, size: map.size })
  return map
}

async function titleFromOpenTabs(lookupKey: string): Promise<string | null> {
  try {
    const tabs = await chrome.tabs.query({})
    for (const tab of tabs) {
      const tabUrl = tab.url?.trim()
      const tabTitle = tab.title?.trim()
      if (!tabUrl || !tabTitle) {
        continue
      }
      if (!/^https?:\/\//i.test(tabUrl)) {
        continue
      }
      if (clueUrlLookupKey(tabUrl) === lookupKey) {
        return tabTitle
      }
    }
  } catch (error) {
    logger.warn('Recall', 'URL 芯片读 tabs 失败', { error })
  }
  return null
}

/**
 * 解析一批 URL 的展示标题（库优先，其次 tab）。
 */
export async function handleResolveClueUrlDisplay(
  payload: unknown
): Promise<ResolveClueUrlDisplayResponse> {
  const startedAt = flowStart('Recall', '解析 URL 芯片标题')
  try {
    const input = parseResolveClueUrlDisplayPayload(payload)
    const vaultMap = await ensureVaultTitleCache()
    const entries: ResolveClueUrlDisplayEntry[] = []

    for (const url of input.urls) {
      const key = clueUrlLookupKey(url)
      const vaultTitle = vaultMap.get(key)?.trim() || null
      if (vaultTitle) {
        entries.push({ url, title: vaultTitle, source: 'vault' satisfies ClueUrlDisplaySource })
        continue
      }
      const tabTitle = await titleFromOpenTabs(key)
      if (tabTitle) {
        entries.push({ url, title: tabTitle, source: 'tab' })
        continue
      }
      entries.push({ url, title: null, source: 'none' })
    }

    flowOk('Recall', '解析 URL 芯片标题', startedAt, {
      count: entries.length,
      vaultHits: entries.filter(e => e.source === 'vault').length,
      tabHits: entries.filter(e => e.source === 'tab').length
    })
    return { ok: true, entries }
  } catch (error) {
    logger.error('Recall', 'RESOLVE_CLUE_URL_DISPLAY 失败', { error })
    return {
      ok: false,
      errorCode: 'RECALL_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}
