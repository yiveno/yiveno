/**
 * 本地 Backup 恢复（merge/upsert · newer-wins · 含 L3）。
 * v2 画像：tombstone 先落库 → 亲写原文 → 了解清单经裁决管线回导入（不绕墓碑/质量门槛）。
 */

import {
  LocalMemoryBackupParseError,
  parseLocalMemoryBackup
} from '@/core/memory/parse-local-memory-export'
import type { LocalMemoryImportErrorCode } from '@/core/memory/local-memory-import-error'
import { MemoryItemSchema, type MemoryItem } from '@/core/memory/memory-item'
import {
  buildPortraitFactId,
  PortraitFactRecordSchema,
  type PortraitFactRecord
} from '@/core/portrait/portrait-facts'
import {
  buildPortraitTombstoneId,
  PortraitTombstoneRecordSchema
} from '@/core/portrait/portrait-tombstone'
import { extractPortraitDenialEvidence } from '@/core/portrait/portrait-user-write-contradiction'
import {
  UserPreferenceRecordSchema,
  type UserPreferenceRecord
} from '@/core/preferences/user-preference'
import { restorePortraitFactsOnImport } from '@/application/portrait/restore-portrait-facts-on-import'
import { ensureCanonicalUserPreference } from '@/application/preferences/ensure-canonical-user-preference'
import { syncPortraitContestedFromPreferenceDenials } from '@/application/preferences/sync-portrait-denial-contested'
import { invalidateBookmarkSyncAlignmentCache } from '@/application/memory/bookmark-sync-alignment-cache'
import { rollbackSyncPushWatermarksAfterImport } from '@/application/sync/rollback-sync-push-watermarks-after-import'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import { memoryNotesMetaRepository } from '@/infrastructure/indexeddb/memory-notes-meta-repository'
import { memoryNotesRepository } from '@/infrastructure/indexeddb/memory-notes-repository'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import {
  BookmarkNoteAnnotationSchema,
  buildBookmarkNoteAnnotationId,
  isBookmarkNoteTombstone
} from '@/core/memory/bookmark-note-annotation'
import {
  NoteEntrySchema,
  isCloudUnsafeNoteEntryId,
  isNulSeparatedLegacyNoteEntryId,
  pickNoteEntryLwwWinner,
  resolveRemappedNoteEntryId
} from '@/core/memory/note-entry'
import { projectAnnotationToBookmarks } from '@/application/memory/project-bookmark-note-annotation'
import { refreshNoteProjectionForAnchor } from '@/application/memory/note-timeline-service'
import { normalizeBookmarkNoteUrlKey } from '@/core/memory/bookmark-note-url-key'
import { isIndexedDbQuotaExceededError } from '@/application/memory/indexeddb-write-quota'
import { bookmarkNoteAnnotationRepository } from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import { noteEntryRepository } from '@/infrastructure/indexeddb/note-entry-repository'
import { resolveBookmarkNoteFromAnnotation } from '@/infrastructure/indexeddb/bookmark-note-projection'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import {
  buildMemoryNoteId,
  MemoryNoteRecordSchema,
  MemoryNotesMetaSchema,
  parsePropositionIndexFromNoteId,
  splitNoteHitKey,
  type MemoryNoteRecord,
  type MemoryNotesMeta
} from '@/core/dreaming/memory-notes-types'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'
import { bumpMemoryVaultRevision } from '@/infrastructure/storage/memory-vault-revision-storage'

/** 再导出：既有单测 / 调用方仍可从本模块导入。 */
export { parsePropositionIndexFromNoteId, splitNoteHitKey }

/**
 * Backup 偏好行：Zod 通过且非墓碑才可进入导入候选（owner 覆写为当前桶）。
 * newer-wins 仍由 {@link importLocalMemoryBackup} 查本机后决定。
 */
export function parseAlivePreferenceForImport(
  raw: unknown,
  ownerId: string
): UserPreferenceRecord | null {
  const withOwner =
    typeof raw === 'object' && raw != null ? { ...(raw as Record<string, unknown>), ownerId } : raw
  const prefParsed = UserPreferenceRecordSchema.safeParse(withOwner)
  if (!prefParsed.success) {
    return null
  }
  // 导入不得复活墓碑（导出亦不带墓碑；防御脏备份）
  if (prefParsed.data.deletedAt != null) {
    return null
  }
  return prefParsed.data
}

