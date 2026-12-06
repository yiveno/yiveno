/**
 * RAG-Strong 最终配置冻结（与代码常量同源；写入 manifest，禁止混配旧行）。
 * E2：configId=e2-strong-v3（must_terms 入检索 + rerank 池白名单 + abstain 必填；prompt/Top-30/Top-5 不变）。
 */

import { createHash } from 'node:crypto'

import { RAG_MS_LLM_MODEL, RAG_MS_LLM_TEMPERATURE } from './constants'
import { RAG_STRONG_RERANK_PROMPT, RAG_STRONG_REWRITE_PROMPT } from './prompts'

/** 候选正文截断字符数（仅 rerank 上下文；检索仍用全文）。 */
export const RAG_STRONG_CANDIDATE_TEXT_CHARS = 500 as const

/** DeepSeek chat completions max_tokens（E1b 上调以降低截断）。 */
export const RAG_STRONG_LLM_MAX_TOKENS = 8192 as const

/**
 * empty/parse 同 prompt 重试退避（ms）；至多 2 次重试（共 3 次尝试）。
 * insufficient_balance 不在此列、立即停跑。
 */
export const RAG_STRONG_LLM_RETRY_DELAYS_MS = [500, 1500] as const

/** 配置版本 id（改任一冻结字段须 bump）。 */
export const RAG_STRONG_CONFIG_ID = 'e2-strong-v3' as const

/** DeepSeek Chat Completions JSON 模式（强制对象输出）。 */
export const RAG_STRONG_RESPONSE_FORMAT = { type: 'json_object' } as const

export type RagStrongFrozenConfig = {
  configId: typeof RAG_STRONG_CONFIG_ID
  model: typeof RAG_MS_LLM_MODEL
  temperature: typeof RAG_MS_LLM_TEMPERATURE
  maxTokens: typeof RAG_STRONG_LLM_MAX_TOKENS
  candidateTextChars: typeof RAG_STRONG_CANDIDATE_TEXT_CHARS
  retrievalTopK: 30
  rerankTopK: 5
  rrfPool: 60
  llmTransport: 'deepseek_chat_completions_direct'
  responseFormat: typeof RAG_STRONG_RESPONSE_FORMAT
  retry: {
    delaysMs: readonly number[]
    retryOn: string[]
    stopImmediatelyOn: string[]
    maxRetries: 2
  }
  prompts: {
    rewrite: string
    rerank: string
  }
  promptsSha256: string
}

export function buildRagStrongFrozenConfig(): RagStrongFrozenConfig {
  const prompts = {
    rewrite: RAG_STRONG_REWRITE_PROMPT,
    rerank: RAG_STRONG_RERANK_PROMPT
  }
  const promptsSha256 = createHash('sha256').update(JSON.stringify(prompts), 'utf8').digest('hex')
  return {
    configId: RAG_STRONG_CONFIG_ID,
    model: RAG_MS_LLM_MODEL,
    temperature: RAG_MS_LLM_TEMPERATURE,
    maxTokens: RAG_STRONG_LLM_MAX_TOKENS,
    candidateTextChars: RAG_STRONG_CANDIDATE_TEXT_CHARS,
    retrievalTopK: 30,
    rerankTopK: 5,
    rrfPool: 60,
    llmTransport: 'deepseek_chat_completions_direct',
    responseFormat: RAG_STRONG_RESPONSE_FORMAT,
    retry: {
      delaysMs: [...RAG_STRONG_LLM_RETRY_DELAYS_MS],
      retryOn: [
        'llm_empty_response',
        'llm_json_missing',
        'JSON Parse error',
        'llm_failed(non-balance)',
        'fetch/5xx/timeout'
      ],
      stopImmediatelyOn: ['insufficient_balance'],
      maxRetries: 2
    },
    prompts,
    promptsSha256
  }
}

/** 余额不足：整次 run 立即中止，禁止当 clue 级 error 吞掉后继续。 */
export class InsufficientBalanceAbortError extends Error {
  readonly code = 'insufficient_balance' as const
  constructor(detail: string) {
    super(`insufficient_balance:${detail}`)
    this.name = 'InsufficientBalanceAbortError'
  }
}

export function isInsufficientBalanceError(error: unknown): boolean {
  if (error instanceof InsufficientBalanceAbortError) return true
  const msg = error instanceof Error ? error.message : String(error)
  return /insufficient_balance/i.test(msg)
}

/** 墙钟毫秒（不受 Date 冻结影响）。 */
export function wallClockMs(): number {
  return Number(process.hrtime.bigint() / 1_000_000n)
}
