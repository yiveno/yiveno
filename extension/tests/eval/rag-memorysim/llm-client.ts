/**
 * RAG-Strong LLM 客户端：直连 DeepSeek Chat Completions（deepseek-flash · T=0）。
 * E1b：response_format=json_object；仅缓存可解析 JSON；empty/parse 同 prompt 至多重试 2 次。
 * E2：rerank（含截断修复）须显式 abstain 布尔，否则视为解析失败重试。
 * 不走 /api/ai/hosted/complete（该路由强制 NLU system 指纹，不适配自定义 rewrite/rerank prompt）。
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { RAG_MS_LLM_CACHE_PATH, RAG_MS_LLM_MODEL, RAG_MS_LLM_TEMPERATURE } from './constants'
import {
  InsufficientBalanceAbortError,
  RAG_STRONG_CONFIG_ID,
  RAG_STRONG_LLM_MAX_TOKENS,
  RAG_STRONG_LLM_RETRY_DELAYS_MS,
  RAG_STRONG_RESPONSE_FORMAT
} from './strong-config'

type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string }

export type LlmClientState = {
  apiBase: string
  model: string
  temperature: number
  cacheHits: number
  cacheMisses: number
  networkCalls: number
  /** 最近一次 completeJson 是否命中磁盘缓存（供冷查询口径）。 */
  lastCallCacheHit: boolean
}

function cacheKey(messages: ChatMessage[], taskKind: string): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        configId: RAG_STRONG_CONFIG_ID,
        model: RAG_MS_LLM_MODEL,
        temperature: RAG_MS_LLM_TEMPERATURE,
        maxTokens: RAG_STRONG_LLM_MAX_TOKENS,
        responseFormat: RAG_STRONG_RESPONSE_FORMAT,
        taskKind,
        messages
      })
    )
    .digest('hex')
}

function loadCache(path: string): Map<string, string> {
  try {
    if (!existsSync(path)) return new Map()
    return new Map(Object.entries(JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>))
  } catch {
    return new Map()
  }
}

function saveCache(path: string, cache: Map<string, string>): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(Object.fromEntries(cache)), 'utf8')
}

export type ExtractJsonResult = {
  value: unknown
  /** 是否经由截断闭合容错得到。 */
  repaired: boolean
}

/**
 * 提取首个完整 JSON 对象：优先括号深度匹配；截断时尝试闭合修复。
 */
export function extractJsonObject(text: string): ExtractJsonResult {
  const trimmed = text.trim()
  if (!trimmed) throw new Error('llm_empty_response')
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  const raw = fence ? fence[1]!.trim() : trimmed
  const start = raw.indexOf('{')
  if (start < 0) throw new Error('llm_json_missing')

  let depth = 0
  let inStr = false
  let esc = false
  for (let i = start; i < raw.length; i += 1) {
    const ch = raw[i]!
    if (inStr) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') {
      inStr = true
      continue
    }
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) {
        try {
          return { value: JSON.parse(raw.slice(start, i + 1)), repaired: false }
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error)
          throw new Error(`JSON Parse error: ${msg}`)
        }
      }
    }
  }

  const repaired = tryRepairTruncatedJson(raw.slice(start))
  if (repaired != null) return { value: repaired, repaired: true }
  throw new Error('llm_json_missing')
}

/**
 * E2 Stage0.3：rerank 响应须显式含 abstain 布尔（截断修复后尤其关键）。
 * 缺字段 / 非布尔 → 解析失败，走重试。
 */
export function assertRerankAbstainField(parsed: unknown, repaired: boolean): void {
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('llm_json_missing')
  }
  const abstain = (parsed as Record<string, unknown>).abstain
  if (typeof abstain !== 'boolean') {
    throw new Error(
      repaired ? 'llm_rerank_abstain_missing_after_repair' : 'llm_rerank_abstain_missing'
    )
  }
}

/** 尽力闭合未完成的 JSON 对象（截断容错；失败返回 null）。 */
function tryRepairTruncatedJson(fragment: string): unknown | null {
  let s = fragment.trim()
  if (!s.startsWith('{')) return null
  // 若停在未闭合字符串内，截到最后一个完整键值附近再补引号
  let inStr = false
  let esc = false
  for (const ch of s) {
    if (inStr) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === '"') inStr = false
    } else if (ch === '"') inStr = true
  }
  if (inStr) s += '"'

  // 去掉尾部悬空逗号后再按栈闭合
  s = s.replace(/,\s*$/, '')
  const stack: string[] = []
  inStr = false
  esc = false
  for (const ch of s) {
    if (inStr) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') inStr = true
    else if (ch === '{') stack.push('}')
    else if (ch === '[') stack.push(']')
    else if (ch === '}' || ch === ']') stack.pop()
  }
  while (stack.length > 0) s += stack.pop()
  try {
    return JSON.parse(s)
  } catch {
    return null
  }
}

function resolveDeepSeekUrl(): string {
  const base = (process.env.DEEPSEEK_API_BASE?.trim() || 'https://api.deepseek.com').replace(
    /\/$/,
    ''
  )
  return `${base}/chat/completions`
}

function throwIfInsufficientBalance(message: string): void {
  if (/insufficient_balance/i.test(message)) {
    throw new InsufficientBalanceAbortError(message)
  }
}

