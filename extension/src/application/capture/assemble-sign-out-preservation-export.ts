/**
 * 退出登录保全导出：账号桶 + localProfile 桶 Backup + ready 图片 → 单 zip。
 * 孤儿桶不导出（仅随 purge 清除）。
 * 媒体面（装载 / media-index / assetCount / missingImageRefs）只认存活条目（deletedAt == null）；
 * backup.json 保留墓碑原样。存活条目的 ready blob 读失败 → 整单失败。
 */

import { stripEmbeddingsFromBackupItems } from '@/application/capture/assemble-local-memory-export'
import {
  buildExportZip,
  loadReadyMediaAssetsForZip,
  ReadyMediaBlobReadError
} from '@/application/capture/export-ready-media-assets'
import { mergeLoginMigrationNotesMeta } from '@/application/identity/login-migration'
import { ensureBookmarkNoteAnnotationBackfill } from '@/application/memory/ensure-bookmark-note-annotation-backfill'
import { ensureNoteEntriesBackfill } from '@/application/memory/note-timeline-service'
import { buildLocalMemoryBackupEnvelope } from '@/core/memory/build-local-memory-envelope'
import type { NoteEntry } from '@/core/memory/note-entry'
import { isNoteEntryAlive } from '@/core/memory/note-entry'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { ZipStoreEntry } from '@/core/common/zip-store'
import { buildDetailExportAssetFileName } from '@/core/recall/detail-export-media'
import {
  getAccountBinding,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import { memoryNotesMetaRepository } from '@/infrastructure/indexeddb/memory-notes-meta-repository'
import { memoryNotesRepository } from '@/infrastructure/indexeddb/memory-notes-repository'
import type { MemoryNoteRecord, MemoryNotesMeta } from '@/core/dreaming/memory-notes-types'
import {
  MemoryMediaBlobMetaSchema,
  MemoryMediaRefRecordSchema,
  type MemoryMediaBlobMeta,
  type MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import { bookmarkNoteAnnotationRepository } from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import { noteEntryRepository } from '@/infrastructure/indexeddb/note-entry-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import { isBookmarkNoteTombstone } from '@/core/memory/bookmark-note-annotation'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

/** zip 内 manifest（条数 / 资产 / 缺失引用）。 */
export type SignOutPreservationManifest = {
  format: 'yiveno-sign-out-preservation-v1'
  exportedAt: string
  sourceOwnerIds: string[]
  itemCount: number
  bookmarkNoteCount: number
  preferenceCount: number
  portraitFactCount: number
  assetCount: number
  /** ready 读失败不会进这里（整单已失败）；此处为未就绪等 */
  missingImageRefs: Array<{
    ownerId: string
    memoryItemId: string
    refId: string
    reason: string
  }>
}

/** zip 内媒体索引（无字节；字节在 assets/）。 */
export type SignOutPreservationMediaIndexEntry = {
  relativePath: string
  blob: MemoryMediaBlobMeta
  refs: MemoryMediaRefRecord[]
}

export type SignOutPreservationZipResult = {
  zipBytes: Uint8Array
  filename: string
  manifest: SignOutPreservationManifest
}

function utf8JsonBytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(value))
}

/** 退出保全导出默认文件名。 */
export function signOutPreservationZipFilename(now: Date = new Date()): string {
  return `yiveno-sign-out-preservation-${now.toISOString().slice(0, 10)}.zip`
}

/**
 * 组装账号桶 + localProfile 桶的 Backup 载荷（已剥向量）。
 * 不含孤儿桶。
 */
