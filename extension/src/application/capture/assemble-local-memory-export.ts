/**
 * 本机 Backup 组装（页面侧直读 IndexedDB，不经 sendMessage 回传全库）。
 * 导出条一律剥离 clues.embedding*（可重算）；导入侧 embedding 本就 optional。
 */

import type { LoginMigrationExportPayload } from '@/application/identity/login-migration'
import { exportLoginMigrationBackup } from '@/application/identity/login-migration'
import { ensureBookmarkNoteAnnotationBackfill } from '@/application/memory/ensure-bookmark-note-annotation-backfill'
import { stripMemoryItemEmbeddingsForUi } from '@/core/memory/strip-memory-item-embeddings-for-ui'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  getAccountBinding,
  getCurrentOwnerId
} from '@/infrastructure/identity/local-profile-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryNotesMetaRepository } from '@/infrastructure/indexeddb/memory-notes-meta-repository'
import { memoryNotesRepository } from '@/infrastructure/indexeddb/memory-notes-repository'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import { bookmarkNoteAnnotationRepository } from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import { noteEntryRepository } from '@/infrastructure/indexeddb/note-entry-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import type { BookmarkNoteAnnotation } from '@/core/memory/bookmark-note-annotation'
import { isBookmarkNoteTombstone } from '@/core/memory/bookmark-note-annotation'
import type { NoteEntry } from '@/core/memory/note-entry'
import { ensureNoteEntriesBackfill } from '@/application/memory/note-timeline-service'
import type { MemoryNoteRecord, MemoryNotesMeta } from '@/core/dreaming/memory-notes-types'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

/** 当前 owner Backup 载荷（与历史 EXPORT_LOCAL_MEMORY 成功体同构，已剥向量）。 */
export type AssembledLocalMemoryBackup = {
  ownerId: string
  items: MemoryItem[]
  memoryNotes: MemoryNoteRecord[]
  memoryNotesMeta: MemoryNotesMeta | null
  preferences: Awaited<ReturnType<typeof userPreferencesRepository.listByOwner>>
  /** 书签附注 annotation（仅存活；墓碑不当存活附注导出） */
  bookmarkNoteAnnotations: BookmarkNoteAnnotation[]
  /** 附注时间轴（含墓碑，供恢复语义） */
  noteEntries: NoteEntry[]
  portraitFacts: Awaited<ReturnType<typeof portraitFactsRepository.listByOwner>>
  portraitTombstones: Awaited<ReturnType<typeof portraitTombstonesRepository.listByOwner>>
}

/** 剥离 MemoryItem 列表上的本机向量与本地派生索引键（savedAt / activeUpdatedAt / activeSavedAt）。 */
export function stripEmbeddingsFromBackupItems(items: readonly MemoryItem[]): MemoryItem[] {
  return items.map(item => {
    const withoutEmbeddings = stripMemoryItemEmbeddingsForUi(item)
    const {
      savedAt: _dropSavedAt,
      activeUpdatedAt: _dropActiveUpdatedAt,
      activeSavedAt: _dropActiveSavedAt,
      ...rest
    } = withoutEmbeddings
    return rest
  })
}

/**
 * 页面侧组装当前 owner 整库 Backup（含软删 + L3 + v2 偏好/画像）。
 * 禁止经 chrome.runtime.sendMessage 回传全库。
 */
export async function assembleCurrentOwnerLocalMemoryBackup(): Promise<AssembledLocalMemoryBackup> {
  const startedAt = flowStart('Privacy', '页面组装 Backup')
  try {
    const ownerId = await getCurrentOwnerId()
    // 导出前先回填：未开同步时 localProfile 存量附注也须进 Backup
    await ensureBookmarkNoteAnnotationBackfill([ownerId])
    await ensureNoteEntriesBackfill([ownerId])
    const items = stripEmbeddingsFromBackupItems(
      await memoryItemRepository.listAllByOwnerId(ownerId, { includeDeleted: true })
    )
    const noteCount = await memoryNotesRepository.countByOwner(ownerId)
    const memoryNotes =
      noteCount === 0
        ? []
        : await memoryNotesRepository.listByOwnerUpdated({ ownerId, limit: noteCount })
    const memoryNotesMeta = await memoryNotesMetaRepository.getMeta(ownerId)
    const preferences = await userPreferencesRepository.listByOwner(ownerId)
    const bookmarkNoteAnnotations = (
      await bookmarkNoteAnnotationRepository.listByOwner(ownerId, { includeDeleted: true })
    ).filter(row => !isBookmarkNoteTombstone(row))
    const noteEntries = await noteEntryRepository.listByOwner(ownerId, { includeDeleted: true })
    const portraitFacts = (await portraitFactsRepository.listByOwner(ownerId)).filter(
      fact => fact.inPortrait || fact.state !== 'invalid'
    )
    const portraitTombstones = await portraitTombstonesRepository.listByOwner(ownerId)
    flowOk('Privacy', '页面组装 Backup', startedAt, {
      ownerId,
      itemCount: items.length,
      noteCount: memoryNotes.length,
      hasMeta: memoryNotesMeta != null,
      preferenceCount: preferences.length,
      bookmarkNoteAnnotationCount: bookmarkNoteAnnotations.length,
      noteEntryCount: noteEntries.length,
      portraitFactCount: portraitFacts.length,
      portraitTombstoneCount: portraitTombstones.length
    })
    return {
      ownerId,
      items,
      memoryNotes,
      memoryNotesMeta,
      preferences,
      bookmarkNoteAnnotations,
      noteEntries,
      portraitFacts,
      portraitTombstones
    }
  } catch (error) {
    flowFail('Privacy', '页面组装 Backup', startedAt, error)
    throw error
  }
}

/**
 * 页面侧组装登录残留 Export（多源桶）；已剥向量。
 * 须已登录（AccountBinding 存在）。
 */
export async function assembleLoginMigrationLocalMemoryBackup(): Promise<LoginMigrationExportPayload> {
  const binding = await getAccountBinding()
  if (!binding) {
    throw new Error('SYNC_NOT_AUTHENTICATED')
  }
  const payload = await exportLoginMigrationBackup(binding.accountId)
  return {
    ...payload,
    items: stripEmbeddingsFromBackupItems(payload.items)
  }
}
