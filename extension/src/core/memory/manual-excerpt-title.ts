/**
 * 手动摘录标题：待生成判定与 wantTitle 门控（纯函数）。
 * 划词摘录 / 书签不参与标题生成。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import type { MemoryTitleSource } from '@/core/memory/clues'

/** 是否为 Vault 手动录入摘录。 */
export function isManualTextExcerpt(item: MemoryItem): boolean {
  return item.type === 'text_excerpt' && item.clues.captureEntry === 'manual'
}

/**
 * 标题是否仍待异步生成。
 * 旧数据缺省 titleSource：仅手动摘录按 derived 理解。
 */
export function isManualExcerptTitlePending(item: MemoryItem): boolean {
  if (!isManualTextExcerpt(item)) {
    return false
  }
  const source = item.clues.titleSource
  return source === undefined || source === 'derived'
}

/** 是否应在 enrichment 请求里带 wantTitle。 */
export function shouldWantEnrichmentTitle(item: MemoryItem): boolean {
  return isManualExcerptTitlePending(item)
}

/** 展示面是否把 clues.title 当正式标题（Vault / Recall 卡）。 */
export function isFormalExcerptTitleSource(titleSource: MemoryTitleSource | undefined): boolean {
  return titleSource === 'llm' || titleSource === 'user'
}
