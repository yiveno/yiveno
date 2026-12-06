/**
 * Arm-Yiveno-MemorySim：Current 全管线 + 可追溯记忆模拟召回锚。
 * 锚只作命题样 note 参与排序/佐证，不生成新事实文本进入结果。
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

export async function runYivenoMemorySimClue(input: {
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
  // 锚走同一 prefer-read + 语义匹配通路（eval 内显式开启）
  setEvalDreamingSwitches({ preferReadEnabled: true, semanticNoteMatchEnabled: true })
  try {
    const out = await runYivenoCurrentClue({
      clue: input.clue,
      corpus: input.corpus,
      ...(input.cacheHit !== undefined ? { cacheHit: input.cacheHit } : {})
    })
    return { ...out, arm: 'yiveno_memory_sim' }
  } finally {
    resetEvalDreamingSwitches()
    setEvalOwnerId(null)
    clearEvalNotesStore()
  }
}
