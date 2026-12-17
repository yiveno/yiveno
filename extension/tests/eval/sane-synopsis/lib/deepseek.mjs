/**
 * SANE synopsis 探针：直连 DeepSeek Chat Completions。
 * 禁止进 background / handlers；key 只经 load-env 注入，绝不打印。
 */

/**
 * @typedef {{
 *   role: 'system'|'user'|'assistant',
 *   content: string
 * }} ChatMessage
 */

/**
 * @typedef {{
 *   ok: boolean,
 *   text?: string,
 *   latencyMs: number,
 *   promptTokens: number|null,
 *   completionTokens: number|null,
 *   totalTokens: number|null,
 *   error?: string,
 *   timedOut?: boolean,
 *   model: string
 * }} CompleteResult
 */

const DEFAULT_MODEL = 'deepseek-flash'
const DEFAULT_TIMEOUT_MS = 45_000

function resolveUrl() {
  const base = (process.env.DEEPSEEK_API_BASE?.trim() || 'https://api.deepseek.com').replace(
    /\/$/,
    ''
  )
  return `${base}/chat/completions`
}

/**
 * @param {ChatMessage[]} messages
 * @param {{
 *   model?: string,
 *   temperature?: number,
 *   maxTokens?: number,
 *   timeoutMs?: number,
 *   disableThinking?: boolean
 * }} [opts]
 * @returns {Promise<CompleteResult>}
 */
export async function completeJson(messages, opts = {}) {
  const apiKey = process.env.DEEPSEEK_API_KEY?.trim()
  const model = opts.model ?? process.env.DEEPSEEK_MODEL?.trim() ?? DEFAULT_MODEL
  const temperature = opts.temperature ?? 0
  // 关 thinking 后 256 足够 JSON top-5；若未关，flash 会把额度耗在 reasoning
  const maxTokens = opts.maxTokens ?? 512
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const disableThinking = opts.disableThinking ?? true
  /** @type {CompleteResult} */
  const out = {
    ok: false,
    latencyMs: 0,
    promptTokens: null,
    completionTokens: null,
    totalTokens: null,
    model
  }
  if (!apiKey) {
    out.error = 'DEEPSEEK_API_KEY_missing'
    return out
  }

  const started = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    /** @type {Record<string, unknown>} */
    const payload = {
      model,
      temperature,
      max_tokens: maxTokens,
      response_format: { type: 'json_object' },
      messages
    }
    // deepseek-flash（V4.1-Flash-1214）默认带 reasoning；探针结构化输出需关掉
    if (disableThinking) {
      payload.thinking = { type: 'disabled' }
    }
    const response = await fetch(resolveUrl(), {
      method: 'POST',
      headers: {
        authorization: `Bearer ${apiKey}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    })
    const body = await response.json().catch(() => null)
    out.latencyMs = Date.now() - started
    if (
      body &&
      typeof body === 'object' &&
      'usage' in body &&
      body.usage &&
      typeof body.usage === 'object'
    ) {
      const u = /** @type {Record<string, unknown>} */ (body.usage)
      out.promptTokens = typeof u.prompt_tokens === 'number' ? u.prompt_tokens : null
      out.completionTokens = typeof u.completion_tokens === 'number' ? u.completion_tokens : null
      out.totalTokens = typeof u.total_tokens === 'number' ? u.total_tokens : null
    }
    if (!response.ok) {
      const err =
        body && typeof body === 'object' && 'error' in body
          ? JSON.stringify(/** @type {{ error: unknown }} */ (body).error)
          : `http_${response.status}`
      out.error = err
      return out
    }
    const text =
      body &&
      typeof body === 'object' &&
      'choices' in body &&
      Array.isArray(body.choices) &&
      typeof body.choices[0]?.message?.content === 'string'
        ? String(body.choices[0].message.content).trim()
        : ''
    if (!text) {
      out.error = 'empty_response'
      return out
    }
    out.ok = true
    out.text = text
    return out
  } catch (err) {
    out.latencyMs = Date.now() - started
    const msg = err instanceof Error ? err.message : String(err)
    if (/aborted|AbortError/i.test(msg)) {
      out.timedOut = true
      out.error = 'timeout'
    } else {
      out.error = msg
    }
    return out
  } finally {
    clearTimeout(timer)
  }
}

/**
 * @param {{ promptTokens: number, completionTokens: number }} usage
 */
export function estimateCostUsd(usage) {
  const inPerM = Number(process.env.DEEPSEEK_PRICE_IN_PER_M ?? 0.14)
  const outPerM = Number(process.env.DEEPSEEK_PRICE_OUT_PER_M ?? 0.28)
  return (usage.promptTokens / 1e6) * inPerM + (usage.completionTokens / 1e6) * outPerM
}

export { DEFAULT_MODEL, DEFAULT_TIMEOUT_MS }
