import { canonicalizeBookmarkDuplicateUrl } from '@/core/memory/derive-memory-duplicate-key'

/** cyrb53 字符串哈希（稳定、非密码学）。 */
export function cyrb53(input: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return 4294967296 * (2097151 & h2) + (h1 >>> 0)
}

function toHex32(value: number): string {
  return (value >>> 0).toString(16).padStart(8, '0')
}

/** 折叠连续空白为单个空格并 trim。 */
export function normalizeImportDedupeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

function normalizeImportSourceUrl(sourceUrl: string | undefined): string {
  const trimmed = sourceUrl?.trim() ?? ''
  if (!trimmed) {
    return ''
  }
  return canonicalizeBookmarkDuplicateUrl(trimmed)
}

/**
 * 导入去重键：规范化正文 + 规范化来源 URL，双路 cyrb53 拼 hex。
 * 同内容不同来源 → 不同键；同来源同内容 → 同键。
 */
export function buildImportDedupeKey(text: string, sourceUrl?: string | undefined): string {
  const normalizedText = normalizeImportDedupeText(text)
  const normalizedUrl = normalizeImportSourceUrl(sourceUrl)
  const textHash = cyrb53(normalizedText, 0)
  const urlHash = cyrb53(normalizedUrl, 1)
  return `${toHex32(textHash)}${toHex32(urlHash)}`
}
