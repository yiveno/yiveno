/**
 * 真实 bge-m3 embed 客户端 + runs 目录磁盘缓存（禁止 fake）。
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { RAG_MS_EMBED_CACHE_PATH, RAG_MS_EMBED_MODEL } from './constants'
import { sha256File } from './hash-util'

const EMBED_BATCH = 8
const RETRY_DELAYS_MS = [2000, 5000, 10000]

export type EmbedClientState = {
  apiBase: string
  accessToken: string
  model: string | null
  dim: number | null
  cachePath: string
  cacheHits: number
  cacheMisses: number
  networkCalls: number
  /** 最近一次 embedTexts 是否全部命中磁盘缓存（供冷查询口径）。 */
  lastCallFullyCached: boolean
}

function cacheKey(text: string): string {
  return createHash('sha256').update(`bge-m3::${text}`, 'utf8').digest('hex')
}

function loadCache(path: string): Map<string, number[]> {
  try {
    if (!existsSync(path)) return new Map()
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Record<string, number[]>
    return new Map(Object.entries(parsed))
  } catch {
    return new Map()
  }
}

function saveCache(path: string, cache: Map<string, number[]>): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(Object.fromEntries(cache)), 'utf8')
}

async function embedBatchOnce(
  state: EmbedClientState,
  batch: readonly string[]
): Promise<number[][]> {
  state.networkCalls += 1
  const response = await fetch(`${state.apiBase}/api/ai/embed`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${state.accessToken}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ texts: [...batch] })
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const errorCode =
      typeof body === 'object' &&
      body !== null &&
      'error' in body &&
      typeof (body as { error: unknown }).error === 'string'
        ? (body as { error: string }).error
        : `http_${response.status}`
    throw new Error(`embed_failed:${errorCode}`)
  }
  if (
    typeof body !== 'object' ||
    body === null ||
    !('success' in body) ||
    (body as { success: unknown }).success !== true ||
    !('data' in body)
  ) {
    throw new Error('invalid_embed_response')
  }
  const data = (body as { data: { model?: string; dim?: number; embeddings?: number[][] } }).data
  if (!data.model || data.model !== RAG_MS_EMBED_MODEL) {
    throw new Error(`unexpected_embed_model:${data.model ?? 'null'}`)
  }
  if (!Array.isArray(data.embeddings) || data.embeddings.length !== batch.length) {
    throw new Error('embed_count_mismatch')
  }
  state.model = data.model
  if (typeof data.dim === 'number') state.dim = data.dim
  for (let i = 0; i < data.embeddings.length; i += 1) {
    const v = data.embeddings[i]
    if (!Array.isArray(v) || v.length === 0) throw new Error(`empty_embedding_at_${i}`)
    if (state.dim == null) state.dim = v.length
    if (v.length !== state.dim) throw new Error(`dim_mismatch_at_${i}`)
  }
  return data.embeddings
}

async function embedBatchWithRetry(
  state: EmbedClientState,
  batch: readonly string[],
  onInvalidToken?: () => Promise<void>
): Promise<number[][]> {
  let last: Error | null = null
  let refreshedForInvalid = false
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      return await embedBatchOnce(state, batch)
    } catch (error) {
      last = error instanceof Error ? error : new Error(String(error))
      if (!refreshedForInvalid && /invalid_token/i.test(last.message) && onInvalidToken) {
        refreshedForInvalid = true
        await onInvalidToken()
        continue
      }
      const retryable = /embed_failed|http_5\d\d|fetch failed|ECONNRESET|ETIMEDOUT/i.test(
        last.message
      )
      if (!retryable || attempt === RETRY_DELAYS_MS.length) throw last
      await new Promise(r => setTimeout(r, RETRY_DELAYS_MS[attempt]!))
    }
  }
  throw last ?? new Error('embed_failed')
}