export class LocalMemoryImportError extends Error {
  readonly errorCode: LocalMemoryImportErrorCode

  constructor(errorCode: LocalMemoryImportErrorCode, message?: string) {
    super(message ?? errorCode)
    this.name = 'LocalMemoryImportError'
    this.errorCode = errorCode
  }
}

export type LocalMemoryImportResult = {
  restoredItems: number
  skippedItems: number
  restoredNotes: number
  skippedNotes: number
  /** 本批实际 put 的条目 id（Vault 导入撤销用） */
  restoredItemIds: string[]
}

let importInFlight: Promise<unknown> | null = null

function mapParseError(error: unknown): LocalMemoryImportError {
  if (error instanceof LocalMemoryBackupParseError) {
    return new LocalMemoryImportError(error.errorCode)
  }
  if (error instanceof LocalMemoryImportError) {
    return error
  }
  // P1-10：配额不足明示，禁止吞成通用 FAILED
  if (isIndexedDbQuotaExceededError(error)) {
    return new LocalMemoryImportError('LOCAL_IMPORT_QUOTA_EXCEEDED')
  }
  return new LocalMemoryImportError('LOCAL_IMPORT_FAILED')
}

/**
 * JSON / zip 共用导入锁（P1-10）：zip 全流程（含媒体）须包住，避免 backup 段结束释锁后 JSON 并发失同步。
 */
export async function withLocalMemoryImportLock<T>(run: () => Promise<T>): Promise<T> {
  if (importInFlight) {
    throw new LocalMemoryImportError('LOCAL_IMPORT_IN_PROGRESS')
  }
  const done = run().finally(() => {
    if (importInFlight === done) {
      importInFlight = null
    }
  })
  importInFlight = done
  return done as Promise<T>
}

/** 导入本地 Backup JSON（Settings 恢复）。 */
export async function importLocalMemoryBackup(input: {
  content: string
  /** 外层已持锁（zip 路径）；禁再套锁。 */
  alreadyLocked?: boolean
}): Promise<LocalMemoryImportResult> {
  if (input.alreadyLocked === true) {
    return runImport({ content: input.content })
  }
  return withLocalMemoryImportLock(() => runImport({ content: input.content }))
}