export async function assembleSignOutOwnerBucketsBackup(): Promise<{
  ownerId: string
  sourceOwnerIds: string[]
  items: MemoryItem[]
  memoryNotes: MemoryNoteRecord[]
  memoryNotesMeta: MemoryNotesMeta | null
  preferences: Awaited<ReturnType<typeof userPreferencesRepository.listByOwner>>
  bookmarkNoteAnnotations: Awaited<ReturnType<typeof bookmarkNoteAnnotationRepository.listByOwner>>
  noteEntries: NoteEntry[]
  portraitFacts: Awaited<ReturnType<typeof portraitFactsRepository.listByOwner>>
  portraitTombstones: Awaited<ReturnType<typeof portraitTombstonesRepository.listByOwner>>
  bookmarkNoteCount: number
}> {
  const [binding, profile] = await Promise.all([getAccountBinding(), getOrCreateLocalProfile()])
  const sourceOwnerIds: string[] = [profile.localProfileId]
  if (binding && binding.accountId !== profile.localProfileId) {
    sourceOwnerIds.push(binding.accountId)
  }
  // 保全导出前先回填导出涉及的两桶
  await ensureBookmarkNoteAnnotationBackfill(sourceOwnerIds)
  await ensureNoteEntriesBackfill(sourceOwnerIds)

  const items: MemoryItem[] = []
  const memoryNotes: MemoryNoteRecord[] = []
  const preferences: Awaited<ReturnType<typeof userPreferencesRepository.listByOwner>> = []
  const bookmarkNoteAnnotations: Awaited<
    ReturnType<typeof bookmarkNoteAnnotationRepository.listByOwner>
  > = []
  const noteEntries: NoteEntry[] = []
  const portraitFacts: Awaited<ReturnType<typeof portraitFactsRepository.listByOwner>> = []
  const portraitTombstones: Awaited<ReturnType<typeof portraitTombstonesRepository.listByOwner>> =
    []
  const metas: MemoryNotesMeta[] = []
  let bookmarkNoteCount = 0

  for (const ownerId of sourceOwnerIds) {
    const bucket = await memoryItemRepository.listAllByOwnerId(ownerId, {
      includeDeleted: true
    })
    items.push(...bucket)

    const noteCount = await memoryNotesRepository.countByOwner(ownerId)
    if (noteCount > 0) {
      memoryNotes.push(
        ...(await memoryNotesRepository.listByOwnerUpdated({ ownerId, limit: noteCount }))
      )
    }
    const meta = await memoryNotesMetaRepository.getMeta(ownerId)
    if (meta != null) {
      metas.push(meta)
    }
    preferences.push(...(await userPreferencesRepository.listByOwner(ownerId)))
    bookmarkNoteAnnotations.push(
      ...(
        await bookmarkNoteAnnotationRepository.listByOwner(ownerId, { includeDeleted: true })
      ).filter(row => !isBookmarkNoteTombstone(row))
    )
    const ownerEntries = await noteEntryRepository.listByOwner(ownerId, { includeDeleted: true })
    noteEntries.push(...ownerEntries)
    // manifest：按 URL 锚点存活节点计数（与 annotation 并存过渡期不双计同一 URL）
    const urlKeysWithAlive = new Set(
      ownerEntries
        .filter(row => isNoteEntryAlive(row) && row.anchorKind === 'bookmark_url' && row.urlKey)
        .map(row => row.urlKey as string)
    )
    bookmarkNoteCount += urlKeysWithAlive.size
    portraitFacts.push(
      ...(await portraitFactsRepository.listByOwner(ownerId)).filter(
        fact => fact.inPortrait || fact.state !== 'invalid'
      )
    )
    portraitTombstones.push(...(await portraitTombstonesRepository.listByOwner(ownerId)))
  }

  const primaryOwnerId = sourceOwnerIds[0]!
  const memoryNotesMeta = mergeLoginMigrationNotesMeta({
    primaryOwnerId,
    metas,
    noteCount: memoryNotes.length
  })

  return {
    ownerId: primaryOwnerId,
    sourceOwnerIds,
    items: stripEmbeddingsFromBackupItems(items),
    memoryNotes,
    memoryNotesMeta,
    preferences,
    bookmarkNoteAnnotations,
    noteEntries,
    portraitFacts,
    portraitTombstones,
    bookmarkNoteCount
  }
}

/**
 * 为 zip 收集媒体索引：按 ready 资产路径挂 blob 元数据 + refs。
 * 已在 loadReadyMediaAssetsForZip 硬失败校验后调用；路径与共用命名一致。
 */
