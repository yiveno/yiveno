/**
 * Vite alias：@/infrastructure/indexeddb/memory-notes-repository
 */

import { countEvalNotesByOwner, listEvalNotesByOwner } from './eval-notes-store'

class EvalMemoryNotesRepository {
  async ensureReady(): Promise<void> {}

  async listByOwnerUpdated(input: {
    ownerId: string
    limit: number
  }): Promise<import('@/infrastructure/indexeddb/memory-notes-types').MemoryNoteRecord[]> {
    return listEvalNotesByOwner(input.ownerId, input.limit)
  }

  async countByOwner(ownerId: string): Promise<number> {
    return countEvalNotesByOwner(ownerId)
  }

  async listBySource(): Promise<never[]> {
    return []
  }

  async getById(): Promise<null> {
    return null
  }

  async deleteBySource(): Promise<void> {}

  async putProposition(): Promise<null> {
    return null
  }

  async putNoteRecord(): Promise<null> {
    return null
  }
}

export const memoryNotesRepository = new EvalMemoryNotesRepository()
