/**
 * 2B-0 Workers AI 探针客户端：经 wrangler getPlatformProxy → env.AI.run。
 * 非生产路径；禁止进 background / handlers。
 *
 * 注意：须在 **Node** 下运行（Bun 忽略 undici dispatcher，remote AI binding 会失败）。
 */

import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { getPlatformProxy } from 'wrangler'

const RERANKER_MODEL = '@cf/baai/bge-reranker-base'

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(__dirname, '../../../../../')
const wranglerConfig = resolve(repoRoot, 'worker/wrangler.toml')

if (typeof process !== 'undefined' && process.versions?.bun) {
  console.warn(
    '[reranker-2b0] 检测到 Bun：remote AI binding 通常不可用。请用 node 跑 probe/calibrate。'
  )
}

/** @type {Awaited<ReturnType<typeof getPlatformProxy>> | null} */
let proxy = null

export async function getAiEnv() {
  if (!proxy) {
    proxy = await getPlatformProxy({ configPath: wranglerConfig })
  }
  return proxy.env
}

export async function disposeAiEnv() {
  if (!proxy) return
  const p = proxy
  proxy = null
  // remote proxy dispose 偶发挂起；限时后放弃，避免探针进程僵死
  await Promise.race([
    p.dispose().catch(() => undefined),
    new Promise(resolve => setTimeout(resolve, 3000))
  ])
}

/**
 * @param {string} query
 * @param {string[]} texts
 * @param {{ topK?: number, timeoutMs?: number }} [opts]
 */
export async function runReranker(query, texts, opts = {}) {
  const topK = opts.topK ?? texts.length
  const timeoutMs = opts.timeoutMs ?? 15_000
  const env = await getAiEnv()
  const contexts = texts.map(text => ({ text }))
  const started = Date.now()
  /** @type {{ timedOut: boolean, error?: string, response?: { id?: number, score?: number }[], meta?: unknown, latencyMs: number, raw?: unknown }} */
  const out = { timedOut: false, latencyMs: 0 }

  const maxAttempts = 3
  let lastErr = null
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const attemptStarted = Date.now()
    try {
      const result = await Promise.race([
        env.AI.run(RERANKER_MODEL, {
          query,
          contexts,
          top_k: Math.max(1, Math.min(topK, texts.length))
        }),
        new Promise((_, reject) => {
          setTimeout(() => reject(new Error('reranker_timeout')), timeoutMs)
        })
      ])
      out.latencyMs = Date.now() - started
      out.raw = result
      out.response = result?.response ?? []
      out.meta = result?.meta
      out.attempts = attempt
      return out
    } catch (err) {
      lastErr = err
      const msg = err instanceof Error ? err.message : String(err)
      const transient =
        msg === 'reranker_timeout' ||
        /Network connection|TLS handshake|ECONNRESET|fetch failed/i.test(msg)
      if (!transient || attempt === maxAttempts) {
        out.latencyMs = Date.now() - started
        out.attempts = attempt
        if (msg === 'reranker_timeout') {
          out.timedOut = true
          out.error = msg
        } else {
          out.error = msg
        }
        return out
      }
      // 短暂退避后重试
      await new Promise(r => setTimeout(r, 200 * attempt + (Date.now() - attemptStarted) * 0))
    }
  }
  out.latencyMs = Date.now() - started
  out.error = lastErr instanceof Error ? lastErr.message : String(lastErr)
  return out
}

export { RERANKER_MODEL, wranglerConfig, repoRoot }
