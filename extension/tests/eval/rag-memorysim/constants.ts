/**
 * rag-memorysim E1 常量：冻结口径与路径（仅 harness）。
 */

import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))

/** user-sim 冻结种子（与 dreaming-reuse 同口径）。 */
export const RAG_MS_CORPUS_SEED = 42 as const
export const RAG_MS_END_ISO = '2026-11-28' as const
export const RAG_MS_NOW_MS = Date.parse(`${RAG_MS_END_ISO}T12:00:00Z`)

/** 开发/留出分层切分种子。 */
export const RAG_MS_SPLIT_SEED = 20261204 as const

/** 真实 bge-m3（与生产 WORKER_EMBEDDING_MODEL 对齐）。 */
export const RAG_MS_EMBED_MODEL = '@cf/baai/bge-m3' as const

/** RAG-Strong / Yiveno 理解层模型。 */
export const RAG_MS_LLM_MODEL = 'deepseek-flash' as const
export const RAG_MS_LLM_TEMPERATURE = 0 as const

export const RAG_MS_ROOT = here
export const RAG_MS_FROZEN_DIR = resolve(here, 'frozen')
export const RAG_MS_RUNS_DIR = resolve(here, 'runs')
export const RAG_MS_EMBED_CACHE_PATH = resolve(here, 'runs', 'embed-cache.json')
export const RAG_MS_LLM_CACHE_PATH = resolve(here, 'runs', 'llm-cache.json')

export const RAG_MS_ARMS = ['rag_base', 'rag_strong', 'yiveno_current', 'yiveno_core'] as const

export type RagMsArmId = (typeof RAG_MS_ARMS)[number]

/** 评测分档（E1-03）。 */
export type RagMsStratum =
  'exact' | 'semi-vague' | 'vague-associative' | 'false-memory' | 'negative'

/** false-memory 五类变换。 */
export const RAG_MS_FALSE_MEMORY_TRANSFORMS = [
  'author_replace',
  'source_confuse',
  'time_shift',
  'detail_drop',
  'weak_assoc'
] as const

export type RagMsFalseMemoryTransform = (typeof RAG_MS_FALSE_MEMORY_TRANSFORMS)[number]
