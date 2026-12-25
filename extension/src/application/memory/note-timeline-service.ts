/**
 * 附注时间轴应用服务（ADR-034）。
 * 捕获 / 详情 CRUD / 存量回填 / 投影刷新；投影写入绝不反向生成节点。
 */

import { projectAnnotationToBookmarks } from '@/application/memory/project-bookmark-note-annotation'
import { normalizeBookmarkNoteUrlKey } from '@/core/memory/bookmark-note-url-key'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  NoteEntrySchema,
  buildLegacyBookmarkNoteEntryId,
  buildLegacyClientSynthNoteEntryId,
  buildLegacyExcerptNoteEntryId,
  isCloudUnsafeNoteEntryId,
  isNoteEntryAlive,
  isNoteEntryTombstone,
  pickLatestAliveNoteEntry,
  pickNoteEntryLwwWinner,
  resolveRemappedNoteEntryId,
  type NoteEntry,
  type NoteEntryOrigin
} from '@/core/memory/note-entry'
import { bookmarkNoteAnnotationRepository } from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import { keywordIndexRepository } from '@/infrastructure/indexeddb/keyword-index-repository'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { noteEntryRepository } from '@/infrastructure/indexeddb/note-entry-repository'
import { logger } from '@/infrastructure/logging/logger'

export type NoteTimelineAnchor =
  | { kind: 'memory_item'; memoryItemId: string }
  | { kind: 'bookmark_url'; url: string; urlKey?: string }

function newNoteEntryId(): string {
  return crypto.randomUUID()
}

/** 列出锚点存活节点（createdAt 倒序）。 */
export async function listAliveNoteEntriesForAnchor(input: {
  ownerId: string
  anchor: NoteTimelineAnchor
}): Promise<NoteEntry[]> {
  if (input.anchor.kind === 'memory_item') {
    return noteEntryRepository.listByMemoryItemId(input.ownerId, input.anchor.memoryItemId, {
      includeDeleted: false
    })
  }
  const { urlKey } = input.anchor.urlKey
    ? { urlKey: input.anchor.urlKey }
    : normalizeBookmarkNoteUrlKey(input.anchor.url)
  return noteEntryRepository.listByUrlKey(input.ownerId, urlKey, { includeDeleted: false })
}

/**
 * 刷新兼容投影：clues.note = 最近存活正文；书签另写 BookmarkNoteAnnotation。
 * 无存活 → 移除 clues.note；书签写墓碑 annotation。
 * 禁止从投影再造节点。
 */
export async function refreshNoteProjectionForAnchor(input: {
  ownerId: string
  anchor: NoteTimelineAnchor
  updatedAt?: string
}): Promise<{ latest: NoteEntry | null; projectedItemCount: number }> {
  const alive = await listAliveNoteEntriesForAnchor(input)
  const latest = pickLatestAliveNoteEntry(alive)
  const stamp = input.updatedAt ?? latest?.updatedAt ?? new Date().toISOString()

  if (input.anchor.kind === 'memory_item') {
    const item = await memoryItemRepository.getById(input.anchor.memoryItemId)
    if (item == null || item.ownerId !== input.ownerId) {
      return { latest, projectedItemCount: 0 }
    }
    const nextNote = latest?.body?.trim() || ''
    const current = item.clues.note?.trim() || ''
    if (nextNote === current) {
      return { latest, projectedItemCount: 0 }
    }
    // 投影只改 clues.note；空串表示清除字段
    await memoryItemRepository.updateNote(item.id, nextNote, stamp)
    return { latest, projectedItemCount: 1 }
  }

  const normalized = input.anchor.urlKey
    ? { urlKey: input.anchor.urlKey, url: input.anchor.url }
    : normalizeBookmarkNoteUrlKey(input.anchor.url)
  const url = normalized.url || input.anchor.url

  if (latest && isNoteEntryAlive(latest)) {
    const annotation = await bookmarkNoteAnnotationRepository.upsertAliveNote({
      ownerId: input.ownerId,
      url,
      note: latest.body,
      updatedAt: stamp,
      createdAt: latest.createdAt,
      enforceClientMax: false
    })
    const projected = await projectAnnotationToBookmarks(annotation)
    return { latest, projectedItemCount: projected }
  }

  const tombstone = await bookmarkNoteAnnotationRepository.writeTombstone({
    ownerId: input.ownerId,
    url,
    updatedAt: stamp
  })
  const projected = await projectAnnotationToBookmarks(tombstone)
  return { latest: null, projectedItemCount: projected }
}

