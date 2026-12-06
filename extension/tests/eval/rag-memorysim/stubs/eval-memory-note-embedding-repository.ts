/**
 * Vite alias：@/infrastructure/indexeddb/memory-note-embedding-repository
 */

import { getEvalNoteEmbeddings } from './eval-notes-store'

class EvalMemoryNoteEmbeddingRepository {
  async ensureReady(): Promise<void> {}

  async getById(id: string) {
    return getEvalNoteEmbeddings([id]).get(id) ?? null
  }

  async getManyByIds(ids: readonly string[]) {
    return getEvalNoteEmbeddings(ids)
  }

  async listBySource(): Promise<never[]> {
    return []
  }

  async listByOwner(): Promise<never[]> {
    return []
  }

  async putMany(): Promise<void> {}

  async deleteByIds(): Promise<void> {}
}

export const memoryNoteEmbeddingRepository = new EvalMemoryNoteEmbeddingRepository()
