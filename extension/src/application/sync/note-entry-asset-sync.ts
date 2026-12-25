/**
 * 附注时间轴 asset：逐节点 id LWW + 与 bookmarkNotes 同切片推送（ADR-034）。
 * 旧客户端改投影合成见 synthesizeFromLegacyProjection（pull 后调用）。
 */

import {
  NoteEntrySchema,
  isNoteEntryTombstone,
  pickNoteEntryLwwWinner,
  type NoteEntry
} from '@/core/memory/note-entry'
import { AssetGenerationInvalidatedError } from '@/application/sync/asset-generation-invalidated-error'
import {
  listAliveNotesForMemoryItem,
  refreshNoteProjectionForAnchor,
  synthesizeFromLegacyProjection
} from '@/application/memory/note-timeline-service'
import { noteEntryRepository } from '@/infrastructure/indexeddb/note-entry-repository'
import { bookmarkNoteAnnotationRepository } from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import type { NoteEntryAssetPayload } from '@/infrastructure/messaging/memory-sync-api-client'
import { logger } from '@/infrastructure/logging/logger'

export type NoteEntryGenerationGuard = () => Promise<boolean>

async function assertGenerationValid(
  isGenerationValid: NoteEntryGenerationGuard | undefined
): Promise<void> {
  if (isGenerationValid == null) return
  if (!(await isGenerationValid())) {
    throw new AssetGenerationInvalidatedError()
  }
}

/** 显式字段构造：绝不带出 backfillPendingPush。 */
export function noteEntryToAssetPayload(row: NoteEntry): NoteEntryAssetPayload {
  return {
    id: row.id,
    ownerId: row.ownerId,
    anchorKind: row.anchorKind,
    memoryItemId: row.memoryItemId,
    urlKey: row.urlKey,
    url: row.url,
    body: isNoteEntryTombstone(row) ? null : row.body,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(row.deletedAt != null ? { deletedAt: row.deletedAt } : { deletedAt: null }),
    origin: row.origin
  }
}

export function assetPayloadToNoteEntry(remote: NoteEntryAssetPayload, ownerId: string): NoteEntry {
  const tombstone = remote.deletedAt != null
  return NoteEntrySchema.parse({
    id: remote.id,
    ownerId,
    anchorKind: remote.anchorKind,
    memoryItemId: remote.memoryItemId,
    urlKey: remote.urlKey,
    url: remote.url,
    body: tombstone ? null : remote.body,
    createdAt: remote.createdAt,
    updatedAt: remote.updatedAt,
    deletedAt: tombstone ? remote.deletedAt : null,
    origin: remote.origin === 'sync' || remote.origin ? remote.origin : 'sync'
  })
}

/**
 * 远端时间轴逐条 LWW 写入本机并刷新投影。
 * @returns 本轮应用后需 push 的本机较新侧
 */
export async function mergeRemoteNoteEntries(input: {
  ownerId: string
  remoteEntries: readonly NoteEntryAssetPayload[]
  localPushSince: string | null
  isGenerationValid?: NoteEntryGenerationGuard
}): Promise<{
  appliedRemote: number
  toPush: NoteEntry[]
  maxUpdatedAt: string | null
}> {
  const remoteById = new Map(input.remoteEntries.map(e => [e.id, e]))
  let appliedRemote = 0
  let maxUpdatedAt: string | null = null

  const bumpMax = (iso: string) => {
    if (maxUpdatedAt == null || iso > maxUpdatedAt) maxUpdatedAt = iso
  }

  for (const remote of input.remoteEntries) {
    await assertGenerationValid(input.isGenerationValid)
    const local = await noteEntryRepository.getById(remote.id)
    if (local == null) {
      const next = assetPayloadToNoteEntry(remote, input.ownerId)
      await noteEntryRepository.put(next)
      await refreshProjectionSafe(next)
      appliedRemote += 1
      bumpMax(next.updatedAt)
      continue
    }
    const { localWins } = pickNoteEntryLwwWinner(
      { updatedAt: local.updatedAt },
      { updatedAt: remote.updatedAt }
    )
    if (localWins) {
      bumpMax(local.updatedAt)
      continue
    }
    const next = assetPayloadToNoteEntry(remote, input.ownerId)
    const merged = NoteEntrySchema.parse({
      ...next,
      createdAt: local.createdAt <= next.createdAt ? local.createdAt : next.createdAt,
      ownerId: input.ownerId
    })
    await noteEntryRepository.put(merged)
    await refreshProjectionSafe(merged)
    appliedRemote += 1
    bumpMax(merged.updatedAt)
  }

  const localAll = await noteEntryRepository.listUpdatedAfter(input.ownerId, input.localPushSince)
  const toPush: NoteEntry[] = []
  for (const local of localAll) {
    bumpMax(local.updatedAt)
    const remote = remoteById.get(local.id)
    if (remote == null) {
      toPush.push(local)
      continue
    }
    if (local.updatedAt > remote.updatedAt) {
      toPush.push(local)
    }
  }

  logger.info('MemorySync', '时间轴 LWW 合并完成', {
    ownerId: input.ownerId,
    remoteCount: input.remoteEntries.length,
    appliedRemote,
    toPush: toPush.length,
    maxUpdatedAt
  })

  return { appliedRemote, toPush, maxUpdatedAt }
}

