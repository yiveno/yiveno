import { describe, expect, it } from 'vitest'

import {
  imagePathExtension,
  isImageLinkReference,
  isImageLinkUrl
} from '@/core/excerpt-format/is-image-link-reference'

describe('isImageLinkUrl', () => {
  it('路径扩展名命中；svg 永不命中', () => {
    expect(isImageLinkUrl('https://cdn.example.com/a.png')).toBe(true)
    expect(isImageLinkUrl('https://cdn.example.com/a.JPEG?x=1')).toBe(true)
    expect(isImageLinkUrl('https://cdn.example.com/a.webp#frag')).toBe(true)
    expect(isImageLinkUrl('https://cdn.example.com/a.svg')).toBe(false)
    expect(isImageLinkUrl('https://images.example.com/icon.svg')).toBe(false)
  })

  it('主机名以 images. 开头；query purpose=inline', () => {
    expect(isImageLinkUrl('https://images.openai.com/static-rsc/abc')).toBe(true)
    expect(isImageLinkUrl('https://files.oaiusercontent.com/x?purpose=inline&sig=1')).toBe(true)
    expect(isImageLinkUrl('https://cdn.example.com/page')).toBe(false)
    expect(isImageLinkUrl('https://example.com/images/photo')).toBe(false)
  })

  it('非 http(s) / 坏 URL → false', () => {
    expect(isImageLinkUrl('javascript:alert(1)')).toBe(false)
    expect(isImageLinkUrl('not a url')).toBe(false)
    expect(isImageLinkUrl('')).toBe(false)
  })
})

describe('isImageLinkReference', () => {
  it('须同时满足 URL 启发式与独立成段上下文', () => {
    expect(
      isImageLinkReference('https://cdn.example.com/a.png', {
        isStandaloneOrLinkWithSourceOnly: true
      })
    ).toBe(true)
    expect(
      isImageLinkReference('https://cdn.example.com/a.png', {
        isStandaloneOrLinkWithSourceOnly: false
      })
    ).toBe(false)
    expect(
      isImageLinkReference('https://example.com/article', {
        isStandaloneOrLinkWithSourceOnly: true
      })
    ).toBe(false)
  })
})

describe('imagePathExtension', () => {
  it('取末段扩展名', () => {
    expect(imagePathExtension('/a/b/c.PNG')).toBe('png')
    expect(imagePathExtension('/noext')).toBeNull()
  })
})
