/**
 * 同步分页 + 导出剥向量：机制正确性（零网络）。
 * - 分页拉全：模拟 range 页拼装，条数与 count 不一致则抛错
 * - 导出：复用 stripEmbeddingsFromBackupItems
 */

import { stripEmbeddingsFromBackupItems } from '@/application/capture/assemble-local-memory-export'
import type { MemoryItem } from '@/core/memory/memory-item'

/** 与 worker MEMORY_SYNC_PAGE_SIZE 同量级的本地页大小（机制测）。 */
export const CAPACITY_SYNC_PAGE_SIZE = 1000 as const

/**
 * 纯函数分页拉全：按稳定 id 序切页，返回全量；页拼装条数 ≠ expectedCount → 抛错。
 */
export function paginatePullAllItems(
  items: readonly MemoryItem[],
  options?: { pageSize?: number; expectedCount?: number }
): MemoryItem[] {
  const pageSize = options?.pageSize ?? CAPACITY_SYNC_PAGE_SIZE
  const expected = options?.expectedCount ?? items.length
  const sorted = [...items].sort((a, b) => {
    const t = b.updatedAt.localeCompare(a.updatedAt)
    if (t !== 0) return t
    return b.id.localeCompare(a.id)
  })
  if (sorted.length !== expected) {
    throw new Error(
      `memory_pull_count_mismatch: expected=${expected} actual_source=${sorted.length}`
    )
  }
  const out: MemoryItem[] = []
  for (let from = 0; from < expected; from += pageSize) {
    const page = sorted.slice(from, Math.min(from + pageSize, expected))
    out.push(...page)
  }
  if (out.length !== expected) {
    throw new Error(`memory_pull_count_mismatch: expected=${expected} actual=${out.length}`)
  }
  return out
}

/** 导出剥向量：成功且无 embedding* 残留。 */
export function exportStripEmbeddingsOk(items: readonly MemoryItem[]): {
  stripped: MemoryItem[]
  ok: boolean
  residualWithEmbedding: number
} {
  const stripped = stripEmbeddingsFromBackupItems(items)
  const residualWithEmbedding = stripped.filter(
    item =>
      item.clues.embedding != null ||
      item.clues.embeddingModel != null ||
      item.clues.embeddingDim != null
  ).length
  return { stripped, ok: residualWithEmbedding === 0, residualWithEmbedding }
}

export type CapacitySyncExportMechReport = {
  pullCount: number
  pullOk: boolean
  pullError: string | null
  exportOk: boolean
  exportResidual: number
  exportDurationMs: number
  pullDurationMs: number
}

/** 对摘录子集跑机制测（默认要 5000 条摘录）。 */
export function runSyncExportMechanism(input: {
  items: readonly MemoryItem[]
  excerptTarget?: number
}): CapacitySyncExportMechReport {
  const excerpts = input.items.filter(i => i.type === 'text_excerpt')
  const target = input.excerptTarget ?? 5000
  const sample = excerpts.length >= target ? excerpts.slice(0, target) : excerpts

  const pullStarted = Date.now()
  let pullOk = true
  let pullError: string | null = null
  let pullCount = 0
  try {
    const pulled = paginatePullAllItems(sample, { expectedCount: sample.length })
    pullCount = pulled.length
    if (sample.length >= target && pullCount !== target) {
      pullOk = false
      pullError = `expected ${target} got ${pullCount}`
    }
  } catch (error) {
    pullOk = false
    pullError = error instanceof Error ? error.message : String(error)
  }
  const pullDurationMs = Date.now() - pullStarted

  const exportStarted = Date.now()
  const { ok, residualWithEmbedding } = exportStripEmbeddingsOk(sample)
  const exportDurationMs = Date.now() - exportStarted

  return {
    pullCount,
    pullOk,
    pullError,
    exportOk: ok,
    exportResidual: residualWithEmbedding,
    exportDurationMs,
    pullDurationMs
  }
}
