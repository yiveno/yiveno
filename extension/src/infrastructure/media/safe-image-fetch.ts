/**
 * 安全抓取摘录图片：credentials omit、无 referrer、逐跳校验、流式 15MB 上限。
 */

import { mediaFetchUrlBlockReason } from '@/core/excerpt-format/excerpt-media-url'
import {
  MEMORY_MEDIA_FETCH_MAX_BYTES,
  MEMORY_MEDIA_FETCH_TIMEOUT_MS,
  type MemoryMediaFailureCode
} from '@/infrastructure/indexeddb/memory-media-types'

export type SafeImageFetchResult =
  | { ok: true; bytes: ArrayBuffer; finalUrl: string }
  | { ok: false; failureCode: MemoryMediaFailureCode }

const MAX_REDIRECTS = 5

function classifyHttpStatus(status: number): MemoryMediaFailureCode {
  if (status === 401 || status === 403) {
    return 'auth_required'
  }
  if (status === 404 || status === 410) {
    return 'gone'
  }
  if (status >= 500) {
    return 'network_retryable'
  }
  return 'network_retryable'
}

async function readBodyCapped(
  response: Response,
  maxBytes: number,
  signal: AbortSignal
): Promise<{ ok: true; bytes: ArrayBuffer } | { ok: false; failureCode: MemoryMediaFailureCode }> {
  const contentLength = response.headers.get('content-length')
  if (contentLength) {
    const n = Number(contentLength)
    if (Number.isFinite(n) && n > maxBytes) {
      return { ok: false, failureCode: 'size_exceeded' }
    }
  }

  if (!response.body) {
    // 无流：整包读后校验
    try {
      const buf = await response.arrayBuffer()
      if (buf.byteLength > maxBytes) {
        return { ok: false, failureCode: 'size_exceeded' }
      }
      return { ok: true, bytes: buf }
    } catch {
      return { ok: false, failureCode: 'network_retryable' }
    }
  }

  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for await (const chunk of response.body) {
      if (signal.aborted) {
        return { ok: false, failureCode: 'network_retryable' }
      }
      total += chunk.byteLength
      if (total > maxBytes) {
        // break 触发 ReadableStream 异步迭代器 cancel
        break
      }
      chunks.push(chunk)
    }
  } catch {
    return { ok: false, failureCode: 'network_retryable' }
  }

  if (total > maxBytes) {
    return { ok: false, failureCode: 'size_exceeded' }
  }

  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { ok: true, bytes: out.buffer }
}

/**
 * 跟随重定向手动校验每一跳（最多 5）；拒绝私网；默认拒 http（`allowHttp` 才放行）。
 * `fetchImpl` 可注入（测试）。
 */
export async function safeFetchImageBytes(
  startUrl: string,
  options?: {
    timeoutMs?: number
    fetchImpl?: typeof fetch
    maxBytes?: number
    /** 用户点按手动保存 http 图时为 true */
    allowHttp?: boolean
  }
): Promise<SafeImageFetchResult> {
  const timeoutMs = options?.timeoutMs ?? MEMORY_MEDIA_FETCH_TIMEOUT_MS
  const maxBytes = options?.maxBytes ?? MEMORY_MEDIA_FETCH_MAX_BYTES
  const fetchImpl = options?.fetchImpl ?? fetch
  const allowHttp = options?.allowHttp === true
  const blockOpts = { allowHttp }

  const block = mediaFetchUrlBlockReason(startUrl, blockOpts)
  if (block) {
    return { ok: false, failureCode: block }
  }

  const signal = AbortSignal.timeout(timeoutMs)

  let url = startUrl
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const hopBlock = mediaFetchUrlBlockReason(url, blockOpts)
    if (hopBlock) {
      return { ok: false, failureCode: hopBlock }
    }

    let response: Response
    try {
      response = await fetchImpl(url, {
        method: 'GET',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        redirect: 'manual',
        signal
      })
    } catch {
      return { ok: false, failureCode: 'network_retryable' }
    }

    // 3xx 手动跟随
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      if (!location) {
        return { ok: false, failureCode: 'redirect_limit' }
      }
      if (hop >= MAX_REDIRECTS) {
        return { ok: false, failureCode: 'redirect_limit' }
      }
      const next = URL.parse(location, url)
      if (!next) {
        return { ok: false, failureCode: 'redirect_limit' }
      }
      url = next.href
      continue
    }

    if (!response.ok) {
      return { ok: false, failureCode: classifyHttpStatus(response.status) }
    }

    const body = await readBodyCapped(response, maxBytes, signal)
    if (!body.ok) {
      return body
    }
    return { ok: true, bytes: body.bytes, finalUrl: url }
  }
  return { ok: false, failureCode: 'redirect_limit' }
}