/** 捕获 / 详情：追加一条存活节点并刷新投影。空/纯空白不建节点。 */
export async function appendNoteEntry(input: {
  ownerId: string
  anchor: NoteTimelineAnchor
  body: string
  origin: NoteEntryOrigin
  id?: string
  createdAt?: string
  updatedAt?: string
  enforceClientMax?: boolean
}): Promise<NoteEntry | null> {
  const trimmed = input.body.trim()
  if (!trimmed) {
    return null
  }

  const now = input.updatedAt ?? new Date().toISOString()
  const createdAt = input.createdAt ?? now
  const id = input.id ?? newNoteEntryId()

  let entry: NoteEntry
  if (input.anchor.kind === 'memory_item') {
    entry = await noteEntryRepository.createAlive({
      id,
      ownerId: input.ownerId,
      anchorKind: 'memory_item',
      memoryItemId: input.anchor.memoryItemId,
      body: trimmed,
      createdAt,
      updatedAt: now,
      origin: input.origin,
      ...(input.enforceClientMax === false ? { enforceClientMax: false } : {})
    })
  } else {
    const { urlKey, url } = normalizeBookmarkNoteUrlKey(input.anchor.url)
    entry = await noteEntryRepository.createAlive({
      id,
      ownerId: input.ownerId,
      anchorKind: 'bookmark_url',
      urlKey,
      url: url || input.anchor.url,
      body: trimmed,
      createdAt,
      updatedAt: now,
      origin: input.origin,
      ...(input.enforceClientMax === false ? { enforceClientMax: false } : {})
    })
  }

  await refreshNoteProjectionForAnchor({
    ownerId: input.ownerId,
    anchor: input.anchor,
    updatedAt: now
  })
  // 历史节点须进倒排：投影只含最新 → 标脏等下次 Recall rebuild
  await keywordIndexRepository.markDirty(input.ownerId)

  logger.info('NoteEntry', '已追加时间轴节点', {
    id: entry.id,
    ownerId: input.ownerId,
    anchorKind: entry.anchorKind,
    origin: entry.origin
  })
  return entry
}

export async function updateNoteEntryBody(input: {
  ownerId: string
  id: string
  body: string
}): Promise<NoteEntry | null> {
  const now = new Date().toISOString()
  const updated = await noteEntryRepository.updateBody({
    id: input.id,
    ownerId: input.ownerId,
    body: input.body,
    updatedAt: now
  })
  if (updated == null) return null
  await refreshNoteProjectionForAnchor({
    ownerId: input.ownerId,
    anchor: anchorFromEntry(updated),
    updatedAt: now
  })
  await keywordIndexRepository.markDirty(input.ownerId)
  return updated
}

export async function deleteNoteEntry(input: {
  ownerId: string
  id: string
}): Promise<NoteEntry | null> {
  const now = new Date().toISOString()
  const tomb = await noteEntryRepository.writeTombstone({
    id: input.id,
    ownerId: input.ownerId,
    updatedAt: now
  })
  if (tomb == null) return null
  await refreshNoteProjectionForAnchor({
    ownerId: input.ownerId,
    anchor: anchorFromEntry(tomb),
    updatedAt: now
  })
  await keywordIndexRepository.markDirty(input.ownerId)
  return tomb
}

function anchorFromEntry(entry: NoteEntry): NoteTimelineAnchor {
  if (entry.anchorKind === 'memory_item' && entry.memoryItemId) {
    return { kind: 'memory_item', memoryItemId: entry.memoryItemId }
  }
  if (entry.anchorKind === 'bookmark_url' && entry.urlKey && entry.url) {
    return { kind: 'bookmark_url', url: entry.url, urlKey: entry.urlKey }
  }
  throw new Error('note_entry_anchor_incomplete')
}

/**
 * 把本机不可上云的旧 id（NUL 拼接 / 超长）确定性 remap 到定长哈希 id。
 * 与 backfill meta 无关：meta 已 done 也必须跑；新旧同节点 LWW，墓碑不得被更旧存活行复活。
 */
