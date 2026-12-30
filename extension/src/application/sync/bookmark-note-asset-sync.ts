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
import { isDeterministicPushBatchReject } from '@/infrastructure/messaging/memory-sync-push-resilient'
import { bookmarkNoteAnnotationRepository } from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import type {
  BookmarkNoteAssetPayload,
  NoteEntryAssetPayload
} from '@/infrastructure/messaging/memory-sync-api-client'
import { pushRemoteSyncAssets } from '@/infrastructure/messaging/memory-sync-api-client'
import { logger } from '@/infrastructure/logging/logger'

/** 与 Worker MEMORY_SYNC_IN_FILTER_BATCH_SIZE 对齐（PostgREST `.in` 安全批）。 */
export const BOOKMARK_NOTE_PUSH_CHUNK_SIZE = 200 as const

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

/** Asset 通道二分隔离出的毒条（P1-09）。 */
export type IsolatedAssetPushItem = {
  /** bookmark = urlKey；noteEntry = id */
  key: string
  kind: 'bookmark_note' | 'note_entry'
  updatedAt: string
  reason: 'invalid_payload' | 'owner_mismatch'
}

export type PushAssetsWithChunksResult = {
  isolated: IsolatedAssetPushItem[]
}

/**
 * 切片串行 push bookmarkNotes + noteEntries；preference 仅随首片（或全空时单独发）。
 * 确定性拒绝（400 invalid_payload / 403 owner_mismatch）→ 二分隔离；单条毒不堵全队。
 * 瞬时 / 鉴权失败整段抛错；已成功片靠 LWW 幂等重试。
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
}): Promise<PushAssetsWithChunksResult> {
  const notes = input.bookmarkNotes
  const entries = input.noteEntries ?? []
  const isolated: IsolatedAssetPushItem[] = []
  if (notes.length === 0 && entries.length === 0) {
    if (input.preference) {
      await assertGenerationValid(input.isGenerationValid)
      await pushRemoteSyncAssets(input.accessToken, { preference: input.preference })
    }
    return { isolated }
  }

  const total = notes.length + entries.length
  let processed = 0
  let preferencePending = input.preference

  const flushPreferenceAfterSuccessfulPush = async (): Promise<void> => {
    if (preferencePending == null) return
    await assertGenerationValid(input.isGenerationValid)
    await pushRemoteSyncAssets(input.accessToken, { preference: preferencePending })
    preferencePending = undefined
  }

  const pushNotesSlice = async (
    slice: BookmarkNoteAssetPayload[]
  ): Promise<IsolatedAssetPushItem[]> => {
    if (slice.length === 0) {
      return []
    }
    await assertGenerationValid(input.isGenerationValid)
    try {
      await pushRemoteSyncAssets(input.accessToken, { bookmarkNotes: slice })
      await flushPreferenceAfterSuccessfulPush()
      return []
    } catch (error) {
      if (!isDeterministicPushBatchReject(error)) {
        throw error
      }
      if (slice.length === 1) {
        const only = slice[0]!
        return [
          {
            key: only.urlKey,
            kind: 'bookmark_note',
            updatedAt: only.updatedAt,
            reason: error.message === 'owner_mismatch' ? 'owner_mismatch' : 'invalid_payload'
          }
        ]
      }
      const mid = Math.ceil(slice.length / 2)
      const left = await pushNotesSlice(slice.slice(0, mid))
      const right = await pushNotesSlice(slice.slice(mid))
      return [...left, ...right]
    }
  }

  const pushEntriesSlice = async (
    slice: NoteEntryAssetPayload[]
  ): Promise<IsolatedAssetPushItem[]> => {
    if (slice.length === 0) {
      return []
    }
    await assertGenerationValid(input.isGenerationValid)
    try {
      await pushRemoteSyncAssets(input.accessToken, { noteEntries: slice })
      await flushPreferenceAfterSuccessfulPush()
      return []
    } catch (error) {
      if (!isDeterministicPushBatchReject(error)) {
        throw error
      }
      if (slice.length === 1) {
        const only = slice[0]!
        return [
          {
            key: only.id,
            kind: 'note_entry',
            updatedAt: only.updatedAt,
            reason: error.message === 'owner_mismatch' ? 'owner_mismatch' : 'invalid_payload'
          }
        ]
      }
      const mid = Math.ceil(slice.length / 2)
      const left = await pushEntriesSlice(slice.slice(0, mid))
      const right = await pushEntriesSlice(slice.slice(mid))
      return [...left, ...right]
    }
  }

  for (let offset = 0; offset < notes.length; offset += BOOKMARK_NOTE_PUSH_CHUNK_SIZE) {
    const slice = notes.slice(offset, offset + BOOKMARK_NOTE_PUSH_CHUNK_SIZE)
    const part = await pushNotesSlice(slice)
    isolated.push(...part)
    processed += slice.length - part.length
    if (input.onBatchProgress) {
      await input.onBatchProgress({ processed, total })
    }
  }
  for (let offset = 0; offset < entries.length; offset += BOOKMARK_NOTE_PUSH_CHUNK_SIZE) {
    const slice = entries.slice(offset, offset + BOOKMARK_NOTE_PUSH_CHUNK_SIZE)
    const part = await pushEntriesSlice(slice)
    isolated.push(...part)
    processed += slice.length - part.length
    if (input.onBatchProgress) {
      await input.onBatchProgress({ processed, total })
    }
  }
  if (preferencePending != null) {
    await assertGenerationValid(input.isGenerationValid)
    await pushRemoteSyncAssets(input.accessToken, { preference: preferencePending })
  }
  return { isolated }
}
