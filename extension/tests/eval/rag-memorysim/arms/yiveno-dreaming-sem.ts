/**
 * Arm-Yiveno-Dreaming-Sem：Current 全管线 + 真实 bge-m3 命题语义复用。
 * 开关仅在 eval stub 内翻开；manifest 声明。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import type { MemoryNoteRecord } from '@/infrastructure/indexeddb/memory-notes-types'
import { runYivenoCurrentClue } from './yiveno-current'
import {
  setEvalDreamingSwitches,
  resetEvalDreamingSwitches
} from '../stubs/eval-dreaming-constants'
import {
  clearEvalNotesStore,
  setEvalNoteEmbeddings,
  setEvalNotesForOwner,
  setEvalOwnerId
} from '../stubs/eval-notes-store'
import type { ArmClueOutput, FrozenClue } from '../types'

export async function runYivenoDreamingSemClue(input: {
  clue: FrozenClue
  corpus: readonly MemoryItem[]
  ownerId: string
  notes: readonly MemoryNoteRecord[]
  embeddings: readonly {
    id: string
    embedding: number[]
    ownerId: string
    sourceMemoryItemId: string
    inputText: string
  }[]
  cacheHit?: boolean
}): Promise<ArmClueOutput> {
  clearEvalNotesStore()
  setEvalOwnerId(input.ownerId)
  setEvalNotesForOwner(input.ownerId, input.notes)
  setEvalNoteEmbeddings(input.embeddings)
  setEvalDreamingSwitches({ preferReadEnabled: true, semanticNoteMatchEnabled: true })
  try {
    const out = await runYivenoCurrentClue({
      clue: input.clue,
      corpus: input.corpus,
      ...(input.cacheHit !== undefined ? { cacheHit: input.cacheHit } : {})
    })
    return { ...out, arm: 'yiveno_dreaming_sem' }
  } finally {
    resetEvalDreamingSwitches()
    setEvalOwnerId(null)
    clearEvalNotesStore()
  }
}
