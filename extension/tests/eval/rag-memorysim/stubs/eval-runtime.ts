/**
 * Yiveno-Current stub 运行时态：Bearer + 真实 embed 函数（由 runner 注入）。
 */

import { RAG_MS_EMBED_MODEL } from '../constants'

export type EvalRuntime = {
  accessToken: string
  apiBase: string
  embedTexts: (texts: readonly string[]) => Promise<number[][]>
  embedCallCount: number
}

let runtime: EvalRuntime | null = null

export function setEvalRuntime(next: Omit<EvalRuntime, 'embedCallCount'>): void {
  runtime = { ...next, embedCallCount: 0 }
}

/** 长跑中 JWT 过期后热更新 Bearer（保留 embed 计数）。 */
export function patchEvalAccessToken(accessToken: string): void {
  if (!runtime) throw new Error('eval_runtime_not_set')
  runtime.accessToken = accessToken
}

export function getEvalRuntime(): EvalRuntime {
  if (!runtime) throw new Error('eval_runtime_not_set')
  return runtime
}

export function clearEvalRuntime(): void {
  runtime = null
}

export async function runtimeEmbedTexts(texts: readonly string[]): Promise<{
  model: string
  dim: number
  embeddings: number[][]
}> {
  const rt = getEvalRuntime()
  rt.embedCallCount += 1
  const embeddings = await rt.embedTexts(texts)
  const dim = embeddings[0]?.length ?? 0
  return { model: RAG_MS_EMBED_MODEL, dim, embeddings }
}