async function refreshProjectionSafe(entry: NoteEntry): Promise<void> {
  try {
    if (entry.anchorKind === 'memory_item' && entry.memoryItemId) {
      await refreshNoteProjectionForAnchor({
        ownerId: entry.ownerId,
        anchor: { kind: 'memory_item', memoryItemId: entry.memoryItemId }
      })
    } else if (entry.anchorKind === 'bookmark_url' && entry.url && entry.urlKey) {
      await refreshNoteProjectionForAnchor({
        ownerId: entry.ownerId,
        anchor: { kind: 'bookmark_url', url: entry.url, urlKey: entry.urlKey }
      })
    }
  } catch (error) {
    logger.warn('MemorySync', '时间轴投影刷新失败（节点已落盘）', {
      id: entry.id,
      error: error instanceof Error ? error.message : String(error)
    })
  }
}

/**
 * pull 后：对照本机 bookmark annotation / 摘录 clues.note 投影，合成旧客户端编辑。
 * 不覆盖已有时间轴；确定性哈希 id 防重复。
 *
 * 摘录 legacyUpdatedAt 取舍：本机无独立「附注更新时间」字段，`updateNote` 与其它字段
 * 共用 MemoryItem.updatedAt。用条目 updatedAt（非墙钟）。若仅改了非附注字段导致戳前进，
 * 正文与最新节点相同则 synthesize 仍 noop；确定性 id 防重复合成。
 */
export async function synthesizeLegacyProjectionsAfterPull(ownerId: string): Promise<number> {
  let synthesized = 0

  const annotations = await bookmarkNoteAnnotationRepository.listByOwner(ownerId, {
    includeDeleted: true
  })
  for (const ann of annotations) {
    const result = await synthesizeFromLegacyProjection({
      ownerId,
      anchor: { kind: 'bookmark_url', url: ann.url, urlKey: ann.urlKey },
      legacyBody: ann.deletedAt != null ? null : ann.note,
      legacyUpdatedAt: ann.updatedAt,
      ...(ann.deletedAt != null ? { legacyNoteClearedAt: ann.deletedAt } : {})
    })
    if (result.action === 'appended' || result.action === 'tombstoned_latest') {
      synthesized += 1
    }
  }

  const items = await memoryItemRepository.listAllByOwnerId(ownerId, { includeDeleted: false })
  for (const item of items) {
    if (item.type !== 'text_excerpt') continue
    // 无投影变更痕迹且无附注时跳过（tombstone 合成需「有过投影」；空附注 + 无节点 = noop）
    const note = item.clues.note?.trim() || null
    if (!note) {
      const alive = await listAliveNotesForMemoryItem(item)
      if (alive.length > 0) continue
    }
    const result = await synthesizeFromLegacyProjection({
      ownerId,
      anchor: { kind: 'memory_item', memoryItemId: item.id },
      legacyBody: note,
      legacyUpdatedAt: item.updatedAt
    })
    if (result.action === 'appended' || result.action === 'tombstoned_latest') {
      synthesized += 1
    }
  }

  if (synthesized > 0) {
    logger.info('MemorySync', '旧客户端投影合成完成', { ownerId, synthesized })
  }
  return synthesized
}
