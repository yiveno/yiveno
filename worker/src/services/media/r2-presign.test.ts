/**
 * R2 预签名：PUT 无 checksum header；delete 走 S3 列表+批量删。
 */

import { afterEach, describe, expect, test, vi } from 'bun:test'

import {
  assertR2S3CredentialShape,
  deleteAllMediaObjectsForOwner,
  MediaR2ConfigError,
  signMediaPutUrl
} from './r2-presign'
import type { Env } from '../../types/env'

const OWNER = '11111111-1111-4111-8111-111111111111'
const SHA = 'a'.repeat(64)

function createEnv(): Env {
  return {
    AI_GATEWAY_ACCOUNT_ID: '231a6a08dec7fe0133fbaac8c5e55b2a',
    MEDIA_R2_BUCKET_NAME: 'yiveno-media-dev',
    MEDIA_R2_ACCESS_KEY_ID: 'a'.repeat(32),
    MEDIA_R2_SECRET_ACCESS_KEY: 'b'.repeat(64)
  } as unknown as Env
}

describe('assertR2S3CredentialShape', () => {
  test('长度不符 → media_r2_credentials_invalid', () => {
    expect(() => assertR2S3CredentialShape('x'.repeat(53), 'b'.repeat(64))).toThrow(
      MediaR2ConfigError
    )
    try {
      assertR2S3CredentialShape('x'.repeat(53), 'b'.repeat(64))
    } catch (err) {
      expect(err instanceof MediaR2ConfigError && err.message).toBe('media_r2_credentials_invalid')
    }
  })
})

describe('signMediaPutUrl', () => {
  test('返回 url、空 headers（SigV4 仅签 host）', async () => {
    const signed = await signMediaPutUrl(createEnv(), {
      ownerId: OWNER,
      sha256: SHA,
      variant: 'web',
      byteSize: 4096
    })
    expect(signed.url).toContain('r2.cloudflarestorage.com')
    expect(signed.expiresInSec).toBeGreaterThan(0)
    expect(signed.headers).toEqual({})
    const signedHeadersParam = decodeURIComponent(
      signed.url.match(/X-Amz-SignedHeaders=([^&]+)/)?.[1] ?? ''
    )
    expect(signedHeadersParam).toBe('host')
  })
})

describe('deleteAllMediaObjectsForOwner', () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    globalThis.fetch = originalFetch
    vi.restoreAllMocks()
  })

  test('S3 list + delete 删除前缀下全部对象', async () => {
    const listXml = `<?xml version="1.0" encoding="UTF-8"?>
<ListBucketResult>
<Contents><Key>${OWNER}/abc/web</Key></Contents>
<Contents><Key>${OWNER}/def/web</Key></Contents>
<IsTruncated>false</IsTruncated>
</ListBucketResult>`
    // bun:test Mock 与 DOM lib `typeof fetch`（含 preconnect）不重叠，经 unknown 收窄
    globalThis.fetch = vi.fn(async (input: RequestInfo, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.url
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
      if (method === 'GET' && url.includes('list-type=2')) {
        return new Response(listXml, { status: 200 })
      }
      if (method === 'POST' && url.includes('delete')) {
        return new Response('', { status: 200 })
      }
      return new Response('not found', { status: 404 })
    }) as unknown as typeof fetch

    const count = await deleteAllMediaObjectsForOwner(createEnv(), OWNER)
    expect(count).toBe(2)
    expect(globalThis.fetch).toHaveBeenCalledTimes(2)
  })
})
