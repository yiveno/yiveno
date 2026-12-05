/**
 * RAG 臂文档拼块：仅原件字段（标题/正文/URL/保存时间）。
 */

import type { MemoryItem } from '@/core/memory/memory-item'

export function ragDocumentText(item: MemoryItem): string {
  const title =
    item.type === 'bookmark'
      ? (item.clues.title ?? item.payload.title ?? '')
      : (item.clues.title ?? item.payload.pageTitle ?? '')
  const body =
    item.type === 'text_excerpt'
      ? (item.clues.textExcerpt ?? item.payload.selectedText ?? '')
      : (item.clues.textExcerpt ?? item.clues.summary ?? '')
  const url = item.clues.sourceUrl ?? (item.type === 'bookmark' ? item.payload.url : '') ?? ''
  const savedAt = item.createdAt ?? ''
  return [`Title: ${title}`, `Body: ${body}`, `URL: ${url}`, `SavedAt: ${savedAt}`]
    .join('\n')
    .trim()
}

export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i]!
    const y = b[i]!
    dot += x * y
    na += x * x
    nb += y * y
  }
  if (na === 0 || nb === 0) return 0
  return dot / (Math.sqrt(na) * Math.sqrt(nb))
}
