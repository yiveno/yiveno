/**
 * R2 S3 兼容预签名（Worker 只签发，不代理 body）。
 */

import { AwsClient } from 'aws4fetch'

import type { MediaBlobVariant } from '../../schemas/sync-media'
import {
  MEDIA_PRESIGN_GET_EXPIRES_SEC,
  MEDIA_PRESIGN_PUT_EXPIRES_SEC,
  mediaObjectKey
} from '../../schemas/sync-media'
import type { Env } from '../../types/env'
import { error as logErrorMessage } from '../../utils/logger'

export class MediaR2ConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MediaR2ConfigError'
  }
}

function requireR2S3Config(env: Env): {
  accountId: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
} {
  const accountId = env.AI_GATEWAY_ACCOUNT_ID?.trim()
  const bucket = env.MEDIA_R2_BUCKET_NAME?.trim()
  const accessKeyId = env.MEDIA_R2_ACCESS_KEY_ID?.trim()
  const secretAccessKey = env.MEDIA_R2_SECRET_ACCESS_KEY?.trim()
  if (!accountId || !bucket) {
    throw new MediaR2ConfigError('media_r2_binding_not_configured')
  }
  if (!accessKeyId || !secretAccessKey) {
    throw new MediaR2ConfigError('media_r2_credentials_missing')
  }
  return { accountId, bucket, accessKeyId, secretAccessKey }
}

function buildAwsClient(env: Env): { client: AwsClient; accountId: string; bucket: string } {
  const { accountId, bucket, accessKeyId, secretAccessKey } = requireR2S3Config(env)
  const client = new AwsClient({
    accessKeyId,
    secretAccessKey,
    service: 's3',
    region: 'auto'
  })
  return { client, accountId, bucket }
}

/** SigV4 预签名 PUT：锁定 Content-Length 与 x-amz-checksum-sha256。 */
export async function signMediaPutUrl(
  env: Env,
  input: {
    ownerId: string
    sha256: string
    variant: MediaBlobVariant
    byteSize: number
    checksumSha256Base64: string
  }
): Promise<{ url: string; expiresInSec: number }> {
  const { client, accountId, bucket } = buildAwsClient(env)
  const key = mediaObjectKey(input.ownerId, input.sha256, input.variant)
  const putUrl = new URL(`https://${accountId}.r2.cloudflarestorage.com/${bucket}/${key}`)
  const expiresInSec = MEDIA_PRESIGN_PUT_EXPIRES_SEC
  putUrl.searchParams.set('X-Amz-Expires', String(expiresInSec))
  const request = new Request(putUrl.toString(), {
    method: 'PUT',
    headers: {
      'Content-Length': String(input.byteSize),
      'x-amz-checksum-sha256': input.checksumSha256Base64
    }
  })
  const signed = await client.sign(request, {
    aws: { signQuery: true, allHeaders: true }
  })
  return { url: signed.url, expiresInSec }
}

/** 短时 GET 预签名（单对象绑定）。 */
export async function signMediaGetUrl(
  env: Env,
  input: {
    ownerId: string
    sha256: string
    variant: MediaBlobVariant
  }
): Promise<{ url: string; expiresInSec: number }> {
  const { client, accountId, bucket } = buildAwsClient(env)
  const key = mediaObjectKey(input.ownerId, input.sha256, input.variant)
  const getUrl = new URL(`https://${accountId}.r2.cloudflarestorage.com/${bucket}/${key}`)
  const expiresInSec = MEDIA_PRESIGN_GET_EXPIRES_SEC
  getUrl.searchParams.set('X-Amz-Expires', String(expiresInSec))
  const request = new Request(getUrl.toString(), { method: 'GET' })
  const signed = await client.sign(request, { aws: { signQuery: true } })
  return { url: signed.url, expiresInSec }
}

/** Worker 绑定 head 验盘（confirm 路径）。 */
export async function headMediaObject(
  env: Env,
  input: {
    ownerId: string
    sha256: string
    variant: MediaBlobVariant
  }
): Promise<{ size: number | null; exists: boolean }> {
  if (!env.MEDIA_BUCKET) {
    throw new MediaR2ConfigError('media_bucket_binding_missing')
  }
  const key = mediaObjectKey(input.ownerId, input.sha256, input.variant)
  try {
    const head = await env.MEDIA_BUCKET.head(key)
    if (head == null) return { exists: false, size: null }
    return { exists: true, size: head.size }
  } catch (err) {
    logErrorMessage('[MediaR2] head 失败', {
      key,
      detail: err instanceof Error ? err.message : String(err)
    })
    throw new Error('media_r2_head_failed')
  }
}

/** 分页删除 owner 命名空间下全部对象；全部成功才返回 true。 */
export async function deleteAllMediaObjectsForOwner(env: Env, ownerId: string): Promise<number> {
  if (!env.MEDIA_BUCKET) {
    throw new MediaR2ConfigError('media_bucket_binding_missing')
  }
  const prefix = `${ownerId}/`
  let deleted = 0
  let cursor: string | undefined
  do {
    const listed = await env.MEDIA_BUCKET.list({
      prefix,
      ...(cursor ? { cursor } : {}),
      limit: 1000
    })
    for (const obj of listed.objects) {
      await env.MEDIA_BUCKET.delete(obj.key)
      deleted += 1
    }
    cursor = listed.truncated ? listed.cursor : undefined
  } while (cursor)
  return deleted
}
