/**
 * 书签附注 asset：逐 urlKey LWW + push 切片（ADR-033 批 C）。
 * 与偏好共用 pull/push/水位/ack/代际；本模块只编排附注侧。
 */

import {
  BookmarkNoteAnnotationSchema,
  buildBookmarkNoteAnnotationId,
  isBookmarkNoteTombstone,
  pickBookmarkNoteLwwWinner,
  type BookmarkNoteAnnotation
} from '@/core/memory/bookmark-note-annotation'
import { AssetGenerationInvalidatedError } from '@/application/sync/asset-generation-invalidated-error'
import { projectAnnotationToBookmarks } from '@/application/memory/project-bookmark-note-annotation'
import { bookmarkNoteAnnotationRepository } from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import type {
  BookmarkNoteAssetPayload,
  NoteEntryAssetPayload
} from '@/infrastructure/messaging/memory-sync-api-client'
import { pushRemoteSyncAssets } from '@/infrastructure/messaging/memory-sync-api-client'
import { logger } from '@/infrastructure/logging/logger'

/** 与 Worker MEMORY_SYNC_BATCH_MAX 对齐。 */
export const BOOKMARK_NOTE_PUSH_CHUNK_SIZE = 2000 as const

export type BookmarkNoteGenerationGuard = () => Promise<boolean>

async function assertGenerationValid(
  isGenerationValid: BookmarkNoteGenerationGuard | undefined
): Promise<void> {
  if (isGenerationValid == null) return
  if (!(await isGenerationValid())) {
    throw new AssetGenerationInvalidatedError()
  }
}

/** 显式字段构造：绝不带出 backfillPendingPush（I3 wire 隔离）。 */
export function annotationToAssetPayload(row: BookmarkNoteAnnotation): BookmarkNoteAssetPayload {
  return {
    ownerId: row.ownerId,
    urlKey: row.urlKey,
    url: row.url,
    note: isBookmarkNoteTombstone(row) ? null : row.note,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(row.deletedAt != null ? { deletedAt: row.deletedAt } : { deletedAt: null })
  }
}

/** remote 胜出落盘：不带 backfillPendingPush（退出待推）。 */
export function assetPayloadToAnnotation(
  remote: BookmarkNoteAssetPayload,
  ownerId: string
): BookmarkNoteAnnotation {
  const tombstone = remote.deletedAt != null
  return BookmarkNoteAnnotationSchema.parse({
    id: buildBookmarkNoteAnnotationId(ownerId, remote.urlKey),
    ownerId,
    urlKey: remote.urlKey,
    url: remote.url,
    note: tombstone ? null : remote.note,
    createdAt: remote.createdAt,
    updatedAt: remote.updatedAt,
    ...(tombstone && remote.deletedAt ? { deletedAt: remote.deletedAt } : {})
  })
}

/**
 * 将远端附注逐条 LWW 写入本机并投影。
 * @returns 本轮应用后需 push 的本机较新侧（含本地独有）
 */
export async function mergeRemoteBookmarkNotes(input: {
  ownerId: string
  remoteNotes: readonly BookmarkNoteAssetPayload[]
  /** 增量：仅考虑 updatedAt > since 的本机行参与 push 候选；null = 全量对齐 */
  localPushSince: string | null
  /** 每条写盘前复检；失效抛 AssetGenerationInvalidatedError */
  isGenerationValid?: BookmarkNoteGenerationGuard
}): Promise<{
  appliedRemote: number
  toPush: BookmarkNoteAnnotation[]
  maxUpdatedAt: string | null
}> {
  const remoteByKey = new Map(input.remoteNotes.map(n => [n.urlKey, n]))
  let appliedRemote = 0
  let maxUpdatedAt: string | null = null

  const bumpMax = (iso: string) => {
    if (maxUpdatedAt == null || iso > maxUpdatedAt) maxUpdatedAt = iso
  }

  // 1) 远端逐条 LWW
  for (const remote of input.remoteNotes) {
    await assertGenerationValid(input.isGenerationValid)
    const local = await bookmarkNoteAnnotationRepository.getByUrlKey(input.ownerId, remote.urlKey)
    if (local == null) {
      const next = assetPayloadToAnnotation(remote, input.ownerId)
      await bookmarkNoteAnnotationRepository.put(next)
      await projectAnnotationToBookmarks(next)
      appliedRemote += 1
      bumpMax(next.updatedAt)
      continue
    }
    const { winner, localWins } = pickBookmarkNoteLwwWinner(
      { updatedAt: local.updatedAt },
      { updatedAt: remote.updatedAt }
    )
    if (localWins) {
      bumpMax(local.updatedAt)
      continue
    }
    // remote 胜（含相等）
    const next = assetPayloadToAnnotation(remote, input.ownerId)
    // 保留本机 createdAt 若更早
    const merged = BookmarkNoteAnnotationSchema.parse({
      ...next,
      createdAt: local.createdAt <= next.createdAt ? local.createdAt : next.createdAt
    })
    await bookmarkNoteAnnotationRepository.put(merged)
    await projectAnnotationToBookmarks(merged)
    appliedRemote += 1
    bumpMax(merged.updatedAt)
    void winner
  }

  // 2) 本机较新 / 仅本机 → push 候选
  const localAll = await bookmarkNoteAnnotationRepository.listUpdatedAfter(
    input.ownerId,
    input.localPushSince
  )
  const toPush: BookmarkNoteAnnotation[] = []
  for (const local of localAll) {
    bumpMax(local.updatedAt)
    const remote = remoteByKey.get(local.urlKey)
    if (remote == null) {
      toPush.push(local)
      continue
    }
    if (local.updatedAt > remote.updatedAt) {
      toPush.push(local)
    }
  }

  logger.info('MemorySync', '附注 LWW 合并完成', {
    ownerId: input.ownerId,
    remoteCount: input.remoteNotes.length,
    appliedRemote,
    toPush: toPush.length,
    maxUpdatedAt
  })

  return { appliedRemote, toPush, maxUpdatedAt }
}

