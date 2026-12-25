import {
  CAPTURE_NOTE_PENDING_STORAGE_KEY,
  CaptureNotePendingStateSchema,
  type CaptureNotePendingEntry,
  type CaptureNotePendingState
} from '@/core/memory/capture-note-pending'
import {
  readChromeStorageSession,
  removeChromeStorageSession,
  writeChromeStorageSession
} from '@/infrastructure/storage/chrome-storage-session'

async function readState(): Promise<CaptureNotePendingState> {
  const state = await readChromeStorageSession(
    CAPTURE_NOTE_PENDING_STORAGE_KEY,
    CaptureNotePendingStateSchema
  )
  return state ?? { entries: [] }
}

async function writeState(state: CaptureNotePendingState): Promise<void> {
  if (state.entries.length === 0) {
    await removeChromeStorageSession(CAPTURE_NOTE_PENDING_STORAGE_KEY)
    return
  }
  await writeChromeStorageSession(CAPTURE_NOTE_PENDING_STORAGE_KEY, state)
}

/** 登记捕获附注半写（同 memoryItemId 覆盖）。 */
export async function enqueuePendingCaptureNote(
  entry: Omit<CaptureNotePendingEntry, 'createdAt'> & { createdAt?: string }
): Promise<void> {
  const state = await readState()
  const nextEntry: CaptureNotePendingEntry = {
    ownerId: entry.ownerId,
    memoryItemId: entry.memoryItemId,
    note: entry.note,
    duplicate: entry.duplicate,
    createdAt: entry.createdAt ?? new Date().toISOString()
  }
  const rest = state.entries.filter(e => e.memoryItemId !== nextEntry.memoryItemId)
  await writeState({ entries: [...rest, nextEntry] })
}

/** 列出全部待恢复附注。 */
export async function listPendingCaptureNotes(): Promise<readonly CaptureNotePendingEntry[]> {
  return (await readState()).entries
}

/** 移除已恢复的 memoryItemId。 */
export async function removePendingCaptureNote(memoryItemId: string): Promise<void> {
  const state = await readState()
  await writeState({
    entries: state.entries.filter(e => e.memoryItemId !== memoryItemId)
  })
}

/** 测试 / 清会话：整 key 删除。 */
export async function clearPendingCaptureNotes(): Promise<void> {
  await removeChromeStorageSession(CAPTURE_NOTE_PENDING_STORAGE_KEY)
}
