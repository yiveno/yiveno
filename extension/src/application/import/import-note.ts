import {
  appendNoteEntry,
  listAliveNoteEntriesForAnchor
} from '@/application/memory/note-timeline-service'
import { resolveImportCreatedAt } from '@/application/import/map-import-candidate'
import type { ImportCandidate } from '@/core/import/import-candidate'
import type { MemoryItem } from '@/core/memory/memory-item'
import { NOTE_ENTRY_ASSET_BODY_MAX } from '@/core/memory/note-entry'

export type SplitImportNoteResult = {
  selectedText: string
  timelineBody: string
  noteOverflowCount: number
}

/** 附注超出资产上限的尾部拼入正文，不丢内容。 */
export function applyImportNoteToSelectedText(
  candidate: Pick<ImportCandidate, 'text' | 'note'>
): SplitImportNoteResult {
  const rawNote = candidate.note?.trim() ?? ''
  if (!rawNote) {
    return { selectedText: candidate.text, timelineBody: '', noteOverflowCount: 0 }
  }
  if (rawNote.length <= NOTE_ENTRY_ASSET_BODY_MAX) {
    return { selectedText: candidate.text, timelineBody: rawNote, noteOverflowCount: 0 }
  }
  const timelineBody = rawNote.slice(0, NOTE_ENTRY_ASSET_BODY_MAX)
  const overflow = rawNote.slice(NOTE_ENTRY_ASSET_BODY_MAX)
  return {
    selectedText: `${candidate.text}\n\n${overflow}`,
    timelineBody,
    noteOverflowCount: 1
  }
}

/** 新条落库后写入时间轴节点。 */
export async function appendImportNoteEntry(input: {
  ownerId: string
  memoryItemId: string
  body: string
  candidateCreatedAt: string | undefined
  importNowIso: string
}): Promise<string | null> {
  const trimmed = input.body.trim()
  if (!trimmed) {
    return null
  }
  const noteCreatedAt =
    resolveImportCreatedAt(input.candidateCreatedAt, input.importNowIso) ?? input.importNowIso
  const entry = await appendNoteEntry({
    ownerId: input.ownerId,
    anchor: { kind: 'memory_item', memoryItemId: input.memoryItemId },
    body: trimmed,
    origin: 'user_capture',
    createdAt: noteCreatedAt,
    updatedAt: input.importNowIso,
    enforceClientMax: false
  })
  return entry?.id ?? null
}

/** duplicate：时间轴无同正文节点则追加；有则跳过。 */
export async function mergeImportNoteOnDuplicate(input: {
  item: MemoryItem
  noteBody: string
  candidateCreatedAt: string | undefined
  importNowIso: string
}): Promise<{ merged: boolean; noteEntryId: string | null }> {
  const trimmed = input.noteBody.trim()
  if (!trimmed || input.item.type !== 'text_excerpt') {
    return { merged: false, noteEntryId: null }
  }
  const alive = await listAliveNoteEntriesForAnchor({
    ownerId: input.item.ownerId,
    anchor: { kind: 'memory_item', memoryItemId: input.item.id }
  })
  if (alive.some(entry => (entry.body?.trim() ?? '') === trimmed)) {
    return { merged: false, noteEntryId: null }
  }
  const noteEntryId = await appendImportNoteEntry({
    ownerId: input.item.ownerId,
    memoryItemId: input.item.id,
    body: trimmed,
    candidateCreatedAt: input.candidateCreatedAt,
    importNowIso: input.importNowIso
  })
  return { merged: noteEntryId != null, noteEntryId }
}
