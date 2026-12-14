/**
 * 退出保全 zip 恢复：读 backup.json → 既有 Backup 导入；读 media-index + assets → 媒体表。
 * 无法恢复的引用在结果中明示，不静默宣称完整。
 */

import { z } from 'zod'

import type { SignOutPreservationManifest } from '@/application/capture/assemble-sign-out-preservation-export'
import {
  LocalMemoryImportError,
  importLocalMemoryBackup,
  type LocalMemoryImportResult
} from '@/application/capture/import-local-memory-service'
import { readZipStore } from '@/core/common/zip-store'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import {
  MemoryMediaBlobMetaSchema,
  MemoryMediaRefRecordSchema,
  buildMemoryMediaBlobId,
  buildMemoryMediaRefId
} from '@/infrastructure/indexeddb/memory-media-types'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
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

function decodeUtf8Json(bytes: Uint8Array): unknown {
  return JSON.parse(new TextDecoder().decode(bytes)) as unknown
}

/**
 * 从保全 zip 恢复 Backup + 媒体。
 * 无 backup.json → 失败；媒体失败记入 unresolved，不整单翻车（Backup 已落）。
 */
export async function importSignOutPreservationZip(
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
      content: new TextDecoder().decode(backupBytes)
    })

    let manifest: SignOutPreservationManifest | null = null
    const unresolvedImageRefs: ImportSignOutPreservationZipResult['unresolvedImageRefs'] = []
    const manifestBytes = byPath.get('manifest.json')
    if (manifestBytes) {
      const parsedManifest = manifestSchema.safeParse(decodeUtf8Json(manifestBytes))
      if (parsedManifest.success) {
        manifest = parsedManifest.data
        unresolvedImageRefs.push(...parsedManifest.data.missingImageRefs)
      } else {
        logger.warn('Import', '保全 zip manifest 无法解析，继续恢复 Backup', {
          issues: parsedManifest.error.issues.slice(0, 3)
        })
      }
    }

    let restoredAssets = 0
    let skippedAssets = 0
    const mediaIndexBytes = byPath.get('media-index.json')
    if (mediaIndexBytes) {
      const rawIndex = decodeUtf8Json(mediaIndexBytes)
      const indexParsed = z.array(mediaIndexEntrySchema).safeParse(rawIndex)
      if (!indexParsed.success) {
        logger.warn('Import', '保全 zip media-index 无法解析', {
          issues: indexParsed.error.issues.slice(0, 3)
        })
      } else {
        const currentOwnerId = await getCurrentOwnerId()
        for (const entry of indexParsed.data) {
          const assetBytes = byPath.get(entry.relativePath)
          if (!assetBytes) {
            skippedAssets += 1
            for (const ref of entry.refs) {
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
            for (const ref of entry.refs) {
              unresolvedImageRefs.push({
                ownerId: currentOwnerId,
                memoryItemId: ref.memoryItemId,
                refId: ref.id,
                reason: 'asset_byte_mismatch'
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
            lastAccessedAt: new Date().toISOString()
          }

          const refs = entry.refs.map(ref => ({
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
            restoredAssets += 1
          } catch (error) {
            skippedAssets += 1
            logger.warn('Import', '保全 zip 媒体落库失败', {
              relativePath: entry.relativePath,
              error: error instanceof Error ? error.message : String(error)
            })
            for (const ref of entry.refs) {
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
    throw new LocalMemoryImportError(
      'LOCAL_IMPORT_FAILED',
      error instanceof Error ? error.message : String(error)
    )
  }
}
