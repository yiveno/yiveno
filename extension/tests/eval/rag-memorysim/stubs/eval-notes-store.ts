/**
 * eval 内存命题 / 向量仓：供 Dreaming-Sem / MemorySim 注入，不碰 IDB。
 */

import type { MemoryNoteRecord } from '@/infrastructure/indexeddb/memory-notes-types'
import type { MemoryNoteEmbeddingLoaded } from '@/infrastructure/indexeddb/memory-note-embedding-types'
import { RAG_MS_EMBED_MODEL } from '../constants'

let notesByOwner = new Map<string, MemoryNoteRecord[]>()
let embeddingsById = new Map<string, MemoryNoteEmbeddingLoaded>()
let evalOwnerId: string | null = null

export function setEvalOwnerId(ownerId: string | null): void {
  evalOwnerId = ownerId
}

export function getEvalOwnerId(): string | null {
  return evalOwnerId
}

export function clearEvalNotesStore(): void {
  notesByOwner = new Map()
  embeddingsById = new Map()
}

export function setEvalNotesForOwner(ownerId: string, notes: readonly MemoryNoteRecord[]): void {
  notesByOwner.set(
    ownerId,
    [...notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  )
}

export function listEvalNotesByOwner(ownerId: string, limit: number): MemoryNoteRecord[] {
  const rows = notesByOwner.get(ownerId) ?? []
  return rows.slice(0, limit)
}

export function countEvalNotesByOwner(ownerId: string): number {
  return notesByOwner.get(ownerId)?.length ?? 0
}

export function setEvalNoteEmbeddings(
  rows: readonly {
    id: string
    embedding: number[]
    ownerId: string
    sourceMemoryItemId: string
    inputText: string
  }[]
): void {
  const now = new Date().toISOString()
  for (const row of rows) {
    embeddingsById.set(row.id, {
      id: row.id,
      ownerId: row.ownerId,
      sourceMemoryItemId: row.sourceMemoryItemId,
      inputText: row.inputText,
      embedding: Float32Array.from(row.embedding),
      embeddingModel: RAG_MS_EMBED_MODEL,
      embeddingDim: row.embedding.length,
      createdAt: now,
      updatedAt: now
    })
  }
}

export function getEvalNoteEmbeddings(
  ids: readonly string[]
): Map<string, MemoryNoteEmbeddingLoaded> {
  const out = new Map<string, MemoryNoteEmbeddingLoaded>()
  for (const id of ids) {
    const hit = embeddingsById.get(id)
    if (hit) out.set(id, hit)
  }
  return out
}
