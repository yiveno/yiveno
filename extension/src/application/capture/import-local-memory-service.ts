/**
 * 本地 Backup 恢复（merge/upsert · newer-wins · 含 L3）。
 */

import {
  LocalMemoryBackupParseError,
  parseLocalMemoryBackup
} from '@/core/memory/parse-local-memory-export'
import type { LocalMemoryImportErrorCode } from '@/core/memory/local-memory-import-error'
import { MemoryItemSchema, type MemoryItem } from '@/core/memory/memory-item'
import { PortraitFactRecordSchema } from '@/core/portrait/portrait-facts'
import { PortraitTombstoneRecordSchema } from '@/core/portrait/portrait-tombstone'
import { UserPreferenceRecordSchema } from '@/core/preferences/user-preference'
import { ensureCanonicalUserPreference } from '@/application/preferences/ensure-canonical-user-preference'
import { invalidateBookmarkSyncAlignmentCache } from '@/application/memory/bookmark-sync-alignment-cache'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryNotesMetaRepository } from '@/infrastructure/indexeddb/memory-notes-meta-repository'
import { memoryNotesRepository } from '@/infrastructure/indexeddb/memory-notes-repository'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import {
  buildMemoryNoteId,
  MemoryNoteRecordSchema,
  MemoryNotesMetaSchema,
  parsePropositionIndexFromNoteId,
  splitNoteHitKey,
  type MemoryNoteRecord,
  type MemoryNotesMeta
} from '@/infrastructure/indexeddb/memory-notes-types'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'
import { bumpMemoryVaultRevision } from '@/infrastructure/storage/memory-vault-revision-storage'

/** 再导出：既有单测 / 调用方仍可从本模块导入。 */
export { parsePropositionIndexFromNoteId, splitNoteHitKey }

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
}

let importInFlight: Promise<LocalMemoryImportResult> | null = null

function mapParseError(error: unknown): LocalMemoryImportError {
  if (error instanceof LocalMemoryBackupParseError) {
    return new LocalMemoryImportError(error.errorCode)
  }
  if (error instanceof LocalMemoryImportError) {
    return error
  }
  return new LocalMemoryImportError('LOCAL_IMPORT_FAILED')
}

/** 导入本地 Backup JSON（Settings 恢复）。 */
export async function importLocalMemoryBackup(input: {
  content: string
}): Promise<LocalMemoryImportResult> {
  if (importInFlight) {
    throw new LocalMemoryImportError('LOCAL_IMPORT_IN_PROGRESS')
  }

  importInFlight = runImport(input).finally(() => {
    importInFlight = null
  })
  return importInFlight
}

