/**
 * 判定 owner 桶是否在指定时刻之后仍有核心资产落盘活动（含软删）。
 * 供 pending_vault_purge 启动补清跳过硬清。
 *
 * 覆盖面见 OWNER_BUCKET_PURGE_TABLE_REGISTRY 中 category=core_asset 的表。
 * 探测失败不得折叠成 false（会误放行硬清）——任一核心表抛错则整体抛错。
 */

import { bookmarkNoteAnnotationRepository } from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import { memoryNotesRepository } from '@/infrastructure/indexeddb/memory-notes-repository'
import { noteEntryRepository } from '@/infrastructure/indexeddb/note-entry-repository'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'

/** 行上 createdAt / updatedAt 任一严格晚于 afterIso。 */
function rowHasTimestampAfter(
  row: { createdAt?: string | null; updatedAt?: string | null },
  afterIso: string
): boolean {
  return (
    (typeof row.createdAt === 'string' && row.createdAt > afterIso) ||
    (typeof row.updatedAt === 'string' && row.updatedAt > afterIso)
  )
}

async function probeMemoryItems(ownerId: string, afterIso: string): Promise<boolean> {
  const candidates = await memoryItemRepository.listByOwnerUpdatedAfter(ownerId, afterIso, {
    includeDeleted: true
  })
  return candidates.some(item => rowHasTimestampAfter(item, afterIso))
}

async function probeMemoryNotes(ownerId: string, afterIso: string): Promise<boolean> {
  // listByOwnerUpdated 无 after 时全量（受 limit）；活动探测取充足上限后按双时间字段过滤
  const notes = await memoryNotesRepository.listByOwnerUpdated({
    ownerId,
    limit: 100_000
  })
  return notes.some(note => rowHasTimestampAfter(note, afterIso))
}

async function probeBookmarkNoteAnnotations(ownerId: string, afterIso: string): Promise<boolean> {
  const rows = await bookmarkNoteAnnotationRepository.listByOwner(ownerId, {
    includeDeleted: true
  })
  return rows.some(row => rowHasTimestampAfter(row, afterIso))
}

async function probeNoteEntries(ownerId: string, afterIso: string): Promise<boolean> {
  const rows = await noteEntryRepository.listByOwner(ownerId, { includeDeleted: true })
  return rows.some(row => rowHasTimestampAfter(row, afterIso))
}

async function probeUserPreferences(ownerId: string, afterIso: string): Promise<boolean> {
  const rows = await userPreferencesRepository.listByOwner(ownerId, { includeDeleted: true })
  return rows.some(row => rowHasTimestampAfter(row, afterIso))
}

async function probePortraitFacts(ownerId: string, afterIso: string): Promise<boolean> {
  const rows = await portraitFactsRepository.listByOwner(ownerId)
  return rows.some(row => rowHasTimestampAfter(row, afterIso))
}

async function probeMemoryMedia(ownerId: string, afterIso: string): Promise<boolean> {
  const refs = await memoryMediaRepository.listRefsByOwner(ownerId)
  if (refs.some(row => rowHasTimestampAfter(row, afterIso))) {
    return true
  }
  const blobs = await memoryMediaRepository.listBlobsByOwner(ownerId)
  if (blobs.some(row => typeof row.createdAt === 'string' && row.createdAt > afterIso)) {
    return true
  }
  const meta = await memoryMediaRepository.getMeta(ownerId)
  return meta != null && typeof meta.updatedAt === 'string' && meta.updatedAt > afterIso
}

const CORE_ASSET_PROBES: ReadonlyArray<{
  tableId: string
  run: (ownerId: string, afterIso: string) => Promise<boolean>
}> = [
  { tableId: 'memory_items', run: probeMemoryItems },
  { tableId: 'memory_notes', run: probeMemoryNotes },
  { tableId: 'bookmark_note_annotations', run: probeBookmarkNoteAnnotations },
  { tableId: 'note_entries', run: probeNoteEntries },
  { tableId: 'user_preferences', run: probeUserPreferences },
  { tableId: 'memory_media', run: probeMemoryMedia },
  { tableId: 'portrait_facts', run: probePortraitFacts }
]

/** 是否存在核心资产 createdAt 或 updatedAt 严格晚于 afterIso 的落盘记录。 */
export async function ownerBucketHasPersistedActivityAfter(
  ownerId: string,
  afterIso: string
): Promise<boolean> {
  let firstError: unknown = null
  for (const probe of CORE_ASSET_PROBES) {
    try {
      if (await probe.run(ownerId, afterIso)) {
        return true
      }
    } catch (error) {
      // 探测失败不得当「无活动」放行硬清；收齐后抛出，保留脏标待下次再判
      if (firstError == null) {
        firstError = error
      }
    }
  }
  if (firstError != null) {
    throw firstError
  }
  return false
}