/**
 * 切片串行 push bookmarkNotes + noteEntries；preference 仅随首片（或全空时单独发）。
 * 任一片失败整段抛错；已成功片靠 LWW 幂等重试。
 * 每片网络 await 前复检 isGenerationValid；失效抛 AssetGenerationInvalidatedError。
 */
export async function pushAssetsWithBookmarkNoteChunks(input: {
  accessToken: string
  preference?: Parameters<typeof pushRemoteSyncAssets>[1]['preference']
  bookmarkNotes: BookmarkNoteAssetPayload[]
  noteEntries?: NoteEntryAssetPayload[]
  isGenerationValid?: BookmarkNoteGenerationGuard
  /**
   * 每片 HTTP 成功后回调（processed=已推条数累计，total=notes+entries）。
   * 仅偏好、无附注切片时不回调（整包无中间计数）。
   */
  onBatchProgress?: (progress: { processed: number; total: number }) => void | Promise<void>
}): Promise<void> {
  const notes = input.bookmarkNotes
  const entries = input.noteEntries ?? []
  if (notes.length === 0 && entries.length === 0) {
    if (input.preference) {
      await assertGenerationValid(input.isGenerationValid)
      await pushRemoteSyncAssets(input.accessToken, { preference: input.preference })
    }
    return
  }

  const total = notes.length + entries.length
  let processed = 0

  // 统一按 chunk 尺寸轮转：先推完 bookmarkNotes，再推 noteEntries；preference 仅第一片
  let sentFirst = false
  const sendChunk = async (chunk: {
    bookmarkNotes?: BookmarkNoteAssetPayload[]
    noteEntries?: NoteEntryAssetPayload[]
    chunkCount: number
  }) => {
    await assertGenerationValid(input.isGenerationValid)
    const isFirst = !sentFirst
    sentFirst = true
    await pushRemoteSyncAssets(input.accessToken, {
      ...(isFirst && input.preference ? { preference: input.preference } : {}),
      ...(chunk.bookmarkNotes ? { bookmarkNotes: chunk.bookmarkNotes } : {}),
      ...(chunk.noteEntries ? { noteEntries: chunk.noteEntries } : {})
    })
    processed += chunk.chunkCount
    if (input.onBatchProgress) {
      await input.onBatchProgress({ processed, total })
    }
  }

  for (let offset = 0; offset < notes.length; offset += BOOKMARK_NOTE_PUSH_CHUNK_SIZE) {
    const slice = notes.slice(offset, offset + BOOKMARK_NOTE_PUSH_CHUNK_SIZE)
    await sendChunk({
      bookmarkNotes: slice,
      chunkCount: slice.length
    })
  }
  for (let offset = 0; offset < entries.length; offset += BOOKMARK_NOTE_PUSH_CHUNK_SIZE) {
    const slice = entries.slice(offset, offset + BOOKMARK_NOTE_PUSH_CHUNK_SIZE)
    await sendChunk({
      noteEntries: slice,
      chunkCount: slice.length
    })
  }
}