export type EmbedTextsOptions = {
  /**
   * 绕过磁盘缓存读路径（仍写回缓存）。
   * 用于 query-only 冷延迟：语料索引可暖缓存，查询向量必须网络计时。
   */
  bypassCache?: boolean
}

export function createEmbedClient(input: {
  apiBase: string
  accessToken: string
  cachePath?: string
  /** JWT 过期时重铸并写回 state.accessToken */
  refreshAccessToken?: () => Promise<string>
}): {
  state: EmbedClientState
  embedTexts: (texts: readonly string[], opts?: EmbedTextsOptions) => Promise<number[][]>
  setAccessToken: (token: string) => void
  /** 清空内存+磁盘缓存（臂间隔离用）。 */
  clearCache: () => void
  flushCache: () => string
} {
  const cachePath = input.cachePath ?? RAG_MS_EMBED_CACHE_PATH
  let cache = loadCache(cachePath)
  const state: EmbedClientState = {
    apiBase: input.apiBase,
    accessToken: input.accessToken,
    model: null,
    dim: null,
    cachePath,
    cacheHits: 0,
    cacheMisses: 0,
    networkCalls: 0,
    lastCallFullyCached: false
  }

  async function refreshIfNeeded(): Promise<void> {
    if (!input.refreshAccessToken) return
    const next = await input.refreshAccessToken()
    state.accessToken = next
  }

  function setAccessToken(token: string): void {
    state.accessToken = token
  }

  async function embedTexts(
    texts: readonly string[],
    opts?: EmbedTextsOptions
  ): Promise<number[][]> {
    const bypass = opts?.bypassCache === true
    const out: (number[] | null)[] = texts.map(() => null)
    const pending: { index: number; text: string }[] = []
    for (let i = 0; i < texts.length; i += 1) {
      const text = texts[i]!
      const key = cacheKey(text)
      const hit = bypass ? undefined : cache.get(key)
      if (hit) {
        state.cacheHits += 1
        out[i] = hit
        if (state.dim == null) state.dim = hit.length
        if (state.model == null) state.model = RAG_MS_EMBED_MODEL
      } else {
        state.cacheMisses += 1
        pending.push({ index: i, text })
      }
    }
    state.lastCallFullyCached = !bypass && pending.length === 0 && texts.length > 0
    for (let i = 0; i < pending.length; i += EMBED_BATCH) {
      const slice = pending.slice(i, i + EMBED_BATCH)
      const vectors = await embedBatchWithRetry(
        state,
        slice.map(s => s.text),
        input.refreshAccessToken ? refreshIfNeeded : undefined
      )
      for (let j = 0; j < slice.length; j += 1) {
        const row = slice[j]!
        const vec = vectors[j]!
        cache.set(cacheKey(row.text), vec)
        out[row.index] = vec
      }
      saveCache(cachePath, cache)
    }
    return out.map((v, i) => {
      if (!v) throw new Error(`embed_missing_at_${i}`)
      return v
    })
  }

  function clearCache(): void {
    cache = new Map()
    mkdirSync(dirname(cachePath), { recursive: true })
    writeFileSync(cachePath, '{}', 'utf8')
    state.cacheHits = 0
    state.cacheMisses = 0
    state.lastCallFullyCached = false
  }

  function flushCache(): string {
    saveCache(cachePath, cache)
    return sha256File(cachePath)
  }

  return { state, embedTexts, setAccessToken, clearCache, flushCache }
}

/** 冒烟：单条真实 embed，校验 model/dim。 */
export async function smokeEmbed(
  apiBase: string,
  accessToken: string
): Promise<{
  model: string
  dim: number
}> {
  const client = createEmbedClient({ apiBase, accessToken })
  const [vec] = await client.embedTexts(['Yiveno E1 smoke embed'])
  if (!vec || !client.state.model || !client.state.dim) {
    throw new Error('smoke_embed_incomplete')
  }
  return { model: client.state.model, dim: client.state.dim }
}
