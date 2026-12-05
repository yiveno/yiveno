/**
 * RAG-Strong LLM 客户端：直连 DeepSeek Chat Completions（deepseek-flash · T=0）。
 * 不走 /api/ai/hosted/complete（该路由强制 NLU system 指纹，不适配自定义 rewrite/rerank prompt）。
 * Yiveno-Current 理解层仍走生产 hosted completer。
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { RAG_MS_LLM_CACHE_PATH, RAG_MS_LLM_MODEL, RAG_MS_LLM_TEMPERATURE } from './constants'
import {
  InsufficientBalanceAbortError,
  RAG_STRONG_LLM_MAX_TOKENS,
  RAG_STRONG_LLM_RETRY_DELAYS_MS
} from './strong-config'

type ChatMessage = { role: 'system' | 'user' | 'assistant'; content: string }

export type LlmClientState = {
  apiBase: string
  model: string
  temperature: number
  cacheHits: number
  cacheMisses: number
  networkCalls: number
}

function cacheKey(messages: ChatMessage[], taskKind: string): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        model: RAG_MS_LLM_MODEL,
        temperature: RAG_MS_LLM_TEMPERATURE,
        maxTokens: RAG_STRONG_LLM_MAX_TOKENS,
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

function extractJsonObject(text: string): unknown {
  const trimmed = text.trim()
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  const raw = fence ? fence[1]!.trim() : trimmed
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end < start) throw new Error('llm_json_missing')
  return JSON.parse(raw.slice(start, end + 1))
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

export function createLlmClient(input: {
  /** 保留参数：与 runner 对齐；直连 DeepSeek 时不用 Worker apiBase */
  apiBase: string
  accessToken: string
  cachePath?: string
}): {
  state: LlmClientState
  completeJson: (messages: ChatMessage[], taskKind: string) => Promise<unknown>
  completeText: (messages: ChatMessage[], taskKind: string) => Promise<string>
  flushCache: () => void
} {
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim()
  if (!apiKey) {
    throw new Error('DEEPSEEK_API_KEY_missing: RAG-Strong 直连 DeepSeek 需要密钥')
  }
  const cachePath = input.cachePath ?? RAG_MS_LLM_CACHE_PATH
  const cache = loadCache(cachePath)
  const state: LlmClientState = {
    apiBase: resolveDeepSeekUrl(),
    model: RAG_MS_LLM_MODEL,
    temperature: RAG_MS_LLM_TEMPERATURE,
    cacheHits: 0,
    cacheMisses: 0,
    networkCalls: 0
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
    const key = cacheKey(messages, taskKind)
    const hit = cache.get(key)
    if (hit != null) {
      state.cacheHits += 1
      return hit
    }
    state.cacheMisses += 1
    const delaysMs = RAG_STRONG_LLM_RETRY_DELAYS_MS
    let last: Error | null = null
    for (let attempt = 0; attempt <= delaysMs.length; attempt += 1) {
      try {
        const text = await completeTextOnce(messages)
        cache.set(key, text)
        saveCache(cachePath, cache)
        return text
      } catch (error) {
        if (error instanceof InsufficientBalanceAbortError) throw error
        last = error instanceof Error ? error : new Error(String(error))
        throwIfInsufficientBalance(last.message)
        const retryable =
          /llm_empty_response|llm_failed|fetch failed|ECONNRESET|ETIMEDOUT|http_5\d\d/i.test(
            last.message
          )
        if (!retryable || attempt === delaysMs.length) throw last
        await new Promise(r => setTimeout(r, delaysMs[attempt]!))
      }
    }
    throw last ?? new Error('llm_failed')
  }

  async function completeJson(messages: ChatMessage[], taskKind: string): Promise<unknown> {
    const text = await completeText(messages, taskKind)
    return extractJsonObject(text)
  }

  return {
    state,
    completeJson,
    completeText,
    flushCache: () => saveCache(cachePath, cache)
  }
}
