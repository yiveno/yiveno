/**
 * 书签附注 url_key 归一（ADR-033 批 C）。
 * 规则：去 hash、host 小写、去默认端口、query 原样保留。
 * 非法 URL：不崩溃；每条非法原文独占一键，禁止静默合并。
 */

/** 非法 URL 键前缀；合法归一结果永不以此外缀开头。 */
export const BOOKMARK_NOTE_INVALID_URL_KEY_PREFIX = '!yiveno-invalid:' as const

export type BookmarkNoteUrlKeyResult = {
  /** 同步 / 主键用归一键 */
  urlKey: string
  /** 上传 / 展示用 URL（合法为去 hash 后的 href；非法为原文 trim） */
  url: string
  /** false = 非法串走独立键 */
  valid: boolean
}

/**
 * 归一书签附注 URL 键。
 * 合法：去 hash、hostname 小写、默认端口由 URL API 省略、query 保留。
 * 非法：`!yiveno-invalid:` + 原文 trim，保证不同非法串不共享键。
 */
export function normalizeBookmarkNoteUrlKey(raw: string): BookmarkNoteUrlKeyResult {
  const trimmed = raw.trim()
  if (!trimmed) {
    return {
      urlKey: `${BOOKMARK_NOTE_INVALID_URL_KEY_PREFIX}`,
      url: '',
      valid: false
    }
  }

  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        urlKey: `${BOOKMARK_NOTE_INVALID_URL_KEY_PREFIX}${trimmed}`,
        url: trimmed,
        valid: false
      }
    }
    parsed.hash = ''
    parsed.hostname = parsed.hostname.toLowerCase()
    // URL API 对默认端口（80/443）会省略；显式非默认端口保留
    const url = parsed.toString()
    return { urlKey: url, url, valid: true }
  } catch {
    return {
      urlKey: `${BOOKMARK_NOTE_INVALID_URL_KEY_PREFIX}${trimmed}`,
      url: trimmed,
      valid: false
    }
  }
}
