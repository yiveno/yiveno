/**
 * 退出保全 zip 恢复：读 backup.json → 既有 Backup 导入；读 media-index + assets → 媒体表。
 * 无法恢复的引用在结果中明示，不静默宣称完整。
 * manifest / media-index 非法 JSON 记 unresolved 并继续，不在 Backup 已落后整单抛错。
 */

import { z } from 'zod'

import type { SignOutPreservationManifest } from '@/application/capture/assemble-sign-out-preservation-export'
import {
  LocalMemoryImportError,
  importLocalMemoryBackup,
  withLocalMemoryImportLock,
  type LocalMemoryImportResult
} from '@/application/capture/import-local-memory-service'
import { invalidateBookmarkSyncAlignmentCache } from '@/application/memory/bookmark-sync-alignment-cache'
import { isIndexedDbQuotaExceededError } from '@/application/memory/indexeddb-write-quota'
import { sha256HexOfBytes } from '@/core/excerpt-format/sha256-hex'
import { readZipStore } from '@/core/common/zip-store'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import {
  MemoryMediaBlobMetaSchema,
  MemoryMediaRefRecordSchema,
  buildMemoryMediaBlobId,
  buildMemoryMediaRefId
} from '@/infrastructure/indexeddb/memory-media-types'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import { kickMediaUploadQueue } from '@/application/sync/media-upload-queue'
import { rollbackSyncPushWatermarksAfterImport } from '@/application/sync/rollback-sync-push-watermarks-after-import'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

const mediaIndexEntrySchema = z.object({
  relativePath: z.string().min(1),
  blob: MemoryMediaBlobMetaSchema,
  refs: z.array(MemoryMediaRefRecordSchema).min(1)
})

const manifestSchema = z.object({
  format: z.literal('yiveno-sign-out-preservation-v1'),
  exportedAt: z.string(),
  sourceOwnerIds: z.array(z.string().min(1)),
  itemCount: z.number().int().nonnegative(),
  bookmarkNoteCount: z.number().int().nonnegative(),
  preferenceCount: z.number().int().nonnegative(),
  portraitFactCount: z.number().int().nonnegative(),
  assetCount: z.number().int().nonnegative(),
  missingImageRefs: z.array(
    z.object({
      ownerId: z.string(),
      memoryItemId: z.string(),
      refId: z.string(),
      reason: z.string()
    })
  )
})

export type ImportSignOutPreservationZipResult = LocalMemoryImportResult & {
  restoredAssets: number
  skippedAssets: number
  /** 导出时已标明无法带上的图 + 恢复时失败的图 */
  unresolvedImageRefs: Array<{
    ownerId: string
    memoryItemId: string
    refId: string
    reason: string
  }>
  manifest: SignOutPreservationManifest | null
}

/** 安全解析 UTF-8 JSON；失败返回 null（不抛）。 */
function tryDecodeUtf8Json(bytes: Uint8Array): unknown | null {
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as unknown
  } catch {
    return null
  }
}

/**
 * 从保全 zip 恢复 Backup + 媒体。
 * 无 backup.json → 失败；媒体 / 侧车 JSON 失败记入 unresolved，不整单翻车（Backup 已落）。
 */
export async function importSignOutPreservationZip(
  zipBytes: Uint8Array
): Promise<ImportSignOutPreservationZipResult> {
  // P1-10：整段 zip（backup + 媒体）持同一锁，避免与 JSON 恢复失同步
  return withLocalMemoryImportLock(() => importSignOutPreservationZipUnlocked(zipBytes))
}

