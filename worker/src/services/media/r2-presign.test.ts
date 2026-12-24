/**
 * R2 预签名：PUT 响应须含扩展直传所需 header；confirm head 与 PUT 同桶。
 */

import { describe, expect, test } from 'bun:test'

import { signMediaPutUrl } from './r2-presign'
import type { Env } from '../../types/env'

const OWNER = '11111111-1111-4111-8111-111111111111'
const SHA = 'a'.repeat(64)

function createEnv(): Env {
  return {
    AI_GATEWAY_ACCOUNT_ID: '231a6a08dec7fe0133fbaac8c5e55b2a',
    MEDIA_R2_BUCKET_NAME: 'yiveno-media-dev',
    MEDIA_R2_ACCESS_KEY_ID: 'test-access-key-id',
    MEDIA_R2_SECRET_ACCESS_KEY: 'test-secret-access-key'
  } as unknown as Env
}

describe('signMediaPutUrl', () => {
  test('返回 url 与 x-amz-checksum-sha256 header（SigV4 不签 Content-Length）', async () => {
    const signed = await signMediaPutUrl(createEnv(), {
      ownerId: OWNER,
      sha256: SHA,
      variant: 'web',
      byteSize: 4096,
      checksumSha256Base64: 'q0xCheck='
    })
    expect(signed.url).toContain('r2.cloudflarestorage.com')
    expect(signed.expiresInSec).toBeGreaterThan(0)
    expect(signed.headers['Content-Length']).toBeUndefined()
    expect(signed.headers['x-amz-checksum-sha256']).toBe('q0xCheck=')
    const signedHeadersParam = decodeURIComponent(
      signed.url.match(/X-Amz-SignedHeaders=([^&]+)/)?.[1] ?? ''
    )
    expect(signedHeadersParam).toBe('host;x-amz-checksum-sha256')
    expect(signedHeadersParam).not.toContain('content-length')
  })
})
