/**
 * Vite alias：@/infrastructure/indexeddb/memory-notes-meta-repository
 */

import { countEvalNotesByOwner } from './eval-notes-store'

class EvalMemoryNotesMetaRepository {
  async getMeta(ownerId: string): Promise<{ itemCount: number } | null> {
    const itemCount = countEvalNotesByOwner(ownerId)
    return { itemCount }
  }

  async clearOwnerMeta(): Promise<void> {}

  async commitRunCursor(): Promise<void> {}

  async readRunCursor(): Promise<null> {
    return null
  }

  async recordCompileUsage(): Promise<void> {}

  /** 命题命中计数：评测内存 stub 空实现（不挡 Recall） */
  async recordNoteHit(
    _ownerId: string,
    _noteId: string,
    _matchKind: 'literal' | 'semantic' = 'literal'
  ): Promise<void> {}

  async markEmptyCompileSource(
    _ownerId: string,
    _sourceMemoryItemId: string,
    _sourceUpdatedAt: string
  ): Promise<void> {}
}

export const memoryNotesMetaRepository = new EvalMemoryNotesMetaRepository()
