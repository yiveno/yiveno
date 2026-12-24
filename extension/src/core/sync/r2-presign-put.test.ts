import { describe, expect, it, vi } from 'vitest'

import {
  buildR2PresignPutHeaders,
  buildR2PutReasonCode,
  parseS3XmlErrorCode,
  putMediaBytesToR2PresignedUrl,
  R2PresignPutFailure
} from './r2-presign-put'

describe('parseS3XmlErrorCode', () => {
  it('解析 SignatureDoesNotMatch', () => {
    const xml = `<?xml version="1.0"?><Error><Code>SignatureDoesNotMatch</Code><Message>x</Message></Error>`
    expect(parseS3XmlErrorCode(xml)).toBe('SignatureDoesNotMatch')
  })

  it('无 Code 返回 null', () => {
    expect(parseS3XmlErrorCode('plain')).toBeNull()
  })
})

describe('buildR2PutReasonCode', () => {
  it('优先 S3 Code', () => {
    expect(buildR2PutReasonCode(403, 'SignatureDoesNotMatch')).toBe('r2_put_SignatureDoesNotMatch')
  })

  it('无 Code 落 HTTP', () => {
    expect(buildR2PutReasonCode(403, null)).toBe('r2_put_failed_403')
  })
})

describe('buildR2PresignPutHeaders', () => {
  it('携带 checksum、剥 content-length / host', () => {
    const h = buildR2PresignPutHeaders({
      Host: 'x.r2.cloudflarestorage.com',
      'Content-Length': '99',
      'x-amz-checksum-sha256': 'cksum='
    })
    expect(h.get('x-amz-checksum-sha256')).toBe('cksum=')
    expect(h.get('Content-Length')).toBeNull()
    expect(h.get('Host')).toBeNull()
  })

  it('缺 checksum 抛错', () => {
    expect(() => buildR2PresignPutHeaders({})).toThrow('r2_put_missing_checksum_header')
  })
})

describe('putMediaBytesToR2PresignedUrl', () => {
  it('403 + XML 抛出可归因 R2PresignPutFailure', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          '<Error><Code>SignatureDoesNotMatch</Code><Message>The request signature we calculated does not match the signature you provided.</Message></Error>',
          { status: 403 }
        )
    )
    global.fetch = fetchMock as typeof fetch
    await expect(
      putMediaBytesToR2PresignedUrl(
        {
          url: 'https://acct.r2.cloudflarestorage.com/bucket/key?X-Amz-Signature=secret',
          headers: { 'x-amz-checksum-sha256': 'cksum=' }
        },
        new ArrayBuffer(4)
      )
    ).rejects.toMatchObject({
      httpStatus: 403,
      s3ErrorCode: 'SignatureDoesNotMatch',
      reasonCode: 'r2_put_SignatureDoesNotMatch'
    } satisfies Partial<R2PresignPutFailure>)
    expect(fetchMock).toHaveBeenCalled()
    const [calledUrl, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(calledUrl).toContain('r2.cloudflarestorage.com')
    const hdrs = new Headers(init.headers)
    expect(hdrs.get('x-amz-checksum-sha256')).toBe('cksum=')
    expect(hdrs.get('content-type')).toBeNull()
  })
})
