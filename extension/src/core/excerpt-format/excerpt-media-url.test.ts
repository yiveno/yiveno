import { describe, expect, it } from 'vitest'

import {
  classifyExcerptMediaUrlForEnqueue,
  isForbiddenMediaFetchHost,
  mediaFetchUrlBlockReason,
  stripSignedUrlQueryParams,
  urlLooksSigned
} from '@/core/excerpt-format/excerpt-media-url'

describe('excerpt-media-url', () => {
  it('urlLooksSigned 识别常见签名参数名', () => {
    expect(urlLooksSigned('https://cdn.example/a.png?Signature=abc')).toBe(true)
    expect(urlLooksSigned('https://cdn.example/a.png?X-Amz-Signature=1')).toBe(true)
    expect(urlLooksSigned('https://cdn.example/a.png?token=x')).toBe(true)
    expect(urlLooksSigned('https://cdn.example/a.png?Expires=1')).toBe(true)
    expect(urlLooksSigned('https://cdn.example/a.png?se=1')).toBe(true)
    expect(urlLooksSigned('https://cdn.example/a.png?w=100')).toBe(false)
  })

  it('stripSignedUrlQueryParams 脱敏', () => {
    expect(stripSignedUrlQueryParams('https://cdn.example/a.png?sig=1&w=2')).toBe(
      'https://cdn.example/a.png?w=2'
    )
  })

  it('classifyExcerptMediaUrlForEnqueue 区分 https/http/other', () => {
    expect(classifyExcerptMediaUrlForEnqueue('https://cdn.example/a.png').kind).toBe('https')
    expect(classifyExcerptMediaUrlForEnqueue('http://cdn.example/a.png').kind).toBe('http')
    expect(classifyExcerptMediaUrlForEnqueue('data:image/png;base64,xx').kind).toBe('other')
  })

  it('拒绝私网与 localhost', () => {
    expect(isForbiddenMediaFetchHost('127.0.0.1')).toBe(true)
    expect(isForbiddenMediaFetchHost('10.0.0.2')).toBe(true)
    expect(isForbiddenMediaFetchHost('192.168.1.1')).toBe(true)
    expect(isForbiddenMediaFetchHost('169.254.1.1')).toBe(true)
    expect(isForbiddenMediaFetchHost('localhost')).toBe(true)
    expect(isForbiddenMediaFetchHost('foo.local')).toBe(true)
    expect(isForbiddenMediaFetchHost('cdn.example.com')).toBe(false)
    expect(mediaFetchUrlBlockReason('https://127.0.0.1/a.png')).toBe('private_host')
    expect(mediaFetchUrlBlockReason('http://cdn.example/a.png')).toBe('unsupported_protocol')
  })
})