async function importSignOutPreservationZipUnlocked(
  zipBytes: Uint8Array
): Promise<ImportSignOutPreservationZipResult> {
  const startedAt = flowStart('Import', '恢复退出保全 zip')
  try {
    const entries = readZipStore(zipBytes)
    const byPath = new Map(entries.map(entry => [entry.path, entry.bytes]))

    const backupBytes = byPath.get('backup.json')
    if (!backupBytes) {
      throw new LocalMemoryImportError('LOCAL_IMPORT_INVALID_FORMAT', 'zip missing backup.json')
    }

    const backupResult = await importLocalMemoryBackup({
      content: new TextDecoder().decode(backupBytes),
      alreadyLocked: true
    })

    let manifest: SignOutPreservationManifest | null = null
    const unresolvedImageRefs: ImportSignOutPreservationZipResult['unresolvedImageRefs'] = []
    const manifestBytes = byPath.get('manifest.json')
    if (manifestBytes) {
      const rawManifest = tryDecodeUtf8Json(manifestBytes)
      if (rawManifest == null) {
        logger.warn('Import', '保全 zip manifest 非法 JSON，继续恢复')
        unresolvedImageRefs.push({
          ownerId: '',
          memoryItemId: '',
          refId: 'manifest.json',
          reason: 'manifest_json_invalid'
        })
      } else {
        const parsedManifest = manifestSchema.safeParse(rawManifest)
        if (parsedManifest.success) {
          manifest = parsedManifest.data
          unresolvedImageRefs.push(...parsedManifest.data.missingImageRefs)
        } else {
          logger.warn('Import', '保全 zip manifest schema 失败，继续恢复', {
            issues: parsedManifest.error.issues.slice(0, 3)
          })
          unresolvedImageRefs.push({
            ownerId: '',
            memoryItemId: '',
            refId: 'manifest.json',
            reason: 'manifest_schema_invalid'
          })
        }
      }
    }

    let restoredAssets = 0
    let skippedAssets = 0
    const mediaWatermarkCandidates: string[] = []
    const mediaIndexBytes = byPath.get('media-index.json')
    if (mediaIndexBytes) {
      const rawIndex = tryDecodeUtf8Json(mediaIndexBytes)
      if (rawIndex == null) {
        logger.warn('Import', '保全 zip media-index 非法 JSON，跳过媒体恢复')
        skippedAssets += 1
        unresolvedImageRefs.push({
          ownerId: '',
          memoryItemId: '',
          refId: 'media-index.json',
          reason: 'media_index_json_invalid'
        })
      } else {
        const indexParsed = z.array(mediaIndexEntrySchema).safeParse(rawIndex)
        if (!indexParsed.success) {
          logger.warn('Import', '保全 zip media-index schema 失败', {
            issues: indexParsed.error.issues.slice(0, 3)
          })
          skippedAssets += 1
          unresolvedImageRefs.push({
            ownerId: '',
            memoryItemId: '',
            refId: 'media-index.json',
            reason: 'media_index_schema_invalid'
          })
        } else {
          const currentOwnerId = await getCurrentOwnerId()
          for (const entry of indexParsed.data) {
            // 落库前：ref 指向的摘录须在当前 owner 下存在且未软删
            const liveRefs = []
            for (const ref of entry.refs) {
              const item = await memoryItemRepository.getById(ref.memoryItemId, currentOwnerId, {
                includeDeleted: true
              })
              if (item == null || item.ownerId !== currentOwnerId) {
                unresolvedImageRefs.push({
                  ownerId: currentOwnerId,
                  memoryItemId: ref.memoryItemId,
                  refId: ref.id,
                  reason: 'memory_item_missing'
                })
                continue
              }
              if (item.deletedAt != null) {
                unresolvedImageRefs.push({
                  ownerId: currentOwnerId,
                  memoryItemId: ref.memoryItemId,
                  refId: ref.id,
                  reason: 'memory_item_soft_deleted'
                })
                continue
              }
              liveRefs.push(ref)
            }
            if (liveRefs.length === 0) {
              skippedAssets += 1
              continue
            }

            const assetBytes = byPath.get(entry.relativePath)
            if (!assetBytes) {
              skippedAssets += 1
              for (const ref of liveRefs) {
                unresolvedImageRefs.push({
                  ownerId: currentOwnerId,
                  memoryItemId: ref.memoryItemId,
                  refId: ref.id,
                  reason: 'asset_bytes_missing'
                })
              }
              continue
            }
            if (assetBytes.byteLength !== entry.blob.byteSize) {
              skippedAssets += 1
              for (const ref of liveRefs) {
                unresolvedImageRefs.push({
                  ownerId: currentOwnerId,
                  memoryItemId: ref.memoryItemId,
                  refId: ref.id,
                  reason: 'asset_byte_mismatch'
                })
              }
              continue
            }

            const actualSha = await sha256HexOfBytes(assetBytes)
            if (actualSha !== entry.blob.sha256) {
              skippedAssets += 1
              for (const ref of liveRefs) {
                unresolvedImageRefs.push({
                  ownerId: currentOwnerId,
                  memoryItemId: ref.memoryItemId,
                  refId: ref.id,
                  reason: 'asset_sha256_mismatch'
                })
              }
              continue
            }

            const buffer = assetBytes.buffer.slice(
              assetBytes.byteOffset,
              assetBytes.byteOffset + assetBytes.byteLength
            ) as ArrayBuffer

            const blobRecord = {
              ...entry.blob,
              id: buildMemoryMediaBlobId(currentOwnerId, entry.blob.sha256),
              ownerId: currentOwnerId,
              bytes: buffer,
              thumbBytes: null,
              thumbByteSize: 0,
              thumbWidth: 0,
              thumbHeight: 0,
              thumbMimeType: null,
              lastAccessedAt: new Date().toISOString(),
              // 账号桶恢复：清除已传标记，计入 pending 并交由上传队列补传
              cloudUploadedWebAt: null,
              cloudUploadedOrigAt: null,
              bytesLocalPending: false
            }

            const refs = liveRefs.map(ref => ({
              ...ref,
              id: buildMemoryMediaRefId(currentOwnerId, ref.memoryItemId, ref.refKey),
              ownerId: currentOwnerId,
              blobSha256: entry.blob.sha256,
              status: 'ready' as const
            }))

            try {
              await memoryMediaRepository.putBlobWithRefsAtomic({
                blob: blobRecord,
                refs
              })
              for (const ref of refs) {
                mediaWatermarkCandidates.push(ref.updatedAt)
              }
              mediaWatermarkCandidates.push(blobRecord.createdAt)
              restoredAssets += 1
            } catch (error) {
              skippedAssets += 1
              logger.warn('Import', '保全 zip 媒体落库失败', {
                relativePath: entry.relativePath,
                error: error instanceof Error ? error.message : String(error)
              })
              for (const ref of liveRefs) {
                unresolvedImageRefs.push({
                  ownerId: currentOwnerId,
                  memoryItemId: ref.memoryItemId,
                  refId: ref.id,
                  reason: 'put_failed'
                })
              }
            }
          }
        }
      }
    }

    if (restoredAssets > 0) {
      await rollbackSyncPushWatermarksAfterImport(mediaWatermarkCandidates)
      kickMediaUploadQueue()
    }

    // 媒体段结束再失效一次，与 JSON 路径缓存口径对齐（P1-10）
    invalidateBookmarkSyncAlignmentCache()

    flowOk('Import', '恢复退出保全 zip', startedAt, {
      restoredItems: backupResult.restoredItems,
      restoredNotes: backupResult.restoredNotes,
      restoredAssets,
      skippedAssets,
      unresolvedImageRefCount: unresolvedImageRefs.length
    })
    return {
      ...backupResult,
      restoredAssets,
      skippedAssets,
      unresolvedImageRefs,
      manifest
    }
  } catch (error) {
    flowFail('Import', '恢复退出保全 zip', startedAt, error)
    if (error instanceof LocalMemoryImportError) {
      throw error
    }
    if (isIndexedDbQuotaExceededError(error)) {
      throw new LocalMemoryImportError('LOCAL_IMPORT_QUOTA_EXCEEDED')
    }
    throw new LocalMemoryImportError(
      'LOCAL_IMPORT_FAILED',
      error instanceof Error ? error.message : String(error)
    )
  }
}
