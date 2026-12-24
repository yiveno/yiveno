/**
 * Worker 媒体字节同步 HTTP 客户端（仅 Background）。
 */

import type { MediaBlobVariant } from '@/core/sync/media-blob-variant'
import {
  classifyFetchFailure,
  httpFetchFailure,
  invalidResponseFetchFailure
} from '@/infrastructure/logging/fetch-failure'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'
import { MEMORY_SYNC_FETCH_TIMEOUT_MS } from '@/infrastructure/messaging/memory-sync-api-client'

export type UserMediaRefAssetPayload = {
  ownerId: string
  memoryItemId: string
  sha256: string
  sourceUrl: string | null
  alt: string
  width: number
  height: number
  mimeType: string
  byteSize: number
  encodedKind: string
  isAnimated: boolean
  hasAlpha: boolean
  originalByteSize: number
  originalMimeType: string
  updatedAt: string
  deletedAt?: string
}

export type MediaPresignPutData = {
  url: string
  headers: Record<string, string>
}

function getApiBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL?.trim()
  return fromEnv ? fromEnv.replace(/\/$/, '') : 'http://localhost:8787'
}

interface ApiSuccess<T> {
  success: true
  data: T
}

async function mediaSyncFetch<T>(
  path: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const url = `${getApiBaseUrl()}/api/media${path}`
  let response: Response
  try {
    response = await fetch(url, {
      ...init,
      signal: init?.signal ?? AbortSignal.timeout(MEMORY_SYNC_FETCH_TIMEOUT_MS),
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${accessToken}`,
        ...(init?.headers ?? {})
      }
    })
  } catch (error) {
    throw classifyFetchFailure(error, url)
  }

  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const errorCode =
      typeof body === 'object' &&
      body !== null &&
      'error' in body &&
      typeof (body as { error: unknown }).error === 'string'
        ? (body as { error: string }).error
        : `http_${response.status}`
    const err = httpFetchFailure(url, response.status, errorCode)
    throw err
  }

  if (
    typeof body !== 'object' ||
    body === null ||
    !('success' in body) ||
    (body as { success: unknown }).success !== true ||
    !('data' in body)
  ) {
    throw invalidResponseFetchFailure(url, response.status, 'invalid_media_sync_response')
  }

  return (body as ApiSuccess<T>).data
}

export async function presignMediaPut(
  accessToken: string,
  body: {
    sha256: string
    variant: MediaBlobVariant
    byteSize: number
    checksumSha256Base64: string
  }
): Promise<MediaPresignPutData> {
  const startedAt = flowStart('MemorySync', 'media_presign_put')
  try {
    const data = await mediaSyncFetch<MediaPresignPutData>('/presign/put', accessToken, {
      method: 'POST',
      body: JSON.stringify(body)
    })
    const headers =
      data.headers && typeof data.headers === 'object' && !Array.isArray(data.headers)
        ? data.headers
        : {}
    if (
      !Object.keys(headers).some(key => key.toLowerCase() === 'x-amz-checksum-sha256') ||
      !data.url?.trim()
    ) {
      logger.warn('MemorySync', 'presign PUT 响应缺 url 或 checksum header', {
        headerKeys: Object.keys(headers)
      })
    }
    flowOk('MemorySync', 'media_presign_put', startedAt, { variant: body.variant })
    return { url: data.url, headers }
  } catch (error) {
    flowFail('MemorySync', 'media_presign_put', startedAt, error)
    throw error
  }
}

export async function confirmMediaUpload(
  accessToken: string,
  body: { sha256: string; variant: MediaBlobVariant }
): Promise<{ byteSize: number }> {
  const startedAt = flowStart('MemorySync', 'media_presign_confirm')
  try {
    const data = await mediaSyncFetch<{ byteSize: number }>('/presign/confirm', accessToken, {
      method: 'POST',
      body: JSON.stringify(body)
    })
    flowOk('MemorySync', 'media_presign_confirm', startedAt, { variant: body.variant })
    return data
  } catch (error) {
    flowFail('MemorySync', 'media_presign_confirm', startedAt, error)
    throw error
  }
}

export async function pullMediaRefs(
  accessToken: string,
  body?: { since?: string }
): Promise<{ refs: UserMediaRefAssetPayload[] }> {
  const startedAt = flowStart('MemorySync', 'media_refs_pull')
  try {
    const data = await mediaSyncFetch<{ refs: UserMediaRefAssetPayload[] }>(
      '/refs/pull',
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify(body ?? {})
      }
    )
    flowOk('MemorySync', 'media_refs_pull', startedAt, { count: data.refs.length })
    return data
  } catch (error) {
    flowFail('MemorySync', 'media_refs_pull', startedAt, error)
    throw error
  }
}

export async function presignMediaGet(
  accessToken: string,
  body: { sha256: string; variant: 'web' | 'orig' }
): Promise<{ url: string }> {
  const startedAt = flowStart('MemorySync', 'media_presign_get')
  try {
    const data = await mediaSyncFetch<{ url: string; expiresInSec?: number }>(
      '/presign/get',
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify(body)
      }
    )
    flowOk('MemorySync', 'media_presign_get', startedAt, { variant: body.variant })
    return { url: data.url }
  } catch (error) {
    flowFail('MemorySync', 'media_presign_get', startedAt, error)
    throw error
  }
}

export async function pushMediaRefs(
  accessToken: string,
  refs: UserMediaRefAssetPayload[]
): Promise<{ written: number }> {
  const startedAt = flowStart('MemorySync', 'media_refs_push')
  try {
    const data = await mediaSyncFetch<{ written: number }>('/refs/push', accessToken, {
      method: 'POST',
      body: JSON.stringify({ refs })
    })
    flowOk('MemorySync', 'media_refs_push', startedAt, { count: refs.length })
    return data
  } catch (error) {
    flowFail('MemorySync', 'media_refs_push', startedAt, error)
    throw error
  }
}
