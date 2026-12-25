import { z } from 'zod'

/** 捕获附注半写待恢复（session；SW 重启可续）。 */
export const CAPTURE_NOTE_PENDING_STORAGE_KEY = 'yiveno:capture_note_pending' as const

export const CaptureNotePendingEntrySchema = z.object({
  ownerId: z.string().min(1),
  memoryItemId: z.string().min(1),
  note: z.string().min(1),
  duplicate: z.boolean(),
  createdAt: z.string().datetime()
})

export const CaptureNotePendingStateSchema = z.object({
  entries: z.array(CaptureNotePendingEntrySchema).default([])
})

export type CaptureNotePendingEntry = z.infer<typeof CaptureNotePendingEntrySchema>
export type CaptureNotePendingState = z.infer<typeof CaptureNotePendingStateSchema>