export async function remapCloudUnsafeNoteEntryIds(
  ownerId: string
): Promise<{ remapped: number; merged: number }> {
  const rows = await noteEntryRepository.listByOwner(ownerId, { includeDeleted: true })
  let remapped = 0
  let merged = 0

  for (const row of rows) {
    if (!isCloudUnsafeNoteEntryId(row.id)) continue

    const nextId = await resolveRemappedNoteEntryId(row)
    if (nextId === row.id) continue

    const existing = await noteEntryRepository.getById(nextId)
    if (existing == null) {
      await noteEntryRepository.put(
        NoteEntrySchema.parse({
          ...row,
          id: nextId
        })
      )
      await noteEntryRepository.hardDeleteById(row.id)
      remapped += 1
      continue
    }

    // 目标侧已是墓碑且时间不早于迁入行 → 保留墓碑（禁止更旧存活复活）
    if (isNoteEntryTombstone(existing) && existing.updatedAt >= row.updatedAt) {
      await noteEntryRepository.hardDeleteById(row.id)
      remapped += 1
      merged += 1
      continue
    }

    const { localWins } = pickNoteEntryLwwWinner(row, existing)
    if (localWins) {
      const createdAt = row.createdAt <= existing.createdAt ? row.createdAt : existing.createdAt
      await noteEntryRepository.put(
        NoteEntrySchema.parse({
          ...row,
          id: nextId,
          createdAt,
          // 保留本机待推标记：任一侧待推则继续待推
          ...(row.backfillPendingPush === true || existing.backfillPendingPush === true
            ? { backfillPendingPush: true }
            : {})
        })
      )
      merged += 1
    }
    await noteEntryRepository.hardDeleteById(row.id)
    remapped += 1
  }

  if (remapped > 0) {
    logger.info('NoteEntry', '旧 id remap 完成', { ownerId, remapped, merged })
  }
  return { remapped, merged }
}

/**
 * 存量回填：摘录 clues.note + 书签 annotation → 确定性哈希 id 节点。
 * 可中断续跑；已存在节点（含墓碑）不覆盖不复活。
 * 每次入口先 remap 不可上云旧 id（不看 meta）。
 */
export async function ensureNoteEntriesBackfill(
  ownerIds: readonly string[]
): Promise<{ written: number; skipped: number }> {
  const unique = [...new Set(ownerIds.filter(id => id.trim().length > 0))]
  let written = 0
  let skipped = 0

  for (const ownerId of unique) {
    await remapCloudUnsafeNoteEntryIds(ownerId)

    const meta = (await noteEntryRepository.getBackfillMeta(ownerId)) ?? {
      ownerId,
      excerptDone: false,
      bookmarkDone: false,
      updatedAt: new Date(0).toISOString()
    }

    if (!meta.excerptDone) {
      const items = await memoryItemRepository.listAllByOwnerId(ownerId, { includeDeleted: true })
      for (const item of items) {
        if (item.type !== 'text_excerpt') continue
        const note = item.clues.note?.trim()
        if (!note) continue
        const id = await buildLegacyExcerptNoteEntryId(ownerId, item.id)
        const existing = await noteEntryRepository.getById(id)
        if (existing != null) {
          skipped += 1
          continue
        }
        await noteEntryRepository.createAlive({
          id,
          ownerId,
          anchorKind: 'memory_item',
          memoryItemId: item.id,
          body: note,
          // 摘录无可信附注创建时间 → 用条目 createdAt，origin 标明 legacy
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          origin: 'legacy_excerpt_migration',
          enforceClientMax: false,
          backfillPendingPush: true
        })
        written += 1
      }
      await noteEntryRepository.putBackfillMeta({
        ...meta,
        excerptDone: true,
        updatedAt: new Date().toISOString()
      })
      meta.excerptDone = true
    }

    if (!meta.bookmarkDone) {
      const annotations = await bookmarkNoteAnnotationRepository.listByOwner(ownerId, {
        includeDeleted: true
      })
      for (const ann of annotations) {
        if (ann.deletedAt != null) continue
        const note = ann.note?.trim()
        if (!note) continue
        const id = await buildLegacyBookmarkNoteEntryId(ownerId, ann.urlKey)
        const existing = await noteEntryRepository.getById(id)
        if (existing != null) {
          skipped += 1
          continue
        }
        await noteEntryRepository.createAlive({
          id,
          ownerId,
          anchorKind: 'bookmark_url',
          urlKey: ann.urlKey,
          url: ann.url,
          body: note,
          createdAt: ann.createdAt,
          updatedAt: ann.updatedAt,
          origin: 'legacy_bookmark_migration',
          enforceClientMax: false,
          backfillPendingPush: true
        })
        written += 1
      }
      await noteEntryRepository.putBackfillMeta({
        ownerId,
        excerptDone: true,
        bookmarkDone: true,
        updatedAt: new Date().toISOString()
      })
    }
  }

  logger.info('NoteEntry', '存量时间轴回填完成', {
    written,
    skipped,
    ownerCount: unique.length
  })
  return { written, skipped }
}

