import { buildImportDedupeKey } from '@/core/import/dedupe-key'
import type { ImportCandidate } from '@/core/import/import-candidate'
import { IMPORT_MAX_TEXT_CHARS } from '@/core/import/import-limits'

export type BookmarkHtmlDetectResult = {
  isBookmark: true
  bookmarkCount: number
}

/** 书签 HTML：只识别计数，不产候选。 */
export function detectBookmarkHtml(html: string): BookmarkHtmlDetectResult | null {
  if (/NETSCAPE-Bookmark-file/i.test(html)) {
    const anchors = html.match(/<a\b[^>]*\bhref\s*=/gi) ?? []
    return { isBookmark: true, bookmarkCount: anchors.length }
  }
  const dtBlocks = html.match(/<dt\b[\s\S]*?<a\b[^>]*\bhref\s*=[\s\S]*?\badd_date\s*=/gi) ?? []
  if (dtBlocks.length > 0) {
    return { isBookmark: true, bookmarkCount: dtBlocks.length }
  }
  return null
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
}

function stripHtmlBlocks(html: string, tag: 'script' | 'style'): string {
  const re = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi')
  return html.replace(re, ' ')
}

function extractTagContent(html: string, tag: string): string | undefined {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i')
  const m = html.match(re)
  if (!m?.[1]) {
    return undefined
  }
  return decodeHtmlEntities(
    m[1]
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

function extractLinkRel(html: string, rel: string): string | undefined {
  const re = new RegExp(`<link[^>]+rel=["']${rel}["'][^>]+href=["']([^"']+)["']`, 'i')
  const m = html.match(re)
  if (m?.[1]) {
    return m[1].trim()
  }
  const re2 = new RegExp(`<link[^>]+href=["']([^"']+)["'][^>]+rel=["']${rel}["']`, 'i')
  const m2 = html.match(re2)
  return m2?.[1]?.trim()
}

function extractMetaProperty(html: string, prop: string): string | undefined {
  const re = new RegExp(`<meta[^>]+property=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i')
  const m = html.match(re)
  if (m?.[1]) {
    return m[1].trim()
  }
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']${prop}["']`, 'i')
  const m2 = html.match(re2)
  return m2?.[1]?.trim()
}

function extractBodyText(html: string): string {
  let work = stripHtmlBlocks(html, 'script')
  work = stripHtmlBlocks(work, 'style')
  const bodyMatch = work.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)
  const scope = bodyMatch?.[1] ?? work
  const text = scope.replace(/<[^>]+>/g, ' ')
  return decodeHtmlEntities(text).replace(/\s+/g, ' ').trim()
}

/** 通用 HTML → 单条候选。 */
export function parseGenericHtmlImport(html: string, originPath: string): ImportCandidate | null {
  const bookmark = detectBookmarkHtml(html)
  if (bookmark) {
    return null
  }
  const title = extractTagContent(html, 'title')
  const sourceUrl = extractLinkRel(html, 'canonical') ?? extractMetaProperty(html, 'og:url')
  const text = extractBodyText(html)
  if (!text || text.length >= IMPORT_MAX_TEXT_CHARS) {
    return null
  }
  return {
    ...(title ? { title } : {}),
    text,
    ...(sourceUrl ? { sourceUrl } : {}),
    tags: [],
    originPath,
    dedupeKey: buildImportDedupeKey(text, sourceUrl)
  }
}
