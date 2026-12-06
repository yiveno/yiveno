/**
 * 原件可追溯正文：命题 / 记忆锚引用断言用。
 */

import type { MemoryItem } from '@/core/memory/memory-item'

export function memoryItemSourceText(item: MemoryItem): string {
  if (item.type === 'text_excerpt') {
    return (item.payload.selectedText ?? item.clues.textExcerpt ?? '').trim()
  }
  const title = item.clues.title ?? item.payload.title ?? ''
  const summary = item.clues.textExcerpt ?? item.clues.summary ?? ''
  return `${title}\n${summary}`.trim()
}

export function memoryItemTitle(item: MemoryItem): string {
  if (item.type === 'bookmark') {
    return (item.clues.title ?? item.payload.title ?? '').trim()
  }
  return (item.clues.title ?? item.payload.pageTitle ?? '').trim()
}

/** sourceQuote 是否可追溯到原件（大小写不敏感子串；允许空白折叠）。 */
export function isTraceableQuote(sourceText: string, quote: string): boolean {
  const q = quote.trim()
  if (!q) return false
  if (sourceText.includes(q)) return true
  const fold = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()
  return fold(sourceText).includes(fold(q))
}
