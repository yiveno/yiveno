/**
 * 捕获附注半写恢复：条目已落库、附注节点失败时的 session 待办重放。
 */

import { attachCaptureNote } from '@/application/memory/note-timeline-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { logger } from '@/infrastructure/logging/logger'
import {
  listPendingCaptureNotes,
  removePendingCaptureNote
} from '@/infrastructure/storage/capture-note-pending-storage'

export type RecoverPendingCaptureNotesResult = {
  attempted: number
  recovered: number
  dropped: number
}

/** 重放 session 中半写附注；条目缺失则丢弃待办。 */
export async function recoverPendingCaptureNotes(): Promise<RecoverPendingCaptureNotesResult> {
  const pending = await listPendingCaptureNotes()
  let recovered = 0
  let dropped = 0

  for (const entry of pending) {
    try {
      const item = await memoryItemRepository.getById(entry.memoryItemId)
      if (!item || item.ownerId !== entry.ownerId) {
        await removePendingCaptureNote(entry.memoryItemId)
        dropped += 1
        continue
      }
      await attachCaptureNote({
        item,
        note: entry.note,
        duplicate: entry.duplicate
      })
      await removePendingCaptureNote(entry.memoryItemId)
      recovered += 1
    } catch (error) {
      logger.warn('Memory', '半写附注恢复失败（保留待办）', {
        memoryItemId: entry.memoryItemId,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }

  if (pending.length > 0) {
    logger.info('Memory', '半写附注恢复结束', {
      attempted: pending.length,
      recovered,
      dropped
    })
  }

  return { attempted: pending.length, recovered, dropped }
}