async function runImport(input: { content: string }): Promise<LocalMemoryImportResult> {
  const startedAt = flowStart('Import', '开始恢复本地 Backup')
  try {
    const parsed = parseLocalMemoryBackup(input.content)
    if (
      parsed.items.length === 0 &&
      parsed.memoryNotes.length === 0 &&
      parsed.preferences.length === 0 &&
      parsed.bookmarkNoteAnnotations.length === 0 &&
      parsed.noteEntries.length === 0 &&
      parsed.portraitFacts.length === 0 &&
      parsed.portraitTombstones.length === 0
    ) {
      throw new LocalMemoryImportError('LOCAL_IMPORT_EMPTY')
    }

    const currentOwnerId = await getCurrentOwnerId()

    const localItems = await memoryItemRepository.listAllByOwnerId(currentOwnerId, {
      includeDeleted: true
    })
    const localById = new Map(localItems.map(item => [item.id, item]))

    let restoredItems = 0
    let skippedItems = 0
    const itemsToPut: MemoryItem[] = []
    const restoredItemIds: string[] = []

    for (const raw of parsed.items) {
      const withOwner =
        typeof raw === 'object' && raw != null
          ? { ...(raw as Record<string, unknown>), ownerId: currentOwnerId }
          : raw
      const itemParsed = MemoryItemSchema.safeParse(withOwner)
      if (!itemParsed.success) {
        skippedItems += 1
        logger.warn('Import', '条目 schema 失败，跳过', {
          issues: itemParsed.error.issues.slice(0, 3)
        })
        continue
      }
      let fileItem = itemParsed.data
      const local = localById.get(fileItem.id)
      if (local != null && local.updatedAt > fileItem.updatedAt) {
        skippedItems += 1
        continue
      }
      // 保卫较新 annotation 投影：导入空/旧 clues.note 不得覆写
      if (fileItem.type === 'bookmark') {
        const { urlKey } = normalizeBookmarkNoteUrlKey(fileItem.payload.url)
        const annotation = await bookmarkNoteAnnotationRepository.getByUrlKey(
          currentOwnerId,
          urlKey
        )
        if (annotation != null && annotation.updatedAt >= fileItem.updatedAt) {
          const projected = await resolveBookmarkNoteFromAnnotation({
            ownerId: currentOwnerId,
            url: fileItem.payload.url,
            ...(fileItem.clues.note != null ? { incomingNote: fileItem.clues.note } : {})
          })
          const current = fileItem.clues.note?.trim()
          if (projected !== current && !(projected == null && !current)) {
            const nextClues = { ...fileItem.clues }
            if (projected) {
              nextClues.note = projected
            } else {
              delete nextClues.note
            }
            fileItem = { ...fileItem, clues: nextClues }
          }
        }
      }
      itemsToPut.push(fileItem)
      restoredItemIds.push(fileItem.id)
      restoredItems += 1
    }

    if (itemsToPut.length > 0) {
      await memoryItemRepository.putMany(itemsToPut)
      for (const item of itemsToPut) {
        localById.set(item.id, item)
      }
      // 导入软删版本：释放本机媒体（新导入未缓存摘录不写 refs、不静默回填）
      const softDeletedIds = itemsToPut.filter(item => item.deletedAt != null).map(item => item.id)
      if (softDeletedIds.length > 0) {
        await memoryMediaRepository.releaseMediaForMemoryItems(currentOwnerId, softDeletedIds)
      }
    }

    // 恢复后条目集合（含软删）— 孤儿门：源须在此集合
    const restoredSourceIds = new Set(localById.keys())

    let restoredNotes = 0
    let skippedNotes = 0
    const noteIdRemap = new Map<string, string>()
    let notesReowned = 0

    for (const raw of parsed.memoryNotes) {
      const noteParsed = MemoryNoteRecordSchema.safeParse(raw)
      if (!noteParsed.success) {
        skippedNotes += 1
        logger.warn('Import', '命题 schema 失败，跳过', {
          issues: noteParsed.error.issues.slice(0, 3)
        })
        continue
      }
      const fileNote = noteParsed.data
      if (!restoredSourceIds.has(fileNote.sourceMemoryItemId)) {
        skippedNotes += 1
        logger.info('Import', '孤儿命题跳过', {
          sourceMemoryItemId: fileNote.sourceMemoryItemId
        })
        continue
      }

      const propositionIndex = parsePropositionIndexFromNoteId(fileNote.id)
      if (propositionIndex == null) {
        skippedNotes += 1
        logger.warn('Import', '命题 id 无法解析序号，跳过', { id: fileNote.id })
        continue
      }

      // 按条目自身 ownerId 判 reown（多桶保全 zip 顶层 ownerId 不可靠）
      const noteNeedsReown = fileNote.ownerId !== currentOwnerId
      const nextId = noteNeedsReown
        ? buildMemoryNoteId(currentOwnerId, fileNote.sourceMemoryItemId, propositionIndex)
        : fileNote.id
      if (noteNeedsReown) {
        noteIdRemap.set(fileNote.id, nextId)
        notesReowned += 1
      }

      const record: MemoryNoteRecord = {
        ...fileNote,
        id: nextId,
        ownerId: currentOwnerId
      }

      // newer-wins：本地命题更新则跳过（平局备份胜，与条目路径一致）
      const localNote = await memoryNotesRepository.getById(nextId)
      if (localNote != null && localNote.updatedAt > record.updatedAt) {
        skippedNotes += 1
        continue
      }

      const written = await memoryNotesRepository.putNoteRecord(record)
      if (written == null) {
        skippedNotes += 1
        continue
      }
      restoredNotes += 1
    }

    if (parsed.memoryNotesMeta != null) {
      await restoreMeta({
        rawMeta: parsed.memoryNotesMeta,
        currentOwnerId,
        noteIdRemap
      })
    }

    // v2：书签附注 annotation（仅接受存活行；禁止把墓碑当存活复活）
    if (parsed.bookmarkNoteAnnotations.length > 0) {
      for (const raw of parsed.bookmarkNoteAnnotations) {
        const withOwner =
          typeof raw === 'object' && raw != null
            ? { ...(raw as Record<string, unknown>), ownerId: currentOwnerId }
            : raw
        const noteParsed = BookmarkNoteAnnotationSchema.safeParse(withOwner)
        if (!noteParsed.success) {
          continue
        }
        // 导入不得复活墓碑：跳过带 deletedAt 的行
        if (isBookmarkNoteTombstone(noteParsed.data)) {
          continue
        }
        const row = {
          ...noteParsed.data,
          ownerId: currentOwnerId,
          id: buildBookmarkNoteAnnotationId(currentOwnerId, noteParsed.data.urlKey)
        }
        const local = await bookmarkNoteAnnotationRepository.getByUrlKey(currentOwnerId, row.urlKey)
        if (local != null && local.updatedAt > row.updatedAt) {
          continue
        }
        await bookmarkNoteAnnotationRepository.put(row)
        await projectAnnotationToBookmarks(row)
      }
    }

    // v2：附注时间轴节点（按 id LWW；跨 owner 须 remap id，避免重复 · P1-10）
    if (parsed.noteEntries.length > 0) {
      const touchedAnchors = new Set<string>()
      for (const raw of parsed.noteEntries) {
        const fileOwnerId =
          typeof raw === 'object' &&
          raw != null &&
          typeof (raw as { ownerId?: unknown }).ownerId === 'string'
            ? (raw as { ownerId: string }).ownerId
            : null
        const withOwner =
          typeof raw === 'object' && raw != null
            ? { ...(raw as Record<string, unknown>), ownerId: currentOwnerId }
            : raw
        const entryParsed = NoteEntrySchema.safeParse(withOwner)
        if (!entryParsed.success) {
          continue
        }
        let row = { ...entryParsed.data, ownerId: currentOwnerId }
        // 跨 owner：仅确定性/不可上云 id 按新 owner 重算，避免同条双份；普通 UUID 保留 id
        if (
          fileOwnerId != null &&
          fileOwnerId !== currentOwnerId &&
          (isCloudUnsafeNoteEntryId(row.id) ||
            isNulSeparatedLegacyNoteEntryId(row.id) ||
            row.origin === 'legacy_excerpt_migration' ||
            row.origin === 'legacy_bookmark_migration' ||
            row.origin === 'legacy_client_synth')
        ) {
          const remappedId = await resolveRemappedNoteEntryId(row)
          row = { ...row, id: remappedId }
        }
        const local = await noteEntryRepository.getById(row.id)
        if (local != null) {
          const { localWins } = pickNoteEntryLwwWinner(row, local)
          if (!localWins) {
            continue
          }
        }
        await noteEntryRepository.put(row)
        if (row.anchorKind === 'memory_item' && row.memoryItemId) {
          touchedAnchors.add(`mi:${row.memoryItemId}`)
        } else if (row.anchorKind === 'bookmark_url' && row.urlKey && row.url) {
          touchedAnchors.add(`url:${row.urlKey}\0${row.url}`)
        }
      }
      for (const key of touchedAnchors) {
        if (key.startsWith('mi:')) {
          await refreshNoteProjectionForAnchor({
            ownerId: currentOwnerId,
            anchor: { kind: 'memory_item', memoryItemId: key.slice(3) }
          })
        } else if (key.startsWith('url:')) {
          const rest = key.slice(4)
          const sep = rest.indexOf('\0')
          const urlKey = sep >= 0 ? rest.slice(0, sep) : rest
          const url = sep >= 0 ? rest.slice(sep + 1) : rest
          await refreshNoteProjectionForAnchor({
            ownerId: currentOwnerId,
            anchor: { kind: 'bookmark_url', url, urlKey }
          })
        }
      }
    }

    // v2：亲写原文 → 墓碑 → 了解清单（裁决管线）→ 否定证据校验
    if (parsed.preferences.length > 0) {
      const prefsToPut = []
      for (const raw of parsed.preferences) {
        const pref = parseAlivePreferenceForImport(raw, currentOwnerId)
        if (pref == null) {
          continue
        }
        const local = await userPreferencesRepository.getById(pref.id)
        if (local != null && local.updatedAt > pref.updatedAt) {
          continue
        }
        prefsToPut.push(pref)
      }
      if (prefsToPut.length > 0) {
        await userPreferencesRepository.putMany(prefsToPut)
        // 旧 v2 多段 → 合并为一段；可与本机已有段共存后再幂等合并
        await ensureCanonicalUserPreference(currentOwnerId)
      }
    }

    // 墓碑须先于事实：删除抑制导入后不复活
    if (parsed.portraitTombstones.length > 0) {
      const tombsToPut = []
      for (const raw of parsed.portraitTombstones) {
        const withOwner =
          typeof raw === 'object' && raw != null
            ? { ...(raw as Record<string, unknown>), ownerId: currentOwnerId }
            : raw
        const tombParsed = PortraitTombstoneRecordSchema.safeParse(withOwner)
        if (!tombParsed.success) {
          continue
        }
        const row = {
          ...tombParsed.data,
          ownerId: currentOwnerId,
          id: buildPortraitTombstoneId(currentOwnerId, tombParsed.data.slot, tombParsed.data.value)
        }
        const local = await portraitTombstonesRepository.getById(row.id)
        // newer-wins：较新 deletedAt 覆盖；平局备份胜
        if (local != null && local.deletedAt > row.deletedAt) {
          continue
        }
        tombsToPut.push(row)
      }
      if (tombsToPut.length > 0) {
        await portraitTombstonesRepository.putMany(tombsToPut)
      }
    }

    const needPreferenceText =
      parsed.portraitFacts.length > 0 ||
      parsed.portraitDenialEvidence.length > 0 ||
      parsed.preferences.length > 0
    let preferenceText = ''
    if (needPreferenceText) {
      const preferenceRows = await userPreferencesRepository.listByOwner(currentOwnerId)
      preferenceText = [...preferenceRows]
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .map(p => p.text.trim())
        .filter(Boolean)
        .join('\n\n')
    }

    if (parsed.portraitFacts.length > 0) {
      const factsForAdjudication: PortraitFactRecord[] = []
      for (const raw of parsed.portraitFacts) {
        const withOwner =
          typeof raw === 'object' && raw != null
            ? { ...(raw as Record<string, unknown>), ownerId: currentOwnerId }
            : raw
        const factParsed = PortraitFactRecordSchema.safeParse(withOwner)
        if (!factParsed.success) {
          continue
        }
        const row: PortraitFactRecord = {
          ...factParsed.data,
          ownerId: currentOwnerId,
          id: buildPortraitFactId(currentOwnerId, factParsed.data.slot, factParsed.data.value)
        }
        const local = await portraitFactsRepository.getById(row.id)
        if (local != null && local.updatedAt > row.updatedAt) {
          continue
        }
        factsForAdjudication.push(row)
      }
      if (factsForAdjudication.length > 0) {
        const portraitRestore = await restorePortraitFactsOnImport({
          ownerId: currentOwnerId,
          facts: factsForAdjudication,
          preferenceText
        })
        logger.info('Import', '画像清单经裁决回导入', portraitRestore)
      }
    }

    // 否定证据：亲写正文承载；信封清单与 extract 对照；再扫一遍标争议
    if (preferenceText.length > 0) {
      const fromText = extractPortraitDenialEvidence(preferenceText)
      const envelopeDenialCount = parsed.portraitDenialEvidence.length
      if (envelopeDenialCount > 0 && fromText.length !== envelopeDenialCount) {
        logger.info('Import', '否定证据信封与亲写正文抽取数量不一致', {
          envelope: envelopeDenialCount,
          fromText: fromText.length
        })
      }
      await syncPortraitContestedFromPreferenceDenials({
        ownerId: currentOwnerId,
        preferenceText
      })
    }

    const pushWatermarkCandidates: string[] = itemsToPut.map(item => item.updatedAt)
    for (const raw of parsed.preferences) {
      const pref = parseAlivePreferenceForImport(raw, currentOwnerId)
      if (pref != null) {
        pushWatermarkCandidates.push(pref.updatedAt)
      }
    }
    for (const raw of parsed.bookmarkNoteAnnotations) {
      const withOwner =
        typeof raw === 'object' && raw != null
          ? { ...(raw as Record<string, unknown>), ownerId: currentOwnerId }
          : raw
      const noteParsed = BookmarkNoteAnnotationSchema.safeParse(withOwner)
      if (noteParsed.success && !isBookmarkNoteTombstone(noteParsed.data)) {
        pushWatermarkCandidates.push(noteParsed.data.updatedAt)
      }
    }
    for (const raw of parsed.noteEntries) {
      const withOwner =
        typeof raw === 'object' && raw != null
          ? { ...(raw as Record<string, unknown>), ownerId: currentOwnerId }
          : raw
      const entryParsed = NoteEntrySchema.safeParse(withOwner)
      if (entryParsed.success) {
        pushWatermarkCandidates.push(entryParsed.data.updatedAt)
      }
    }
    await rollbackSyncPushWatermarksAfterImport(pushWatermarkCandidates)

    invalidateBookmarkSyncAlignmentCache()
    void bumpMemoryVaultRevision().catch(error => {
      logger.warn('Import', '库修订信号更新失败', error)
    })

    const result: LocalMemoryImportResult = {
      restoredItems,
      skippedItems,
      restoredNotes,
      skippedNotes,
      restoredItemIds
    }
    flowOk('Import', '完成', startedAt, {
      ...result,
      notesReowned,
      fileOwnerId: parsed.ownerId,
      currentOwnerId,
      denialEvidence: parsed.portraitDenialEvidence.length
    })
    return result
  } catch (error) {
    const mapped = mapParseError(error)
    flowFail('Import', '失败', startedAt, mapped)
    throw mapped
  }
}

