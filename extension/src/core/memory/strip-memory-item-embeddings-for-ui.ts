/**
 * UI 消息出口：剥掉本机向量字段，避免 LIST/SEARCH 全量 IPC 撞 64MiB 上限。
 * 不改存储；云同步另有 stripLocalOnlyClueFieldsForCloud（同字段）。
 */

import type { MemoryItem } from '@/core/memory/memory-item'

/** 剥 clues.embedding / embeddingModel / embeddingDim / embeddingTextVersion；其余原样。 */
export function stripMemoryItemEmbeddingsForUi(item: MemoryItem): MemoryItem {
  const clues = { ...item.clues }
  delete clues.embedding
  delete clues.embeddingModel
  delete clues.embeddingDim
  delete clues.embeddingTextVersion
  return { ...item, clues }
}

/** 批量剥离（handler 列表出口用）。 */
export function stripMemoryItemsEmbeddingsForUi(items: readonly MemoryItem[]): MemoryItem[] {
  return items.map(stripMemoryItemEmbeddingsForUi)
}
