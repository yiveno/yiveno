import { describe, expect, it } from 'vitest'

import {
  ogImageUrlLooksLikeLogoSurrogate,
  resolveOgImageUrlFromHtml
} from '@/core/html/extract-og-image-url'

describe('extract-og-image-url', () => {
  it('解析 og:image 绝对化', () => {
    const html = '<head><meta property="og:image" content="/img/social.png" /></head>'
    expect(resolveOgImageUrlFromHtml(html, 'https://example.com/page')).toBe(
      'https://example.com/img/social.png'
    )
  })

  it('logo 粗判', () => {
    expect(ogImageUrlLooksLikeLogoSurrogate('https://cdn.example.com/assets/logo.svg')).toBe(true)
    expect(ogImageUrlLooksLikeLogoSurrogate('https://cdn.example.com/og/article.jpg')).toBe(false)
  })
})