function isRetryableLlmError(message: string): boolean {
  return /llm_empty_response|llm_json_missing|JSON Parse error|llm_failed|fetch failed|ECONNRESET|ETIMEDOUT|socket connection was closed|http_5\d\d/i.test(
    message
  )
}

export function createLlmClient(input: {
  /** 保留参数：与 runner 对齐；直连 DeepSeek 时不用 Worker apiBase */
  apiBase: string
  accessToken: string
  cachePath?: string
}): {
  state: LlmClientState
  completeJson: (messages: ChatMessage[], taskKind: string) => Promise<unknown>
  completeText: (messages: ChatMessage[], taskKind: string) => Promise<string>
  clearCache: () => void
  flushCache: () => void
} {
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim()
  if (!apiKey) {
    throw new Error('DEEPSEEK_API_KEY_missing: RAG-Strong 直连 DeepSeek 需要密钥')
  }
  const cachePath = input.cachePath ?? RAG_MS_LLM_CACHE_PATH
  let cache = loadCache(cachePath)
  const state: LlmClientState = {
    apiBase: resolveDeepSeekUrl(),
    model: RAG_MS_LLM_MODEL,
    temperature: RAG_MS_LLM_TEMPERATURE,
    cacheHits: 0,
    cacheMisses: 0,
    networkCalls: 0,
    lastCallCacheHit: false
  }

  async function completeTextOnce(messages: ChatMessage[]): Promise<string> {
    state.networkCalls += 1
    const chatMessages =
      messages.length === 1 && messages[0]?.role === 'user'
        ? [
            {
              role: 'system' as const,
              content:
                'You are a careful JSON-only assistant for retrieval evaluation. Follow the user instructions exactly. Output JSON only.'
            },
            messages[0]!
          ]
        : messages

    const response = await fetch(resolveDeepSeekUrl(), {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        model: RAG_MS_LLM_MODEL,
        temperature: RAG_MS_LLM_TEMPERATURE,
        max_tokens: RAG_STRONG_LLM_MAX_TOKENS,
        response_format: RAG_STRONG_RESPONSE_FORMAT,
        messages: chatMessages
      })
    })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const err =
        typeof body === 'object' && body && 'error' in body
          ? JSON.stringify((body as { error: unknown }).error)
          : `http_${response.status}`
      throwIfInsufficientBalance(err)
      throw new Error(`llm_failed:${err}`)
    }
    const text =
      typeof body === 'object' &&
      body !== null &&
      'choices' in body &&
      Array.isArray((body as { choices: unknown }).choices) &&
      typeof (body as { choices: { message?: { content?: string } }[] }).choices[0]?.message
        ?.content === 'string'
        ? (
            body as { choices: { message: { content: string } }[] }
          ).choices[0]!.message.content.trim()
        : ''
    if (!text) throw new Error('llm_empty_response')
    return text
  }

  async function completeText(messages: ChatMessage[], taskKind: string): Promise<string> {
    // 文本路径仍走 JSON 完成（Strong 仅 JSON）；保持 API 兼容
    const parsed = await completeJson(messages, taskKind)
    return JSON.stringify(parsed)
  }

  function validateParsed(taskKind: string, extracted: ExtractJsonResult): unknown {
    if (taskKind === 'rag_strong_rerank' || taskKind.includes('rerank')) {
      assertRerankAbstainField(extracted.value, extracted.repaired)
    }
    return extracted.value
  }

  async function completeJson(messages: ChatMessage[], taskKind: string): Promise<unknown> {
    const key = cacheKey(messages, taskKind)
    const hit = cache.get(key)
    if (hit != null) {
      try {
        const extracted = extractJsonObject(hit)
        const parsed = validateParsed(taskKind, extracted)
        state.cacheHits += 1
        state.lastCallCacheHit = true
        return parsed
      } catch {
        // 坏缓存（截断等 / 缺 abstain）丢弃后重拉
        cache.delete(key)
      }
    }
    state.cacheMisses += 1
    state.lastCallCacheHit = false
    const delaysMs = RAG_STRONG_LLM_RETRY_DELAYS_MS
    let last: Error | null = null
    for (let attempt = 0; attempt <= delaysMs.length; attempt += 1) {
      try {
        const text = await completeTextOnce(messages)
        const extracted = extractJsonObject(text)
        const parsed = validateParsed(taskKind, extracted)
        cache.set(key, text)
        saveCache(cachePath, cache)
        return parsed
      } catch (error) {
        if (error instanceof InsufficientBalanceAbortError) throw error
        last = error instanceof Error ? error : new Error(String(error))
        throwIfInsufficientBalance(last.message)
        const retryable =
          isRetryableLlmError(last.message) || /llm_rerank_abstain_missing/i.test(last.message)
        if (!retryable || attempt === delaysMs.length) throw last
        await new Promise(r => setTimeout(r, delaysMs[attempt]!))
      }
    }
    throw last ?? new Error('llm_failed')
  }

  return {
    state,
    completeJson,
    completeText,
    clearCache: () => {
      cache = new Map()
      mkdirSync(dirname(cachePath), { recursive: true })
      writeFileSync(cachePath, '{}', 'utf8')
      state.cacheHits = 0
      state.cacheMisses = 0
      state.lastCallCacheHit = false
    },
    flushCache: () => saveCache(cachePath, cache)
  }
}
