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

/** R2 S3 兼容 API 凭证长度（错填 API Token 时 PUT 400 InvalidArgument）。 */
export const MEDIA_R2_S3_ACCESS_KEY_ID_LEN = 32
export const MEDIA_R2_S3_SECRET_ACCESS_KEY_LEN = 64

export function assertR2S3CredentialShape(accessKeyId: string, secretAccessKey: string): void {
  if (
    accessKeyId.length !== MEDIA_R2_S3_ACCESS_KEY_ID_LEN ||
    secretAccessKey.length !== MEDIA_R2_S3_SECRET_ACCESS_KEY_LEN
  ) {
    throw new MediaR2ConfigError('media_r2_credentials_invalid')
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
  assertR2S3CredentialShape(accessKeyId, secretAccessKey)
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

function r2BucketBaseUrl(accountId: string, bucket: string): string {
  return `https://${accountId}.r2.cloudflarestorage.com/${bucket}`
}

/**
 * SigV4 预签名 PUT：仅签 host（UNSIGNED-PAYLOAD）。
 * 扩展 fetch 零自定义头；完整性靠 confirm head 对账 + 下拉 sha256 复验。
 */
export async function signMediaPutUrl(
  env: Env,
  input: {
    ownerId: string
    sha256: string
    variant: MediaBlobVariant
    byteSize: number
  }
): Promise<{ url: string; expiresInSec: number; headers: Record<string, string> }> {
  void input.byteSize
  const { client, accountId, bucket } = buildAwsClient(env)
  const key = mediaObjectKey(input.ownerId, input.sha256, input.variant)
  const putUrl = new URL(`${r2BucketBaseUrl(accountId, bucket)}/${key}`)
  const expiresInSec = MEDIA_PRESIGN_PUT_EXPIRES_SEC
  putUrl.searchParams.set('X-Amz-Expires', String(expiresInSec))
  const request = new Request(putUrl.toString(), { method: 'PUT' })
  const signed = await client.sign(request, { aws: { signQuery: true } })
  return {
    url: signed.url,
    expiresInSec,
    headers: {}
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
  const getUrl = new URL(`${r2BucketBaseUrl(accountId, bucket)}/${key}`)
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
  const headUrl = new URL(`${r2BucketBaseUrl(accountId, bucket)}/${key}`)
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

function parseListObjectsKeys(xml: string): {
  keys: string[]
  truncated: boolean
  nextContinuationToken: string | null
} {
  const keys: string[] = []
  const keyRegex = /<Key>\s*([^<]+?)\s*<\/Key>/gi
  for (;;) {
    const match = keyRegex.exec(xml)
    if (!match?.[1]) break
    keys.push(match[1])
  }
  const truncatedMatch = /<IsTruncated>\s*(true|false)\s*<\/IsTruncated>/i.exec(xml)
  const truncated = truncatedMatch?.[1]?.toLowerCase() === 'true'
  const tokenMatch = /<NextContinuationToken>\s*([^<]+?)\s*<\/NextContinuationToken>/i.exec(xml)
  return {
    keys,
    truncated,
    nextContinuationToken: tokenMatch?.[1]?.trim() ?? null
  }
}

function buildDeleteObjectsXml(keys: string[]): string {
  const objects = keys.map(k => `<Object><Key>${escapeXml(k)}</Key></Object>`).join('')
  return `<?xml version="1.0" encoding="UTF-8"?><Delete>${objects}</Delete>`
}

function escapeXml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

/** S3 列表 + 批量删除 owner 前缀；与 PUT/HEAD 同真桶。 */
export async function deleteAllMediaObjectsForOwner(env: Env, ownerId: string): Promise<number> {
  const { client, accountId, bucket } = buildAwsClient(env)
  const prefix = `${ownerId}/`
  let deleted = 0
  let continuationToken: string | undefined

  const listBase = new URL(r2BucketBaseUrl(accountId, bucket))

  do {
    listBase.search = ''
    listBase.searchParams.set('list-type', '2')
    listBase.searchParams.set('prefix', prefix)
    listBase.searchParams.set('max-keys', '1000')
    if (continuationToken) {
      listBase.searchParams.set('continuation-token', continuationToken)
    }

    const listReq = new Request(listBase.toString(), { method: 'GET' })
    const signedList = await client.sign(listReq, { aws: { signQuery: true } })
    const listRes = await fetch(signedList)
    if (!listRes.ok) {
      logErrorMessage('[MediaR2] S3 list 失败', { prefix, status: listRes.status })
      throw new Error('media_r2_list_failed')
    }
    const listXml = await listRes.text()
    const page = parseListObjectsKeys(listXml)

    if (page.keys.length > 0) {
      const deleteUrl = new URL(r2BucketBaseUrl(accountId, bucket))
      deleteUrl.searchParams.set('delete', '')
      const deleteBody = buildDeleteObjectsXml(page.keys)
      const deleteReq = new Request(deleteUrl.toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/xml' },
        body: deleteBody
      })
      const signedDelete = await client.sign(deleteReq, {
        aws: { signQuery: true, allHeaders: true }
      })
      const deleteRes = await fetch(signedDelete)
      if (!deleteRes.ok) {
        logErrorMessage('[MediaR2] S3 批量删除失败', {
          prefix,
          status: deleteRes.status,
          count: page.keys.length
        })
        throw new Error('media_r2_delete_failed')
      }
      deleted += page.keys.length
    }

    continuationToken =
      page.truncated && page.nextContinuationToken ? page.nextContinuationToken : undefined
  } while (continuationToken)

  return deleted
}
