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

/** 扩展 PUT 必须回传与 SigV4 一致的 header（allHeaders 签名）。 */
function collectPresignedPutHeaders(
  signed: Request,
  byteSize: number,
  checksumSha256Base64: string
): Record<string, string> {
  let contentLength = String(byteSize)
  let checksum = checksumSha256Base64
  signed.headers.forEach((value, key) => {
    const lower = key.toLowerCase()
    if (lower === 'content-length') {
      contentLength = value
    }
    if (lower === 'x-amz-checksum-sha256') {
      checksum = value
    }
  })
  // Content-Length 勿下发给浏览器 fetch（forbidden）；仅下发须脚本携带的 checksum。
  void contentLength
  return {
    'x-amz-checksum-sha256': checksum
  }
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
): Promise<{ url: string; expiresInSec: number; headers: Record<string, string> }> {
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
  return {
    url: signed.url,
    expiresInSec,
    headers: collectPresignedPutHeaders(signed, input.byteSize, input.checksumSha256Base64)
  }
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

async function headMediaObjectViaS3(
  env: Env,
  input: {
    ownerId: string
    sha256: string
    variant: MediaBlobVariant
  }
): Promise<{ size: number | null; exists: boolean }> {
  const { client, accountId, bucket } = buildAwsClient(env)
  const key = mediaObjectKey(input.ownerId, input.sha256, input.variant)
  const headUrl = new URL(`https://${accountId}.r2.cloudflarestorage.com/${bucket}/${key}`)
  const request = new Request(headUrl.toString(), { method: 'HEAD' })
  const signed = await client.sign(request, { aws: { signQuery: true } })
  const response = await fetch(signed)
  if (response.status === 404) {
    return { exists: false, size: null }
  }
  if (!response.ok) {
    logErrorMessage('[MediaR2] S3 head 失败', {
      key,
      status: response.status
    })
    throw new Error('media_r2_head_failed')
  }
  const lenHeader = response.headers.get('content-length')
  const size = lenHeader != null && lenHeader !== '' ? Number(lenHeader) : null
  return { exists: true, size: Number.isFinite(size) ? size : null }
}

function hasR2S3Credentials(env: Env): boolean {
  return Boolean(env.MEDIA_R2_ACCESS_KEY_ID?.trim() && env.MEDIA_R2_SECRET_ACCESS_KEY?.trim())
}

/**
 * confirm 验盘：与预签名 PUT 同桶（S3 API）。
 * `wrangler dev --local` 下 MEDIA_BUCKET 为本地模拟，须走 S3 head，否则 PUT 已进真桶仍 404。
 */
export async function headMediaObject(
  env: Env,
  input: {
    ownerId: string
    sha256: string
    variant: MediaBlobVariant
  }
): Promise<{ size: number | null; exists: boolean }> {
  const key = mediaObjectKey(input.ownerId, input.sha256, input.variant)
  if (hasR2S3Credentials(env)) {
    try {
      return await headMediaObjectViaS3(env, input)
    } catch (err) {
      logErrorMessage('[MediaR2] S3 head 异常', {
        key,
        detail: err instanceof Error ? err.message : String(err)
      })
      throw err instanceof Error && err.message === 'media_r2_head_failed'
        ? err
        : new Error('media_r2_head_failed')
    }
  }
  if (!env.MEDIA_BUCKET) {
    throw new MediaR2ConfigError('media_bucket_binding_missing')
  }
  try {
    const head = await env.MEDIA_BUCKET.head(key)
    if (head == null) return { exists: false, size: null }
    return { exists: true, size: head.size }
  } catch (err) {
    logErrorMessage('[MediaR2] binding head 失败', {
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
