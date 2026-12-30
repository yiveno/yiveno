import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

describe('read-tab-og-image-url 契约', () => {
  it('页内提取：先 meta og/twitter，再 SPA 主内容大图回退', () => {
    const src = readFileSync(resolve(import.meta.dirname, 'read-tab-og-image-url.ts'), 'utf8')
    expect(src).toMatch(/meta\[property="og:image"\]/)
    expect(src).toMatch(/twitter:image/)
    // 源码内正则字面量带转义：`external-preview\\.redd\\.it`
    expect(src).toContain('external-preview')
    expect(src).toContain('snoo_map')
    expect(src).toContain('cms')
    expect(src).toContain('aspectPenalty')
    expect(src).toMatch(/document\.images/)
    expect(src).toMatch(/readBookmarkPreviewImageUrlOnPage/)
  })
})