async function runImport(input: { content: string }): Promise<LocalMemoryImportResult> {
  const startedAt = flowStart('Import', '开始恢复本地 Backup')
  try {
    const parsed = parseLocalMemoryBackup(input.content)
    if (
      parsed.items.length === 0 &&
      parsed.memoryNotes.length === 0 &&
      parsed.preferences.length === 0 &&
      parsed.portraitFacts.length === 0
    ) {
      throw new LocalMemoryImportError('LOCAL_IMPORT_EMPTY')
    }

    const currentOwnerId = await getCurrentOwnerId()
    const reown = parsed.ownerId !== currentOwnerId

    const localItems = await memoryItemRepository.listAllByOwnerId(currentOwnerId, {
      includeDeleted: true
    })
    const localById = new Map(localItems.map(item => [item.id, item]))

    let restoredItems = 0
    let skippedItems = 0
    const itemsToPut: MemoryItem[] = []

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
      const fileItem = itemParsed.data
      const local = localById.get(fileItem.id)
      if (local != null && local.updatedAt > fileItem.updatedAt) {
        skippedItems += 1
        continue
      }
      itemsToPut.push(fileItem)
      restoredItems += 1
    }

    if (itemsToPut.length > 0) {
      await memoryItemRepository.putMany(itemsToPut)
      for (const item of itemsToPut) {
        localById.set(item.id, item)
      }
    }

    // 恢复后条目集合（含软删）— 孤儿门：源须在此集合
    const restoredSourceIds = new Set(localById.keys())

    let restoredNotes = 0
    let skippedNotes = 0
    const noteIdRemap = new Map<string, string>()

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

      const nextId = reown
        ? buildMemoryNoteId(currentOwnerId, fileNote.sourceMemoryItemId, propositionIndex)
        : fileNote.id
      if (reown) {
        noteIdRemap.set(fileNote.id, nextId)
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
        reown,
        noteIdRemap
      })
    }

    // v2：亲写偏好 / 画像事实 — merge · newer-wins（与条目同语义）
    if (parsed.preferences.length > 0) {
      const prefsToPut = []
      for (const raw of parsed.preferences) {
        const withOwner =
          typeof raw === 'object' && raw != null
            ? { ...(raw as Record<string, unknown>), ownerId: currentOwnerId }
            : raw
        const prefParsed = UserPreferenceRecordSchema.safeParse(withOwner)
        if (!prefParsed.success) {
          continue
        }
        const local = await userPreferencesRepository.getById(prefParsed.data.id)
        if (local != null && local.updatedAt > prefParsed.data.updatedAt) {
          continue
        }
        prefsToPut.push(prefParsed.data)
      }
      if (prefsToPut.length > 0) {
        await userPreferencesRepository.putMany(prefsToPut)
        // 旧 v2 多段 → 合并为一段；可与本机已有段共存后再幂等合并
        await ensureCanonicalUserPreference(currentOwnerId)
      }
    }
    if (parsed.portraitFacts.length > 0) {
      const factsToPut = []
      for (const raw of parsed.portraitFacts) {
        const withOwner =
          typeof raw === 'object' && raw != null
            ? { ...(raw as Record<string, unknown>), ownerId: currentOwnerId }
            : raw
        const factParsed = PortraitFactRecordSchema.safeParse(withOwner)
        if (!factParsed.success) {
          continue
        }
        const local = await portraitFactsRepository.getById(factParsed.data.id)
        if (local != null && local.updatedAt > factParsed.data.updatedAt) {
          continue
        }
        factsToPut.push(factParsed.data)
      }
      if (factsToPut.length > 0) {
        await portraitFactsRepository.putMany(factsToPut)
      }
    }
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
        const local = await portraitTombstonesRepository.getById(tombParsed.data.id)
        // newer-wins：较新 deletedAt 覆盖；平局备份胜
        if (local != null && local.deletedAt > tombParsed.data.deletedAt) {
          continue
        }
        tombsToPut.push(tombParsed.data)
      }
      if (tombsToPut.length > 0) {
        await portraitTombstonesRepository.putMany(tombsToPut)
      }
    }

    invalidateBookmarkSyncAlignmentCache()
    void bumpMemoryVaultRevision().catch(error => {
      logger.warn('Import', '库修订信号更新失败', error)
    })

    const result: LocalMemoryImportResult = {
      restoredItems,
      skippedItems,
      restoredNotes,
      skippedNotes
    }
    flowOk('Import', '完成', startedAt, {
      ...result,
      reown,
      fileOwnerId: parsed.ownerId,
      currentOwnerId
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
  reown: boolean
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

  let noteHitCounts = { ...metaParsed.data.noteHitCounts }
  if (input.reown) {
    const remapped: Record<string, number> = {}
    for (const [oldId, count] of Object.entries(noteHitCounts)) {
      // Phase 4.1 键为 `${noteId}#literal|#semantic`；旧格式为裸 noteId
      const { noteId: baseNoteId, suffix } = splitNoteHitKey(oldId)
      const fromMap = input.noteIdRemap.get(baseNoteId)
      if (fromMap != null) {
        remapped[fromMap + suffix] = count
        continue
      }
      // 未写入的命中键：仍按 id 三段重建到当前 owner，避免残留外号 id
      const parts = baseNoteId.split('\0')
      if (parts.length >= 3) {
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
    noteHitCounts = remapped
  }

  const itemCount = await memoryNotesRepository.countByOwner(input.currentOwnerId)
  const nextMeta: MemoryNotesMeta = {
    ...metaParsed.data,
    ownerId: input.currentOwnerId,
    noteHitCounts,
    // 游标重置，避免过期游标饿死缺口
    lastDreamRunId: null,
    lastCursor: '',
    lastRunAt: null,
    dirty: true,
    itemCount
  }
  await memoryNotesMetaRepository.putMeta(nextMeta)
}