/**
 * 旧客户端改了单条投影后：若 legacy 正文 ≠ 最新节点且 legacy updatedAt 更新，
 * 合成一条新节点（确定性哈希 id）；清空且时间更新 → 只墓碑最新节点，不清整轴。
 */
export async function synthesizeFromLegacyProjection(input: {
  ownerId: string
  anchor: NoteTimelineAnchor
  legacyBody: string | null
  legacyUpdatedAt: string
  legacyNoteClearedAt?: string
}): Promise<{ action: 'noop' | 'appended' | 'tombstoned_latest'; entry: NoteEntry | null }> {
  const alive = await listAliveNoteEntriesForAnchor({
    ownerId: input.ownerId,
    anchor: input.anchor
  })
  const latest = pickLatestAliveNoteEntry(alive)
  const legacyTrimmed = input.legacyBody?.trim() || ''

  if (!legacyTrimmed) {
    if (latest == null) {
      return { action: 'noop', entry: null }
    }
    const clearAt = input.legacyNoteClearedAt
    if (clearAt == null || clearAt <= latest.updatedAt) {
      return { action: 'noop', entry: null }
    }
    const tomb = await noteEntryRepository.writeTombstone({
      id: latest.id,
      ownerId: input.ownerId,
      updatedAt: clearAt
    })
    await refreshNoteProjectionForAnchor({
      ownerId: input.ownerId,
      anchor: input.anchor,
      updatedAt: clearAt
    })
    return { action: 'tombstoned_latest', entry: tomb }
  }

  if (latest != null) {
    if (legacyTrimmed === latest.body) {
      return { action: 'noop', entry: latest }
    }
    if (input.legacyUpdatedAt <= latest.updatedAt) {
      return { action: 'noop', entry: latest }
    }
  }

  const anchorKey =
    input.anchor.kind === 'memory_item'
      ? input.anchor.memoryItemId
      : (input.anchor.urlKey ?? normalizeBookmarkNoteUrlKey(input.anchor.url).urlKey)

  const id = await buildLegacyClientSynthNoteEntryId({
    ownerId: input.ownerId,
    anchorKind: input.anchor.kind,
    anchorKey,
    legacyUpdatedAt: input.legacyUpdatedAt,
    body: legacyTrimmed
  })

  // 同 id 已存在（含墓碑）→ 不覆盖、不复活
  const existing = await noteEntryRepository.getById(id)
  if (existing != null) {
    return { action: 'noop', entry: existing }
  }

  const entry = await appendNoteEntry({
    ownerId: input.ownerId,
    anchor: input.anchor,
    body: legacyTrimmed,
    origin: 'legacy_client_synth',
    id,
    createdAt: input.legacyUpdatedAt,
    updatedAt: input.legacyUpdatedAt,
    enforceClientMax: false
  })

  return { action: 'appended', entry }
}

/**
 * 捕获路径：条目已落库后写入附注节点。
 * duplicate 时一律追加新节点（不覆盖、不因已有附注丢弃）。
 * 节点写入失败向上抛——调用方不得假报全成功。
 */
export async function attachCaptureNote(input: {
  item: MemoryItem
  note: string | undefined
  duplicate: boolean
}): Promise<NoteEntry | null> {
  const trimmed = input.note?.trim()
  if (!trimmed) return null

  if (input.item.type === 'text_excerpt') {
    return appendNoteEntry({
      ownerId: input.item.ownerId,
      anchor: { kind: 'memory_item', memoryItemId: input.item.id },
      body: trimmed,
      origin: 'user_capture'
    })
  }

  if (input.item.type === 'bookmark') {
    const url = input.item.payload.url?.trim()
    if (!url) {
      throw new Error('bookmark_missing_url')
    }
    return appendNoteEntry({
      ownerId: input.item.ownerId,
      anchor: { kind: 'bookmark_url', url },
      body: trimmed,
      origin: 'user_capture'
    })
  }

  return null
}

/** 详情 / Recall：按条目解析锚点并列出存活节点。 */
export async function listAliveNotesForMemoryItem(item: MemoryItem): Promise<NoteEntry[]> {
  if (item.type === 'text_excerpt') {
    return listAliveNoteEntriesForAnchor({
      ownerId: item.ownerId,
      anchor: { kind: 'memory_item', memoryItemId: item.id }
    })
  }
  if (item.type === 'bookmark') {
    const url = item.payload.url?.trim()
    if (!url) return []
    return listAliveNoteEntriesForAnchor({
      ownerId: item.ownerId,
      anchor: { kind: 'bookmark_url', url }
    })
  }
  return []
}