async function buildMediaIndexForZip(
  items: MemoryItem[],
  zipAssetPaths: Set<string>
): Promise<SignOutPreservationMediaIndexEntry[]> {
  const byPath = new Map<string, SignOutPreservationMediaIndexEntry>()

  for (const item of items) {
    if (item.type !== 'text_excerpt') {
      continue
    }
    const refs = await memoryMediaRepository.listRefsByItem(item.ownerId, item.id)
    for (const ref of refs) {
      if (ref.status !== 'ready' || !ref.blobSha256) {
        continue
      }
      const blob = await memoryMediaRepository.getBlob(item.ownerId, ref.blobSha256)
      if (!blob) {
        throw new ReadyMediaBlobReadError(
          `media index: ready blob missing owner=${item.ownerId} sha=${ref.blobSha256}`
        )
      }
      const { bytes: _bytes, thumbBytes: _thumb, ...metaRaw } = blob
      const blobMeta = MemoryMediaBlobMetaSchema.parse(metaRaw)
      const relativePath = `assets/${buildDetailExportAssetFileName(blobMeta.sha256, blobMeta.mimeType)}`
      if (!zipAssetPaths.has(relativePath)) {
        throw new ReadyMediaBlobReadError(
          `media index: asset path missing for sha=${blobMeta.sha256}`
        )
      }

      const parsedRef = MemoryMediaRefRecordSchema.parse(ref)
      const existing = byPath.get(relativePath)
      if (existing) {
        existing.refs.push(parsedRef)
      } else {
        byPath.set(relativePath, {
          relativePath,
          blob: blobMeta,
          refs: [parsedRef]
        })
      }
    }
  }

  return [...byPath.values()]
}

/**
 * 构建退出保全 zip：backup.json + media-index.json + manifest.json + assets/*。
 */
export async function assembleSignOutPreservationZip(): Promise<SignOutPreservationZipResult> {
  const startedAt = flowStart('Privacy', '退出保全 zip 组装')
  try {
    const backup = await assembleSignOutOwnerBucketsBackup()
    // 媒体面只认存活条目；backup.json / itemCount 仍用全量（含墓碑）
    const aliveItems = backup.items.filter(item => item.deletedAt == null)
    const assetLoad = await loadReadyMediaAssetsForZip(
      aliveItems.map(item => ({ id: item.id, type: item.type, ownerId: item.ownerId })),
      { failOnReadyBlobMiss: true }
    )

    const zipAssetPaths = new Set(assetLoad.zipFiles.map(entry => entry.path))
    const mediaIndex = await buildMediaIndexForZip(aliveItems, zipAssetPaths)

    const envelope = buildLocalMemoryBackupEnvelope({
      ownerId: backup.ownerId,
      items: backup.items,
      memoryNotes: backup.memoryNotes,
      memoryNotesMeta: backup.memoryNotesMeta,
      sourceOwnerIds: backup.sourceOwnerIds,
      preferences: backup.preferences,
      bookmarkNoteAnnotations: backup.bookmarkNoteAnnotations,
      noteEntries: backup.noteEntries,
      portraitFacts: backup.portraitFacts,
      portraitTombstones: backup.portraitTombstones
    })

    const exportedAt = envelope.exportedAt
    const manifest: SignOutPreservationManifest = {
      format: 'yiveno-sign-out-preservation-v1',
      exportedAt,
      sourceOwnerIds: backup.sourceOwnerIds,
      itemCount: backup.items.length,
      bookmarkNoteCount: backup.bookmarkNoteCount,
      preferenceCount: backup.preferences.length,
      portraitFactCount: backup.portraitFacts.length,
      assetCount: assetLoad.imageCount,
      missingImageRefs: assetLoad.missingRefs.map(ref => ({
        ownerId: ref.ownerId,
        memoryItemId: ref.memoryItemId,
        refId: ref.refId,
        reason: ref.reason
      }))
    }

    const entries: ZipStoreEntry[] = [
      { path: 'backup.json', bytes: utf8JsonBytes(envelope) },
      { path: 'media-index.json', bytes: utf8JsonBytes(mediaIndex) },
      { path: 'manifest.json', bytes: utf8JsonBytes(manifest) },
      ...assetLoad.zipFiles
    ]

    const zipBytes = buildExportZip(entries)
    const filename = signOutPreservationZipFilename()
    flowOk('Privacy', '退出保全 zip 组装', startedAt, {
      itemCount: manifest.itemCount,
      assetCount: manifest.assetCount,
      missingImageRefCount: manifest.missingImageRefs.length,
      sourceOwnerCount: backup.sourceOwnerIds.length,
      zipBytes: zipBytes.byteLength
    })
    return { zipBytes, filename, manifest }
  } catch (error) {
    flowFail('Privacy', '退出保全 zip 组装', startedAt, error)
    throw error
  }
}

export { ReadyMediaBlobReadError }
