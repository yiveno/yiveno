/**
 * 容量压测 embedding：复用 hybrid-fake-embedding 算法，维度升到生产 1024。
 *
 * 已知差异（相对真实 bge-m3；既有 eval 结论两轨近乎一致，仅作机制证据）：
 * - fake = 文本 hash → mulberry32 展开 → L2 归一；无真实语义流形。
 * - 同 cluster 共享锚混入（0.25）模拟簇内语义拥挤；跨簇正交性靠不同 hash。
 * - 不得调用 hosted / 付费 embedding API。
 */

import { makeFakeEmbedding } from '../hybrid-fake-embedding'
import {
  CAPACITY_EMBEDDING_DIM,
  CAPACITY_EMBEDDING_MODEL,
  CAPACITY_FAKE_EMBED_STRATEGY
} from './constants'

export type CapacityEmbeddingMeta = {
  model: typeof CAPACITY_EMBEDDING_MODEL
  dim: typeof CAPACITY_EMBEDDING_DIM
  strategy: typeof CAPACITY_FAKE_EMBED_STRATEGY
  note: string
}

export const CAPACITY_EMBEDDING_META: CapacityEmbeddingMeta = {
  model: CAPACITY_EMBEDDING_MODEL,
  dim: CAPACITY_EMBEDDING_DIM,
  strategy: CAPACITY_FAKE_EMBED_STRATEGY,
  note:
    '优先复用 tests/eval/hybrid-fake-embedding 的 makeFakeEmbedding；dim=1024 与生产 number[] 同形。' +
    '已知差异：无真实语义；簇内靠 shared anchor 混入制造近邻拥挤。既有 hybrid/user-sim 结论：fake 与 bge-m3 两轨排序近乎一致，本批仅作机制证据。'
}

/** 簇内条目向量：own(aspect) 0.75 + cluster shared 0.25。 */
export function capacityItemEmbedding(clusterEmbedAnchor: string, aspect: string): number[] {
  const own = makeFakeEmbedding(`${clusterEmbedAnchor}::${aspect}`, CAPACITY_EMBEDDING_DIM)
  const shared = makeFakeEmbedding(`${clusterEmbedAnchor}::shared`, CAPACITY_EMBEDDING_DIM)
  const mixed = own.map((v, i) => v * 0.75 + (shared[i] ?? 0) * 0.25)
  const norm = Math.sqrt(mixed.reduce((s, v) => s + v * v, 0)) || 1
  return mixed.map(v => v / norm)
}

/** 线索 / 查询向量：与目标 aspect 对齐时余弦接近 1。 */
export function capacityQueryEmbedding(embeddingAnchor: string): number[] {
  return makeFakeEmbedding(embeddingAnchor, CAPACITY_EMBEDDING_DIM)
}
