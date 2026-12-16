import { describe, expect, it } from 'vitest'

import {
  BOOKMARK_NOTE_INVALID_URL_KEY_PREFIX,
  normalizeBookmarkNoteUrlKey
} from '@/core/memory/bookmark-note-url-key'

describe('normalizeBookmarkNoteUrlKey', () => {
  it('去 hash、host 小写、去默认端口、保留 query', () => {
    const r = normalizeBookmarkNoteUrlKey('HTTPS://Example.COM:443/path?q=1#frag')
    expect(r.valid).toBe(true)
    expect(r.urlKey).toBe('https://example.com/path?q=1')
    expect(r.url).toBe('https://example.com/path?q=1')
  })

  it('非默认端口保留', () => {
    const r = normalizeBookmarkNoteUrlKey('http://example.com:8080/a')
    expect(r.valid).toBe(true)
    expect(r.urlKey).toBe('http://example.com:8080/a')
  })

  it('非法串独占键且互不合并', () => {
    const a = normalizeBookmarkNoteUrlKey('not a url')
    const b = normalizeBookmarkNoteUrlKey('also-not')
    expect(a.valid).toBe(false)
    expect(b.valid).toBe(false)
    expect(a.urlKey.startsWith(BOOKMARK_NOTE_INVALID_URL_KEY_PREFIX)).toBe(true)
    expect(b.urlKey.startsWith(BOOKMARK_NOTE_INVALID_URL_KEY_PREFIX)).toBe(true)
    expect(a.urlKey).not.toBe(b.urlKey)
  })

  it('空串非法且不崩溃', () => {
    const r = normalizeBookmarkNoteUrlKey('   ')
    expect(r.valid).toBe(false)
    expect(r.urlKey).toBe(BOOKMARK_NOTE_INVALID_URL_KEY_PREFIX)
  })
})
