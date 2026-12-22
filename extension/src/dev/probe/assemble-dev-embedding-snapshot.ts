/**
 * DEV-only：真库 live MemoryItem 快照组装（含 clues.embedding 原样）。
 * 纯函数；不写库、不剥向量、不补算。生产包不得引用本模块（见 prod-strip 契约）。
 */

import type { MemoryItem } from '@/core/memory/memory-item'

/** DEV 导出专用 schema 标记（生产产物不得出现此字面）。 */
export const DEV_EMBEDDING_SNAPSHOT_SCHEMA = 'yiveno-dev-embedding-snapshot/v1' as const

/** 快照分计（与 Probe / 消融口径对齐）。 */
export type DevEmbeddingSnapshotCounts = {
  /** live 条数 */
  total: number
  /** type=bookmark */
  bookmarks: number
  /** type=text_excerpt */
  excerpts: number
  /** 无可用 embedding 数组的 live 条数 */
  missingEmbedding: number
}

/** 含 embedding 的 DEV 真库快照（只读导出面）。 */
export type DevEmbeddingSnapshot = {
  schema: typeof DEV_EMBEDDING_SNAPSHOT_SCHEMA
  exportedAt: string
  ownerId: string
  counts: DevEmbeddingSnapshotCounts
  /** live 全字段原样（含 clues.embedding*） */
  items: MemoryItem[]
}

/** 条目是否带可用向量（与语义根因探针 hasEmbedding 同口径）。 */
export function memoryItemHasEmbedding(item: MemoryItem): boolean {
  const embedding = item.clues.embedding
  return Array.isArray(embedding) && embedding.length > 0
}

/** live 判定：与 repository 默认 listAllByOwnerId（includeDeleted=false）一致。 */
export function isLiveMemoryItem(item: MemoryItem): boolean {
  return item.deletedAt == null
}

/**
 * 从已读条目组装快照（纯函数）。
 * - 再滤一遍 live，防调用方误传软删
 * - 不改入参数组或条目字段；items 为 live 子集浅拷贝数组，元素为原引用
 */
export function assembleDevEmbeddingSnapshot(input: {
  ownerId: string
  items: readonly MemoryItem[]
  /** 可注入以便单测稳定 */
  exportedAt?: string
}): DevEmbeddingSnapshot {
  const live = input.items.filter(isLiveMemoryItem)
  let bookmarks = 0
  let excerpts = 0
  let missingEmbedding = 0
  for (const item of live) {
    if (item.type === 'bookmark') {
      bookmarks += 1
    } else if (item.type === 'text_excerpt') {
      excerpts += 1
    }
    if (!memoryItemHasEmbedding(item)) {
      missingEmbedding += 1
    }
  }
  return {
    schema: DEV_EMBEDDING_SNAPSHOT_SCHEMA,
    exportedAt: input.exportedAt ?? new Date().toISOString(),
    ownerId: input.ownerId,
    counts: {
      total: live.length,
      bookmarks,
      excerpts,
      missingEmbedding
    },
    items: [...live]
  }
}

/** 本地下载文件名：yiveno-dev-embedding-snapshot-YYYYMMDD-HHmmss.json */
export function devEmbeddingSnapshotFilename(now: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  return `yiveno-dev-embedding-snapshot-${stamp}.json`
}
