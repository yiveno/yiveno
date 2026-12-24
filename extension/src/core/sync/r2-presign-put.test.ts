import { describe, expect, it, vi } from 'vitest'

import type { R2PresignPutFailure } from './r2-presign-put'
import {
  buildR2PresignPutFetchInit,
  buildR2PutReasonCode,
  parseS3XmlErrorCode,
  putMediaBytesToR2PresignedUrl
} from './r2-presign-put'

describe('parseS3XmlErrorCode', () => {
  it('解析 InvalidArgument', () => {
    const xml = `<Error><Code>InvalidArgument</Code><Message>x</Message></Error>`
    expect(parseS3XmlErrorCode(xml)).toBe('InvalidArgument')
  })
})

describe('buildR2PutReasonCode', () => {
  it('优先 S3 Code', () => {
    expect(buildR2PutReasonCode(400, 'InvalidArgument')).toBe('r2_put_InvalidArgument')
  })
})

describe('buildR2PresignPutFetchInit', () => {
  it('空 header → 仅 method+body', () => {
    const body = new ArrayBuffer(4)
    const init = buildR2PresignPutFetchInit({}, body)
    expect(init.method).toBe('PUT')
    expect(init.body).toBe(body)
    expect(init.headers).toBeUndefined()
  })
})

describe('putMediaBytesToR2PresignedUrl', () => {
  it('400 + XML 抛出可归因 R2PresignPutFailure，fetch 零自定义头', async () => {
    const fetchMock = vi.fn(
      async () => new Response('<Error><Code>InvalidArgument</Code></Error>', { status: 400 })
    )
    global.fetch = fetchMock as typeof fetch
    await expect(
      putMediaBytesToR2PresignedUrl(
        { url: 'https://acct.r2.cloudflarestorage.com/bucket/key?sig=hidden', headers: {} },
        new ArrayBuffer(4)
      )
    ).rejects.toMatchObject({
      httpStatus: 400,
      s3ErrorCode: 'InvalidArgument',
      reasonCode: 'r2_put_InvalidArgument'
    } satisfies Partial<R2PresignPutFailure>)
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(init.method).toBe('PUT')
    expect(init.headers).toBeUndefined()
  })
})