async function restoreMeta(input: {
  rawMeta: unknown
  currentOwnerId: string
  noteIdRemap: Map<string, string>
}): Promise<void> {
  const metaParsed = MemoryNotesMetaSchema.safeParse({
    ...(typeof input.rawMeta === 'object' && input.rawMeta != null
      ? (input.rawMeta as Record<string, unknown>)
      : {}),
    ownerId: input.currentOwnerId
  })
  if (!metaParsed.success) {
    logger.warn('Import', 'meta schema 失败，跳过 meta 恢复', {
      issues: metaParsed.error.issues.slice(0, 3)
    })
    return
  }

  // 按条目 remap 表 + 外号主键重建 noteHitCounts（多桶合并 meta 亦适用）
  const remapped: Record<string, number> = {}
  for (const [oldId, count] of Object.entries(metaParsed.data.noteHitCounts)) {
    // Phase 4.1 键为 `${noteId}#literal|#semantic`；旧格式为裸 noteId
    const { noteId: baseNoteId, suffix } = splitNoteHitKey(oldId)
    const fromMap = input.noteIdRemap.get(baseNoteId)
    if (fromMap != null) {
      remapped[fromMap + suffix] = count
      continue
    }
    const parts = baseNoteId.split('\0')
    if (parts.length >= 3 && parts[0] !== input.currentOwnerId) {
      const sourceMemoryItemId = parts[parts.length - 2]
      const index = parsePropositionIndexFromNoteId(baseNoteId)
      if (sourceMemoryItemId && index != null) {
        remapped[buildMemoryNoteId(input.currentOwnerId, sourceMemoryItemId, index) + suffix] =
          count
        continue
      }
    }
    remapped[oldId] = count
  }

  const itemCount = await memoryNotesRepository.countByOwner(input.currentOwnerId)
  const nextMeta: MemoryNotesMeta = {
    ...metaParsed.data,
    ownerId: input.currentOwnerId,
    noteHitCounts: remapped,
    // 游标重置，避免过期游标饿死缺口
    lastDreamRunId: null,
    lastCursor: '',
    lastRunAt: null,
    dirty: true,
    itemCount
  }
  await memoryNotesMetaRepository.putMeta(nextMeta)
}
