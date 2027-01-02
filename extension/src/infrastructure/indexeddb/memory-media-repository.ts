/**
 * 摘录媒体旁路三表读写：refs / blobs / meta。
 * 引用计数唯一真相 = `by_owner_blob` 索引计数；不维护整数计数器。
 */

import { normalizeOwnerBucketId } from '@/core/identity/owner-bucket-id'
import {
  MEMORY_MEDIA_BLOB_INDEX_BY_OWNER,
  MEMORY_MEDIA_BLOB_STORE,
  MEMORY_MEDIA_META_STORE,
  MEMORY_MEDIA_REF_INDEX_BY_OWNER,
  MEMORY_MEDIA_REF_INDEX_BY_OWNER_BLOB,
  MEMORY_MEDIA_REF_INDEX_BY_OWNER_ITEM,
  MEMORY_MEDIA_REF_STORE
} from '@/infrastructure/indexeddb/constants'
import { reconcilePendingVaultPurgeAfterOwnerWrite } from '@/infrastructure/identity/reconcile-pending-vault-purge-on-owner-write'
import { initializeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import {
  MEMORY_MEDIA_ORPHAN_SWEEP_LIMIT,
  MEMORY_MEDIA_SOFT_QUOTA_BYTES,
  MemoryMediaBlobMetaSchema,
  MemoryMediaMetaRowSchema,
  MemoryMediaRefRecordSchema,
  buildMemoryMediaBlobId,
  buildMemoryMediaRefId,
  type MemoryMediaBlobRecord,
  type MemoryMediaFailureCode,
  type MemoryMediaMetaRow,
  type MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'
import { logger } from '@/infrastructure/logging/logger'

const MEDIA_TX_STORES = [
  MEMORY_MEDIA_BLOB_STORE,
  MEMORY_MEDIA_REF_STORE,
  MEMORY_MEDIA_META_STORE
] as const

function isArrayBuffer(value: unknown): value is ArrayBuffer {
  return value instanceof ArrayBuffer
}

function parseBlobRecord(raw: unknown): MemoryMediaBlobRecord | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const row = raw as Record<string, unknown>
  const bytesLocalPending = row.bytesLocalPending === true
  if (!isArrayBuffer(row.bytes)) {
    return null
  }
  if (!bytesLocalPending && (row.bytes as ArrayBuffer).byteLength === 0 && row.byteSize !== 0) {
    return null
  }
  const meta = MemoryMediaBlobMetaSchema.safeParse({
    id: row.id,
    ownerId: row.ownerId,
    sha256: row.sha256,
    mimeType: row.mimeType,
    byteSize: row.byteSize,
    width: row.width,
    height: row.height,
    originalByteSize: row.originalByteSize,
    originalMimeType: row.originalMimeType,
    encodedKind: row.encodedKind,
    isAnimated: row.isAnimated,
    hasAlpha: row.hasAlpha,
    thumbByteSize: row.thumbByteSize,
    thumbWidth: row.thumbWidth,
    thumbHeight: row.thumbHeight,
    thumbMimeType: row.thumbMimeType,
    createdAt: row.createdAt,
    lastAccessedAt: row.lastAccessedAt,
    cloudUploadedWebAt: row.cloudUploadedWebAt === undefined ? null : row.cloudUploadedWebAt,
    cloudUploadedOrigAt: row.cloudUploadedOrigAt === undefined ? null : row.cloudUploadedOrigAt,
    bytesLocalPending: bytesLocalPending ? true : undefined
  })
  if (!meta.success) {
    return null
  }
  const thumbBytes =
    row.thumbBytes == null ? null : isArrayBuffer(row.thumbBytes) ? row.thumbBytes : null
  if (row.thumbBytes != null && thumbBytes == null) {
    return null
  }
  const originalBytes =
    row.originalBytes == null ? null : isArrayBuffer(row.originalBytes) ? row.originalBytes : null
  return {
    ...meta.data,
    bytes: row.bytes as ArrayBuffer,
    thumbBytes,
    ...(bytesLocalPending ? { bytesLocalPending: true as const } : {}),
    ...(originalBytes != null ? { originalBytes } : {})
  }
}

function parseRefRecord(raw: unknown): MemoryMediaRefRecord | null {
  return parseRefRecordLenient(raw)
}

function parseMetaRow(raw: unknown): MemoryMediaMetaRow | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const row = raw as Record<string, unknown>
  // 存量 Batch 2 行可能缺 softQuotaWarnedAt
  const parsed = MemoryMediaMetaRowSchema.safeParse({
    ...row,
    softQuotaWarnedAt: row.softQuotaWarnedAt === undefined ? null : row.softQuotaWarnedAt
  })
  return parsed.success ? parsed.data : null
}

function parseRefRecordLenient(raw: unknown): MemoryMediaRefRecord | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const row = raw as Record<string, unknown>
  // 存量 Batch 2 行可能缺 firstFrameOnly
  const parsed = MemoryMediaRefRecordSchema.safeParse({
    ...row,
    firstFrameOnly: row.firstFrameOnly === undefined ? false : row.firstFrameOnly,
    failureCode: row.failureCode === undefined || row.failureCode === null ? null : row.failureCode,
    deletedAt: row.deletedAt === undefined ? null : row.deletedAt
  })
  return parsed.success ? parsed.data : null
}

/** 游标重算 owner 媒体 meta（totalBytes + blobCount）；保留 softQuotaWarnedAt。 */
async function recountMediaMetaInTx(
  blobStore: IDBObjectStore,
  metaStore: IDBObjectStore,
  ownerId: string,
  nowIso: string
): Promise<MemoryMediaMetaRow> {
  const previous = parseMetaRow(await requestToPromise(metaStore.get(ownerId)))
  const index = blobStore.index(MEMORY_MEDIA_BLOB_INDEX_BY_OWNER)
  let totalBytes = 0
  let blobCount = 0
  await new Promise<void>((resolve, reject) => {
    const request = index.openCursor(IDBKeyRange.only(ownerId))
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) {
        resolve()
        return
      }
      const blob = parseBlobRecord(cursor.value)
      if (blob != null && blob.ownerId === ownerId) {
        blobCount += 1
        if (!blob.bytesLocalPending) {
          totalBytes += blob.byteSize
        }
      }
      cursor.continue()
    }
    request.onerror = () => reject(request.error ?? new Error('媒体 meta 重算游标失败'))
  })
  // 零 blob：删 meta 行，勿 put 空行（避免空库假孤儿）
  if (blobCount === 0) {
    await requestToPromise(metaStore.delete(ownerId))
    return {
      ownerId,
      totalBytes: 0,
      blobCount: 0,
      updatedAt: nowIso,
      softQuotaWarnedAt: null
    }
  }
  let softQuotaWarnedAt = previous?.softQuotaWarnedAt ?? null
  if (totalBytes > MEMORY_MEDIA_SOFT_QUOTA_BYTES && softQuotaWarnedAt == null) {
    softQuotaWarnedAt = nowIso
  }
  const row: MemoryMediaMetaRow = {
    ownerId,
    totalBytes,
    blobCount,
    updatedAt: nowIso,
    softQuotaWarnedAt
  }
  await requestToPromise(metaStore.put(row))
  return row
}

async function adjustMetaAfterBlobDelete(
  blobStore: IDBObjectStore,
  metaStore: IDBObjectStore,
  ownerId: string,
  removedByteSize: number,
  nowIso: string
): Promise<void> {
  const metaRaw = await requestToPromise(metaStore.get(ownerId))
  const meta = parseMetaRow(metaRaw)
  if (!meta) {
    await recountMediaMetaInTx(blobStore, metaStore, ownerId, nowIso)
    return
  }
  const nextBytes = meta.totalBytes - removedByteSize
  const nextCount = meta.blobCount - 1
  if (nextBytes < 0 || nextCount < 0) {
    await recountMediaMetaInTx(blobStore, metaStore, ownerId, nowIso)
    return
  }
  if (nextCount === 0) {
    if (nextBytes !== 0) {
      await recountMediaMetaInTx(blobStore, metaStore, ownerId, nowIso)
      return
    }
    await requestToPromise(metaStore.delete(ownerId))
    return
  }
  let softQuotaWarnedAt = meta.softQuotaWarnedAt
  if (nextBytes > MEMORY_MEDIA_SOFT_QUOTA_BYTES && softQuotaWarnedAt == null) {
    softQuotaWarnedAt = nowIso
  }
  await requestToPromise(
    metaStore.put({
      ownerId,
      totalBytes: nextBytes,
      blobCount: nextCount,
      updatedAt: nowIso,
      softQuotaWarnedAt
    } satisfies MemoryMediaMetaRow)
  )
}

async function listRefsByItemInTx(
  refStore: IDBObjectStore,
  ownerId: string,
  memoryItemId: string
): Promise<MemoryMediaRefRecord[]> {
  const index = refStore.index(MEMORY_MEDIA_REF_INDEX_BY_OWNER_ITEM)
  const raws = await requestToPromise(index.getAll([ownerId, memoryItemId]))
  const list = Array.isArray(raws) ? raws : raws == null ? [] : [raws]
  return list
    .map(parseRefRecord)
    .filter((row): row is MemoryMediaRefRecord => row != null && row.ownerId === ownerId)
}

async function countBlobRefsInTx(
  refStore: IDBObjectStore,
  ownerId: string,
  blobSha256: string
): Promise<number> {
  const index = refStore.index(MEMORY_MEDIA_REF_INDEX_BY_OWNER_BLOB)
  const count = await requestToPromise(index.count([ownerId, blobSha256]))
  return typeof count === 'number' ? count : 0
}

export type ReleaseMediaResult = {
  /** 删除的 ref 行数 */
  releasedRefs: number
  /** 物理删除的 blob 行数 */
  deletedBlobs: number
}

export type SweepOrphanMediaResult = {
  deletedRefs: number
  deletedBlobs: number
  purgedOwnerBuckets: number
  hitLimit: boolean
}

export class MemoryMediaRepository {
  async ensureReady(): Promise<void> {
    await initializeMemoryDatabase()
  }

  /** 按条目查全部媒体 refs。 */
  async listRefsByItem(ownerId: string, memoryItemId: string): Promise<MemoryMediaRefRecord[]> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_MEDIA_REF_STORE,
      'readonly',
      async transaction => {
        return listRefsByItemInTx(
          transaction.objectStore(MEMORY_MEDIA_REF_STORE),
          ownerId,
          memoryItemId
        )
      }
    )
  }

  /**
   * 只读：活摘录条目上 ready refs 的 distinct sha256（跨条目/跨桶同图计 1）。
   * 零引用 blob 与调用方未传入的软删摘录不计；与退出 zip assetCount 同口径。
   * 不写 meta、不自愈。
   */
  async countDistinctReadySha256ForItems(
    items: ReadonlyArray<{ ownerId: string; id: string }>
  ): Promise<number> {
    if (items.length === 0) {
      return 0
    }
    await this.ensureReady()
    const shas = new Set<string>()
    return indexedDBManager.withTransaction(
      MEMORY_MEDIA_REF_STORE,
      'readonly',
      async transaction => {
        const refStore = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        for (const item of items) {
          const refs = await listRefsByItemInTx(refStore, item.ownerId, item.id)
          for (const ref of refs) {
            if (ref.status === 'ready' && ref.blobSha256) {
              shas.add(ref.blobSha256)
            }
          }
        }
        return shas.size
      }
    )
  }

  /** 批量写入 / 覆盖 refs（不碰 blob / meta）。 */
  async putRefsMany(refs: readonly MemoryMediaRefRecord[]): Promise<number> {
    if (refs.length === 0) {
      return 0
    }
    await this.ensureReady()
    const validated: MemoryMediaRefRecord[] = []
    for (const ref of refs) {
      const parsed = MemoryMediaRefRecordSchema.safeParse({
        ...ref,
        id: buildMemoryMediaRefId(ref.ownerId, ref.memoryItemId, ref.refKey)
      })
      if (!parsed.success) {
        logger.warn('Memory', '媒体 ref schema 失败，跳过', {
          issues: parsed.error.issues.slice(0, 3)
        })
        continue
      }
      validated.push(parsed.data)
    }
    if (validated.length === 0) {
      return 0
    }
    const written = await indexedDBManager.withTransaction(
      MEMORY_MEDIA_REF_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        for (const row of validated) {
          await requestToPromise(store.put(row))
        }
        return validated.length
      }
    )
    const owners = new Set(validated.map(row => row.ownerId))
    for (const ownerId of owners) {
      reconcilePendingVaultPurgeAfterOwnerWrite(ownerId)
    }
    return written
  }

  /**
   * 原子落库：同一事务写 blob + 关联 refs（标 ready）+ 增量/自愈 meta。
   * 已存在同 sha256 blob 时覆盖字节并刷新 lastAccessedAt；refs 一律 upsert。
   */
  async putBlobWithRefsAtomic(input: {
    blob: MemoryMediaBlobRecord
    refs: readonly MemoryMediaRefRecord[]
  }): Promise<void> {
    await this.ensureReady()
    const blobId = buildMemoryMediaBlobId(input.blob.ownerId, input.blob.sha256)
    const blobMeta = MemoryMediaBlobMetaSchema.parse({
      ...input.blob,
      id: blobId
    })
    if (!isArrayBuffer(input.blob.bytes)) {
      throw new Error('媒体 blob.bytes 无效')
    }
    if (input.blob.thumbBytes != null && !isArrayBuffer(input.blob.thumbBytes)) {
      throw new Error('媒体 blob.thumbBytes 无效')
    }
    const toStore: MemoryMediaBlobRecord = {
      ...blobMeta,
      bytes: input.blob.bytes,
      thumbBytes: input.blob.thumbBytes
    }
    const refs: MemoryMediaRefRecord[] = []
    for (const ref of input.refs) {
      const parsed = MemoryMediaRefRecordSchema.safeParse({
        ...ref,
        id: buildMemoryMediaRefId(ref.ownerId, ref.memoryItemId, ref.refKey),
        ownerId: toStore.ownerId,
        blobSha256: toStore.sha256,
        status: 'ready'
      })
      if (!parsed.success) {
        throw new Error(`媒体 ref schema 失败: ${parsed.error.issues[0]?.message ?? 'unknown'}`)
      }
      refs.push(parsed.data)
    }

    await indexedDBManager.withTransaction([...MEDIA_TX_STORES], 'readwrite', async transaction => {
      const blobStore = transaction.objectStore(MEMORY_MEDIA_BLOB_STORE)
      const refStore = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
      const metaStore = transaction.objectStore(MEMORY_MEDIA_META_STORE)

      const previous = parseBlobRecord(await requestToPromise(blobStore.get(toStore.id)))
      const previousBytes = previous?.byteSize ?? 0
      await requestToPromise(blobStore.put(toStore))

      for (const ref of refs) {
        await requestToPromise(refStore.put(ref))
      }

      const nowIso = toStore.lastAccessedAt
      const metaRaw = await requestToPromise(metaStore.get(toStore.ownerId))
      const meta = parseMetaRow(metaRaw)
      if (!meta) {
        await recountMediaMetaInTx(blobStore, metaStore, toStore.ownerId, nowIso)
        return
      }
      const nextBytes = meta.totalBytes - previousBytes + toStore.byteSize
      const nextCount = previous ? meta.blobCount : meta.blobCount + 1
      if (nextBytes < 0 || nextCount < 0) {
        await recountMediaMetaInTx(blobStore, metaStore, toStore.ownerId, nowIso)
        return
      }
      let softQuotaWarnedAt = meta.softQuotaWarnedAt
      if (nextBytes > MEMORY_MEDIA_SOFT_QUOTA_BYTES && softQuotaWarnedAt == null) {
        softQuotaWarnedAt = nowIso
      }
      await requestToPromise(
        metaStore.put({
          ownerId: toStore.ownerId,
          totalBytes: nextBytes,
          blobCount: nextCount,
          updatedAt: nowIso,
          softQuotaWarnedAt
        } satisfies MemoryMediaMetaRow)
      )
    })
    reconcilePendingVaultPurgeAfterOwnerWrite(toStore.ownerId)
  }

  /** 读 meta；缺失或漂移时游标自愈重算并写回。 */
  async recountMeta(ownerId: string): Promise<MemoryMediaMetaRow> {
    await this.ensureReady()
    const nowIso = new Date().toISOString()
    return indexedDBManager.withTransaction(
      [MEMORY_MEDIA_BLOB_STORE, MEMORY_MEDIA_META_STORE],
      'readwrite',
      async transaction => {
        return recountMediaMetaInTx(
          transaction.objectStore(MEMORY_MEDIA_BLOB_STORE),
          transaction.objectStore(MEMORY_MEDIA_META_STORE),
          ownerId,
          nowIso
        )
      }
    )
  }

  /** 测试/诊断：读持久化 meta（不自愈）。 */
  async getMeta(ownerId: string): Promise<MemoryMediaMetaRow | null> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_MEDIA_META_STORE,
      'readonly',
      async transaction => {
        return parseMetaRow(
          await requestToPromise(transaction.objectStore(MEMORY_MEDIA_META_STORE).get(ownerId))
        )
      }
    )
  }

  /** 测试/诊断：按 sha256 取 blob。 */
  async getBlob(ownerId: string, sha256: string): Promise<MemoryMediaBlobRecord | null> {
    await this.ensureReady()
    const id = buildMemoryMediaBlobId(ownerId, sha256)
    return indexedDBManager.withTransaction(
      MEMORY_MEDIA_BLOB_STORE,
      'readonly',
      async transaction => {
        return parseBlobRecord(
          await requestToPromise(transaction.objectStore(MEMORY_MEDIA_BLOB_STORE).get(id))
        )
      }
    )
  }

  /**
   * 释放若干条目的全部媒体引用：单事务删 refs，零引用 blob 物理删并扣减 meta。
   * 共享图：删一留一。
   */
  async releaseMediaForMemoryItems(
    ownerId: string,
    itemIds: readonly string[]
  ): Promise<ReleaseMediaResult> {
    const uniqueIds = [...new Set(itemIds.map(id => id.trim()).filter(Boolean))]
    if (uniqueIds.length === 0) {
      return { releasedRefs: 0, deletedBlobs: 0 }
    }
    await this.ensureReady()
    const nowIso = new Date().toISOString()
    return indexedDBManager.withTransaction(
      [...MEDIA_TX_STORES],
      'readwrite',
      async transaction => {
        const blobStore = transaction.objectStore(MEMORY_MEDIA_BLOB_STORE)
        const refStore = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        const metaStore = transaction.objectStore(MEMORY_MEDIA_META_STORE)

        let releasedRefs = 0
        const affectedSha = new Set<string>()
        const refLists = await Promise.all(
          uniqueIds.map(itemId => listRefsByItemInTx(refStore, ownerId, itemId))
        )
        const refsToUpdate: MemoryMediaRefRecord[] = []
        for (const refs of refLists) {
          for (const ref of refs) {
            if (ref.deletedAt != null) {
              continue
            }
            if (ref.blobSha256) {
              affectedSha.add(ref.blobSha256)
            }
            refsToUpdate.push({
              ...ref,
              deletedAt: nowIso,
              updatedAt: nowIso
            })
          }
        }
        if (refsToUpdate.length > 0) {
          await Promise.all(refsToUpdate.map(next => requestToPromise(refStore.put(next))))
          releasedRefs = refsToUpdate.length
        }

        let deletedBlobs = 0
        for (const sha256 of affectedSha) {
          const remaining = await countBlobRefsInTx(refStore, ownerId, sha256)
          if (remaining > 0) {
            continue
          }
          const blobId = buildMemoryMediaBlobId(ownerId, sha256)
          const blob = parseBlobRecord(await requestToPromise(blobStore.get(blobId)))
          if (!blob) {
            continue
          }
          await requestToPromise(blobStore.delete(blobId))
          deletedBlobs += 1
          await adjustMetaAfterBlobDelete(blobStore, metaStore, ownerId, blob.byteSize, nowIso)
        }

        if (releasedRefs > 0 || deletedBlobs > 0) {
          logger.info('Memory', '已释放条目媒体引用', {
            ownerId,
            itemCount: uniqueIds.length,
            releasedRefs,
            deletedBlobs
          })
        }
        return { releasedRefs, deletedBlobs }
      }
    )
  }

  /** `purgeOwnerLocalData`：硬清该 owner 三表至 0 行。 */
  async clearOwner(ownerId: string): Promise<{ refs: number; blobs: number; meta: number }> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      [...MEDIA_TX_STORES],
      'readwrite',
      async transaction => {
        const blobStore = transaction.objectStore(MEMORY_MEDIA_BLOB_STORE)
        const refStore = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        const metaStore = transaction.objectStore(MEMORY_MEDIA_META_STORE)

        const blobKeys = (await requestToPromise(
          blobStore.index(MEMORY_MEDIA_BLOB_INDEX_BY_OWNER).getAllKeys(ownerId)
        )) as IDBValidKey[]
        for (const key of blobKeys) {
          await requestToPromise(blobStore.delete(key))
        }

        const refKeys = (await requestToPromise(
          refStore.index(MEMORY_MEDIA_REF_INDEX_BY_OWNER).getAllKeys(ownerId)
        )) as IDBValidKey[]
        for (const key of refKeys) {
          await requestToPromise(refStore.delete(key))
        }

        const hadMeta = parseMetaRow(await requestToPromise(metaStore.get(ownerId))) != null
        if (hadMeta) {
          await requestToPromise(metaStore.delete(ownerId))
        }

        return {
          refs: refKeys.length,
          blobs: blobKeys.length,
          meta: hadMeta ? 1 : 0
        }
      }
    )
  }

  /**
   * 全量 owner 迁移：refs / blobs / meta 全迁；目标已有同 hash blob 时合并去重不丢数据。
   * 书签-only 路径勿调用（媒体随摘录留给 purge）。
   */
  async remapOwnerId(
    fromOwnerId: string,
    toOwnerId: string
  ): Promise<{
    remappedRefs: number
    remappedBlobs: number
  }> {
    if (fromOwnerId === toOwnerId) {
      return { remappedRefs: 0, remappedBlobs: 0 }
    }
    await this.ensureReady()
    const nowIso = new Date().toISOString()
    return indexedDBManager.withTransaction(
      [...MEDIA_TX_STORES],
      'readwrite',
      async transaction => {
        const blobStore = transaction.objectStore(MEMORY_MEDIA_BLOB_STORE)
        const refStore = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        const metaStore = transaction.objectStore(MEMORY_MEDIA_META_STORE)

        const fromBlobKeys = (await requestToPromise(
          blobStore.index(MEMORY_MEDIA_BLOB_INDEX_BY_OWNER).getAllKeys(fromOwnerId)
        )) as IDBValidKey[]
        const fromRefKeys = (await requestToPromise(
          refStore.index(MEMORY_MEDIA_REF_INDEX_BY_OWNER).getAllKeys(fromOwnerId)
        )) as IDBValidKey[]

        if (fromBlobKeys.length === 0 && fromRefKeys.length === 0) {
          await requestToPromise(metaStore.delete(fromOwnerId))
          return { remappedRefs: 0, remappedBlobs: 0 }
        }

        let remappedBlobs = 0
        for (const key of fromBlobKeys) {
          const row = parseBlobRecord(await requestToPromise(blobStore.get(key)))
          if (!row || row.ownerId !== fromOwnerId) {
            continue
          }
          const newId = buildMemoryMediaBlobId(toOwnerId, row.sha256)
          const existing = parseBlobRecord(await requestToPromise(blobStore.get(newId)))
          if (!existing) {
            await requestToPromise(
              blobStore.put({
                ...row,
                id: newId,
                ownerId: toOwnerId,
                cloudUploadedWebAt: null,
                cloudUploadedOrigAt: null
              } satisfies MemoryMediaBlobRecord)
            )
          }
          // 目标已有同 hash：保留目标行（不丢数据），删源行
          if (row.id !== newId) {
            await requestToPromise(blobStore.delete(row.id))
          }
          remappedBlobs += 1
        }

        let remappedRefs = 0
        for (const key of fromRefKeys) {
          const row = parseRefRecord(await requestToPromise(refStore.get(key)))
          if (!row || row.ownerId !== fromOwnerId) {
            continue
          }
          const newId = buildMemoryMediaRefId(toOwnerId, row.memoryItemId, row.refKey)
          const existing = parseRefRecord(await requestToPromise(refStore.get(newId)))
          const keepExisting = existing != null && existing.updatedAt > row.updatedAt
          if (!keepExisting) {
            await requestToPromise(
              refStore.put({
                ...row,
                id: newId,
                ownerId: toOwnerId,
                deletedAt: null
              } satisfies MemoryMediaRefRecord)
            )
          }
          if (row.id !== newId) {
            await requestToPromise(refStore.delete(row.id))
          }
          remappedRefs += 1
        }

        await requestToPromise(metaStore.delete(fromOwnerId))
        await recountMediaMetaInTx(blobStore, metaStore, toOwnerId, nowIso)

        logger.info('Memory', '媒体桶已 remap', {
          fromOwnerId,
          toOwnerId,
          remappedRefs,
          remappedBlobs
        })
        return { remappedRefs, remappedBlobs }
      }
    )
  }

  /**
   * 孤儿清扫：软删/缺失条目的 refs → 零引用 blobs → 无条目的孤儿 owner 媒体桶。
   * 幂等；单次有上限。
   */
  async sweepOrphans(input: {
    ownerId: string
    /** 仍存活（未软删）的 memoryItemId */
    liveItemIds: ReadonlySet<string>
    /** 库内已知条目 id（含软删）；缺条目不扫 refs，防 refs 早于 memory_items */
    existingItemIds?: ReadonlySet<string>
    limit?: number
  }): Promise<SweepOrphanMediaResult> {
    await this.ensureReady()
    const limit = input.limit ?? MEMORY_MEDIA_ORPHAN_SWEEP_LIMIT
    const nowIso = new Date().toISOString()
    return indexedDBManager.withTransaction(
      [...MEDIA_TX_STORES],
      'readwrite',
      async transaction => {
        const blobStore = transaction.objectStore(MEMORY_MEDIA_BLOB_STORE)
        const refStore = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        const metaStore = transaction.objectStore(MEMORY_MEDIA_META_STORE)

        let deletedRefs = 0
        let deletedBlobs = 0
        let hitLimit = false
        const affectedSha = new Set<string>()

        const refIndex = refStore.index(MEMORY_MEDIA_REF_INDEX_BY_OWNER)
        const refRaws = await requestToPromise(refIndex.getAll(input.ownerId))
        const refs = (Array.isArray(refRaws) ? refRaws : [])
          .map(parseRefRecord)
          .filter(
            (row): row is MemoryMediaRefRecord => row != null && row.ownerId === input.ownerId
          )

        for (const ref of refs) {
          if (input.liveItemIds.has(ref.memoryItemId)) {
            continue
          }
          if (input.existingItemIds != null && !input.existingItemIds.has(ref.memoryItemId)) {
            continue
          }
          // 未推墓碑：留给媒体 refs push / 收割，硬删会漏云侧删除
          if (ref.deletedAt != null) {
            continue
          }
          if (deletedRefs >= limit) {
            hitLimit = true
            break
          }
          if (ref.blobSha256) {
            affectedSha.add(ref.blobSha256)
          }
          const next: MemoryMediaRefRecord = {
            ...ref,
            deletedAt: nowIso,
            updatedAt: nowIso
          }
          await requestToPromise(refStore.put(next))
          deletedRefs += 1
        }

        for (const sha256 of affectedSha) {
          if (deletedBlobs + deletedRefs >= limit * 2) {
            hitLimit = true
            break
          }
          const remaining = await countBlobRefsInTx(refStore, input.ownerId, sha256)
          if (remaining > 0) {
            continue
          }
          const blobId = buildMemoryMediaBlobId(input.ownerId, sha256)
          const blob = parseBlobRecord(await requestToPromise(blobStore.get(blobId)))
          if (!blob) {
            continue
          }
          await requestToPromise(blobStore.delete(blobId))
          deletedBlobs += 1
          await adjustMetaAfterBlobDelete(
            blobStore,
            metaStore,
            input.ownerId,
            blob.byteSize,
            nowIso
          )
        }

        // 零引用残留 blob（无 ref 指向）
        if (!hitLimit) {
          const blobIndex = blobStore.index(MEMORY_MEDIA_BLOB_INDEX_BY_OWNER)
          const blobRaws = await requestToPromise(blobIndex.getAll(input.ownerId))
          const blobs = (Array.isArray(blobRaws) ? blobRaws : [])
            .map(parseBlobRecord)
            .filter(
              (row): row is MemoryMediaBlobRecord => row != null && row.ownerId === input.ownerId
            )
          for (const blob of blobs) {
            if (deletedBlobs >= limit) {
              hitLimit = true
              break
            }
            const remaining = await countBlobRefsInTx(refStore, input.ownerId, blob.sha256)
            if (remaining > 0) {
              continue
            }
            await requestToPromise(blobStore.delete(blob.id))
            deletedBlobs += 1
            await adjustMetaAfterBlobDelete(
              blobStore,
              metaStore,
              input.ownerId,
              blob.byteSize,
              nowIso
            )
          }
        }

        return {
          deletedRefs,
          deletedBlobs,
          purgedOwnerBuckets: 0,
          hitLimit
        }
      }
    )
  }

  /** 列出三表中出现过的全部 ownerId（孤儿桶清扫用）。 */
  async listDistinctOwnerIds(): Promise<string[]> {
    await this.ensureReady()
    return indexedDBManager.withTransaction([...MEDIA_TX_STORES], 'readonly', async transaction => {
      const owners = new Set<string>()

      const collectIndexOwnerIds = (index: IDBIndex): Promise<void> =>
        new Promise((resolve, reject) => {
          // index cursor.key = 索引键（ownerId）；getAllKeys 返回的是主键，不能当 owner
          const request = index.openKeyCursor()
          request.onsuccess = () => {
            const cursor = request.result
            if (!cursor) {
              resolve()
              return
            }
            if (typeof cursor.key === 'string') {
              const ownerId = normalizeOwnerBucketId(cursor.key)
              if (ownerId) {
                owners.add(ownerId)
              }
            }
            cursor.continue()
          }
          request.onerror = () => reject(request.error ?? new Error('媒体 owner 扫索引失败'))
        })

      await collectIndexOwnerIds(
        transaction.objectStore(MEMORY_MEDIA_BLOB_STORE).index(MEMORY_MEDIA_BLOB_INDEX_BY_OWNER)
      )
      await collectIndexOwnerIds(
        transaction.objectStore(MEMORY_MEDIA_REF_STORE).index(MEMORY_MEDIA_REF_INDEX_BY_OWNER)
      )

      await new Promise<void>((resolve, reject) => {
        const request = transaction.objectStore(MEMORY_MEDIA_META_STORE).openKeyCursor()
        request.onsuccess = () => {
          const cursor = request.result
          if (!cursor) {
            resolve()
            return
          }
          if (typeof cursor.key === 'string') {
            const ownerId = normalizeOwnerBucketId(cursor.key)
            if (ownerId) {
              owners.add(ownerId)
            }
          }
          cursor.continue()
        }
        request.onerror = () => reject(request.error ?? new Error('媒体 meta 扫 owner 失败'))
      })

      return [...owners]
    })
  }

  /** 按 owner 统计三表行数（测试）。 */
  async countByOwner(ownerId: string): Promise<{ refs: number; blobs: number; meta: number }> {
    await this.ensureReady()
    return indexedDBManager.withTransaction([...MEDIA_TX_STORES], 'readonly', async transaction => {
      const blobs = await requestToPromise(
        transaction
          .objectStore(MEMORY_MEDIA_BLOB_STORE)
          .index(MEMORY_MEDIA_BLOB_INDEX_BY_OWNER)
          .count(ownerId)
      )
      const refs = await requestToPromise(
        transaction
          .objectStore(MEMORY_MEDIA_REF_STORE)
          .index(MEMORY_MEDIA_REF_INDEX_BY_OWNER)
          .count(ownerId)
      )
      const meta = parseMetaRow(
        await requestToPromise(transaction.objectStore(MEMORY_MEDIA_META_STORE).get(ownerId))
      )
      return {
        refs: typeof refs === 'number' ? refs : 0,
        blobs: typeof blobs === 'number' ? blobs : 0,
        meta: meta ? 1 : 0
      }
    })
  }

  /** 按主键读单条 ref。 */
  async getRef(refId: string): Promise<MemoryMediaRefRecord | null> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_MEDIA_REF_STORE,
      'readonly',
      async transaction => {
        return parseRefRecord(
          await requestToPromise(transaction.objectStore(MEMORY_MEDIA_REF_STORE).get(refId))
        )
      }
    )
  }

  /** 覆盖写单条 ref（状态机更新）。 */
  async putRef(ref: MemoryMediaRefRecord): Promise<void> {
    await this.ensureReady()
    const parsed = MemoryMediaRefRecordSchema.parse({
      ...ref,
      id: buildMemoryMediaRefId(ref.ownerId, ref.memoryItemId, ref.refKey)
    })
    await indexedDBManager.withTransaction(
      MEMORY_MEDIA_REF_STORE,
      'readwrite',
      async transaction => {
        await requestToPromise(transaction.objectStore(MEMORY_MEDIA_REF_STORE).put(parsed))
      }
    )
    reconcilePendingVaultPurgeAfterOwnerWrite(parsed.ownerId)
  }

  /**
   * SW 重启：把卡住的 fetching 重置回 pending（幂等）。
   * `staleBeforeIso`：lastAttemptAt 早于此刻（或缺省）视为 stale。
   */
  async resetStaleFetchingToPending(staleBeforeIso: string): Promise<number> {
    await this.ensureReady()
    const nowIso = new Date().toISOString()
    return indexedDBManager.withTransaction(
      MEMORY_MEDIA_REF_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        let reset = 0
        await new Promise<void>((resolve, reject) => {
          const request = store.openCursor()
          request.onsuccess = () => {
            const cursor = request.result
            if (!cursor) {
              resolve()
              return
            }
            const ref = parseRefRecord(cursor.value)
            const staleFetching =
              ref &&
              ref.status === 'fetching' &&
              (ref.lastAttemptAt == null || ref.lastAttemptAt <= staleBeforeIso)
            const staleCloudFetching =
              ref &&
              ref.status === 'cloud_fetching' &&
              (ref.lastAttemptAt == null || ref.lastAttemptAt <= staleBeforeIso)
            if (staleFetching || staleCloudFetching) {
              const next: MemoryMediaRefRecord = {
                ...ref!,
                status: staleCloudFetching ? 'cloud_pending' : 'pending',
                updatedAt: nowIso
              }
              cursor.update(next)
              reset += 1
            }
            cursor.continue()
          }
          request.onerror = () => reject(request.error ?? new Error('重置 stale fetching 失败'))
        })
        return reset
      }
    )
  }

  /**
   * 认领最多 `limit` 条可跑 pending（nextRetryAt 空或已到期）→ fetching。
   * 队列幂等：同 ref 不会被并发双认领（单事务内改状态）。
   */
  async claimPendingRefs(limit: number): Promise<MemoryMediaRefRecord[]> {
    if (limit <= 0) {
      return []
    }
    await this.ensureReady()
    const nowIso = new Date().toISOString()
    return indexedDBManager.withTransaction(
      MEMORY_MEDIA_REF_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        const claimed: MemoryMediaRefRecord[] = []
        await new Promise<void>((resolve, reject) => {
          const request = store.openCursor()
          request.onsuccess = () => {
            const cursor = request.result
            if (!cursor || claimed.length >= limit) {
              resolve()
              return
            }
            const ref = parseRefRecord(cursor.value)
            const due =
              ref != null &&
              ref.status === 'pending' &&
              (ref.nextRetryAt == null || ref.nextRetryAt <= nowIso)
            if (due && ref) {
              const next: MemoryMediaRefRecord = {
                ...ref,
                status: 'fetching',
                attemptCount: ref.attemptCount + 1,
                lastAttemptAt: nowIso,
                updatedAt: nowIso
              }
              cursor.update(next)
              claimed.push(next)
            }
            cursor.continue()
          }
          request.onerror = () => reject(request.error ?? new Error('认领 pending 媒体失败'))
        })
        return claimed
      }
    )
  }

  /**
   * 原子落库且复查摘录未软删：已删/缺失则丢弃字节、删除本 ref，不写 blob。
   * 返回 committed=false 表示竞态丢弃。
   */
  async putBlobWithRefsIfItemAlive(input: {
    blob: MemoryMediaBlobRecord
    refs: readonly MemoryMediaRefRecord[]
    /** 条目 store 名；由调用方注入常量避免循环依赖时也可测 */
    memoryItemStoreName: string
  }): Promise<{ committed: boolean; reason?: 'item_missing_or_deleted' }> {
    await this.ensureReady()
    const blobId = buildMemoryMediaBlobId(input.blob.ownerId, input.blob.sha256)
    const blobMeta = MemoryMediaBlobMetaSchema.parse({
      ...input.blob,
      id: blobId
    })
    if (!isArrayBuffer(input.blob.bytes)) {
      throw new Error('媒体 blob.bytes 无效')
    }
    if (input.blob.thumbBytes != null && !isArrayBuffer(input.blob.thumbBytes)) {
      throw new Error('媒体 blob.thumbBytes 无效')
    }
    const toStore: MemoryMediaBlobRecord = {
      ...blobMeta,
      bytes: input.blob.bytes,
      thumbBytes: input.blob.thumbBytes
    }
    const refs: MemoryMediaRefRecord[] = []
    for (const ref of input.refs) {
      const parsed = MemoryMediaRefRecordSchema.safeParse({
        ...ref,
        id: buildMemoryMediaRefId(ref.ownerId, ref.memoryItemId, ref.refKey),
        ownerId: toStore.ownerId,
        blobSha256: toStore.sha256,
        status: 'ready',
        failureCode: null
      })
      if (!parsed.success) {
        throw new Error(`媒体 ref schema 失败: ${parsed.error.issues[0]?.message ?? 'unknown'}`)
      }
      refs.push(parsed.data)
    }

    const result = await indexedDBManager.withTransaction(
      [...MEDIA_TX_STORES, input.memoryItemStoreName],
      'readwrite',
      async transaction => {
        const itemStore = transaction.objectStore(input.memoryItemStoreName)
        for (const ref of refs) {
          const rawItem = await requestToPromise(itemStore.get(ref.memoryItemId))
          const deletedAt =
            rawItem && typeof rawItem === 'object' && 'deletedAt' in rawItem
              ? (rawItem as { deletedAt: unknown }).deletedAt
              : undefined
          if (!rawItem || deletedAt != null) {
            // 丢弃字节；清掉这些 ref，避免 fetching 卡住
            for (const doomed of refs) {
              await requestToPromise(
                transaction.objectStore(MEMORY_MEDIA_REF_STORE).delete(doomed.id)
              )
            }
            return { committed: false as const, reason: 'item_missing_or_deleted' as const }
          }
        }

        const blobStore = transaction.objectStore(MEMORY_MEDIA_BLOB_STORE)
        const refStore = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        const metaStore = transaction.objectStore(MEMORY_MEDIA_META_STORE)

        const previous = parseBlobRecord(await requestToPromise(blobStore.get(toStore.id)))
        const previousBytes = previous?.byteSize ?? 0
        await requestToPromise(blobStore.put(toStore))

        for (const ref of refs) {
          await requestToPromise(refStore.put(ref))
        }

        const nowIso = toStore.lastAccessedAt
        const metaRaw = await requestToPromise(metaStore.get(toStore.ownerId))
        const meta = parseMetaRow(metaRaw)
        if (!meta) {
          await recountMediaMetaInTx(blobStore, metaStore, toStore.ownerId, nowIso)
          return { committed: true as const }
        }
        const nextBytes = meta.totalBytes - previousBytes + toStore.byteSize
        const nextCount = previous ? meta.blobCount : meta.blobCount + 1
        if (nextBytes < 0 || nextCount < 0) {
          await recountMediaMetaInTx(blobStore, metaStore, toStore.ownerId, nowIso)
          return { committed: true as const }
        }
        let softQuotaWarnedAt = meta.softQuotaWarnedAt
        if (nextBytes > MEMORY_MEDIA_SOFT_QUOTA_BYTES && softQuotaWarnedAt == null) {
          softQuotaWarnedAt = nowIso
        }
        await requestToPromise(
          metaStore.put({
            ownerId: toStore.ownerId,
            totalBytes: nextBytes,
            blobCount: nextCount,
            updatedAt: nowIso,
            softQuotaWarnedAt
          } satisfies MemoryMediaMetaRow)
        )
        return { committed: true as const }
      }
    )
    if (result.committed) {
      reconcilePendingVaultPurgeAfterOwnerWrite(toStore.ownerId)
    }
    return result
  }

  /**
   * 标记抓取失败：
   * - `nextRetryAt` 非空 → 回 `pending`，闹钟到期后可再认领
   * - `nextRetryAt` 空 → 终态 `failed`（耗尽或不可自动重试）
   */
  async markRefFailed(input: {
    refId: string
    failureCode: MemoryMediaFailureCode
    nextRetryAt: string | null
    firstFrameOnly?: boolean
  }): Promise<void> {
    await this.ensureReady()
    const nowIso = new Date().toISOString()
    await indexedDBManager.withTransaction(
      MEMORY_MEDIA_REF_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        const existing = parseRefRecord(await requestToPromise(store.get(input.refId)))
        if (!existing) {
          return
        }
        const next: MemoryMediaRefRecord = {
          ...existing,
          status: input.nextRetryAt != null ? 'pending' : 'failed',
          failureCode: input.failureCode,
          nextRetryAt: input.nextRetryAt,
          firstFrameOnly: input.firstFrameOnly ?? existing.firstFrameOnly,
          updatedAt: nowIso
        }
        await requestToPromise(store.put(next))
      }
    )
  }

  /** 标记 blocked_unsafe（不重试）。 */
  async markRefBlocked(input: {
    refId: string
    failureCode: MemoryMediaFailureCode
  }): Promise<void> {
    await this.ensureReady()
    const nowIso = new Date().toISOString()
    await indexedDBManager.withTransaction(
      MEMORY_MEDIA_REF_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        const existing = parseRefRecord(await requestToPromise(store.get(input.refId)))
        if (!existing) {
          return
        }
        const next: MemoryMediaRefRecord = {
          ...existing,
          status: 'blocked_unsafe',
          failureCode: input.failureCode,
          nextRetryAt: null,
          updatedAt: nowIso
        }
        await requestToPromise(store.put(next))
      }
    )
  }

  /** 换号 / 迁桶 / 删云：清该 owner 全部 blob 云端已传标记。 */
  async clearCloudUploadMarkersForOwner(ownerId: string): Promise<number> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_MEDIA_BLOB_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_MEDIA_BLOB_STORE)
        const index = store.index(MEMORY_MEDIA_BLOB_INDEX_BY_OWNER)
        const raws = await requestToPromise(index.getAll(ownerId))
        let cleared = 0
        for (const raw of Array.isArray(raws) ? raws : []) {
          const blob = parseBlobRecord(raw)
          if (!blob || blob.ownerId !== ownerId) {
            continue
          }
          if (blob.cloudUploadedWebAt == null && blob.cloudUploadedOrigAt == null) {
            continue
          }
          await requestToPromise(
            store.put({
              ...blob,
              cloudUploadedWebAt: null,
              cloudUploadedOrigAt: null
            } satisfies MemoryMediaBlobRecord)
          )
          cleared += 1
        }
        return cleared
      }
    )
  }

  /** confirm 后写变体已传时刻。 */
  async markCloudVariantUploaded(input: {
    ownerId: string
    sha256: string
    variant: 'web' | 'orig'
    confirmedAt: string
  }): Promise<void> {
    await this.ensureReady()
    const blobId = buildMemoryMediaBlobId(input.ownerId, input.sha256)
    await indexedDBManager.withTransaction(
      MEMORY_MEDIA_BLOB_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_MEDIA_BLOB_STORE)
        const blob = parseBlobRecord(await requestToPromise(store.get(blobId)))
        if (!blob) {
          return
        }
        const patch =
          input.variant === 'web'
            ? { cloudUploadedWebAt: input.confirmedAt }
            : { cloudUploadedOrigAt: input.confirmedAt }
        await requestToPromise(store.put({ ...blob, ...patch } satisfies MemoryMediaBlobRecord))
      }
    )
  }

  /** refs push 成功后收割已墓碑行。 */
  async harvestTombstonedRefs(
    ownerId: string,
    pushedBeforeIso: string,
    options: { confirmedPushedRefIds?: ReadonlySet<string> } = {}
  ): Promise<number> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      [...MEDIA_TX_STORES],
      'readwrite',
      async transaction => {
        const refStore = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        const blobStore = transaction.objectStore(MEMORY_MEDIA_BLOB_STORE)
        const metaStore = transaction.objectStore(MEMORY_MEDIA_META_STORE)
        const nowIso = new Date().toISOString()
        const index = refStore.index(MEMORY_MEDIA_REF_INDEX_BY_OWNER)
        const raws = await requestToPromise(index.getAll(ownerId))
        let harvested = 0
        const affectedSha = new Set<string>()
        for (const raw of Array.isArray(raws) ? raws : []) {
          const ref = parseRefRecord(raw)
          if (!ref || ref.ownerId !== ownerId || ref.deletedAt == null) {
            continue
          }
          if (ref.updatedAt > pushedBeforeIso) {
            continue
          }
          if (options.confirmedPushedRefIds != null && !options.confirmedPushedRefIds.has(ref.id)) {
            continue
          }
          if (ref.blobSha256) {
            affectedSha.add(ref.blobSha256)
          }
          await requestToPromise(refStore.delete(ref.id))
          harvested += 1
        }
        let deletedBlobs = 0
        for (const sha256 of affectedSha) {
          const remaining = await countBlobRefsInTx(refStore, ownerId, sha256)
          if (remaining > 0) {
            continue
          }
          const blobId = buildMemoryMediaBlobId(ownerId, sha256)
          const blob = parseBlobRecord(await requestToPromise(blobStore.get(blobId)))
          if (!blob) {
            continue
          }
          await requestToPromise(blobStore.delete(blobId))
          deletedBlobs += 1
          await adjustMetaAfterBlobDelete(blobStore, metaStore, ownerId, blob.byteSize, nowIso)
        }
        if (harvested > 0) {
          logger.info('Memory', '已收割推送后媒体 refs 墓碑', {
            ownerId,
            harvested,
            deletedBlobs
          })
        }
        return harvested
      }
    )
  }

  /** 列出 owner 全部 refs（含墓碑）。 */
  async listRefsByOwner(ownerId: string): Promise<MemoryMediaRefRecord[]> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_MEDIA_REF_STORE,
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        const index = store.index(MEMORY_MEDIA_REF_INDEX_BY_OWNER)
        const raws = await requestToPromise(index.getAll(ownerId))
        return (Array.isArray(raws) ? raws : [])
          .map(parseRefRecord)
          .filter((row): row is MemoryMediaRefRecord => row != null && row.ownerId === ownerId)
      }
    )
  }

  /** 列出 owner 全部 blob 元数据（含字节）。 */
  async listBlobsByOwner(ownerId: string): Promise<MemoryMediaBlobRecord[]> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_MEDIA_BLOB_STORE,
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_MEDIA_BLOB_STORE)
        const index = store.index(MEMORY_MEDIA_BLOB_INDEX_BY_OWNER)
        const raws = await requestToPromise(index.getAll(ownerId))
        return (Array.isArray(raws) ? raws : [])
          .map(parseBlobRecord)
          .filter((row): row is MemoryMediaBlobRecord => row != null && row.ownerId === ownerId)
      }
    )
  }

  /**
   * 取消批量修复：只删仍为 `pending` 的 ref（未认领 / 未开始），不碰 fetching/ready/failed。
   * 返回实际删除条数。
   */
  async deletePendingRefsByIds(refIds: readonly string[]): Promise<number> {
    const unique = [...new Set(refIds.map(id => id.trim()).filter(Boolean))]
    if (unique.length === 0) {
      return 0
    }
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_MEDIA_REF_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        let deleted = 0
        for (const refId of unique) {
          const existing = parseRefRecord(await requestToPromise(store.get(refId)))
          if (!existing || existing.status !== 'pending') {
            continue
          }
          await requestToPromise(store.delete(refId))
          deleted += 1
        }
        if (deleted > 0) {
          logger.info('Memory', '已删除未开始的 pending 媒体 refs', { deleted })
        }
        return deleted
      }
    )
  }

  /**
   * 手动重试 / 手动保存 http：
   * - `failed` → pending
   * - `blocked_unsafe` + `http_not_auto_fetched` → pending（点按才抓）
   * 返回是否已入队。
   */
  async requeueFailedRef(refId: string): Promise<boolean> {
    await this.ensureReady()
    const nowIso = new Date().toISOString()
    return indexedDBManager.withTransaction(
      MEMORY_MEDIA_REF_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        const existing = parseRefRecord(await requestToPromise(store.get(refId)))
        if (!existing) {
          return false
        }
        const retryFailed = existing.status === 'failed'
        const manualHttp =
          existing.status === 'blocked_unsafe' && existing.failureCode === 'http_not_auto_fetched'
        if (!retryFailed && !manualHttp) {
          return false
        }
        const next: MemoryMediaRefRecord = {
          ...existing,
          status: 'pending',
          failureCode: null,
          nextRetryAt: null,
          updatedAt: nowIso
        }
        await requestToPromise(store.put(next))
        return true
      }
    )
  }

  /** 云拉失败 → cloud_pending，清 nextRetryAt。 */
  async requeueCloudFailedRef(refId: string): Promise<boolean> {
    await this.ensureReady()
    const nowIso = new Date().toISOString()
    return indexedDBManager.withTransaction(
      MEMORY_MEDIA_REF_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        const existing = parseRefRecord(await requestToPromise(store.get(refId)))
        if (!existing || existing.status !== 'cloud_failed') {
          return false
        }
        const next: MemoryMediaRefRecord = {
          ...existing,
          status: 'cloud_pending',
          failureCode: null,
          nextRetryAt: null,
          updatedAt: nowIso
        }
        await requestToPromise(store.put(next))
        return true
      }
    )
  }

  /**
   * 认领 cloud_pending（源站 pending 队列不认领此态）。
   * 优先 `priorityMemoryItemIds` 中的条目。
   */
  async claimCloudPendingRefs(
    limit: number,
    options?: { priorityMemoryItemIds?: ReadonlySet<string> }
  ): Promise<MemoryMediaRefRecord[]> {
    if (limit <= 0) {
      return []
    }
    await this.ensureReady()
    const nowIso = new Date().toISOString()
    const priority = options?.priorityMemoryItemIds
    return indexedDBManager.withTransaction(
      MEMORY_MEDIA_REF_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        const candidates: MemoryMediaRefRecord[] = []
        await new Promise<void>((resolve, reject) => {
          const request = store.openCursor()
          request.onsuccess = () => {
            const cursor = request.result
            if (!cursor) {
              resolve()
              return
            }
            const ref = parseRefRecord(cursor.value)
            const due =
              ref != null &&
              ref.status === 'cloud_pending' &&
              ref.deletedAt == null &&
              ref.blobSha256 != null &&
              (ref.nextRetryAt == null || ref.nextRetryAt <= nowIso)
            if (due && ref) {
              candidates.push(ref)
            }
            cursor.continue()
          }
          request.onerror = () => reject(request.error ?? new Error('认领 cloud_pending 失败'))
        })
        const pick = (pool: MemoryMediaRefRecord[], max: number): MemoryMediaRefRecord[] => {
          const claimed: MemoryMediaRefRecord[] = []
          for (const ref of pool) {
            if (claimed.length >= max) {
              break
            }
            const next: MemoryMediaRefRecord = {
              ...ref,
              status: 'cloud_fetching',
              attemptCount: ref.attemptCount + 1,
              lastAttemptAt: nowIso,
              updatedAt: nowIso
            }
            claimed.push(next)
          }
          return claimed
        }
        let selected: MemoryMediaRefRecord[] = []
        if (priority && priority.size > 0) {
          const prioritized = candidates.filter(r => priority.has(r.memoryItemId))
          const rest = candidates.filter(r => !priority.has(r.memoryItemId))
          const first = pick(prioritized, limit)
          selected = [...first, ...pick(rest, limit - first.length)]
        } else {
          selected = pick(candidates, limit)
        }
        const storeWrite = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        for (const ref of selected) {
          await requestToPromise(storeWrite.put(ref))
        }
        return selected
      }
    )
  }

  /**
   * 云拉失败落态：
   * - `requeue: true`（或缺省且 nextRetryAt 非强制耗尽）→ `cloud_pending`，队列可再认领
   * - `requeue: false` → `cloud_failed`（耗尽 / 校验死；须用户显式重试）
   * 禁止把可重试项留在 `cloud_fetching`。
   */
  async markCloudRefFailed(input: {
    refId: string
    failureCode: MemoryMediaFailureCode
    nextRetryAt: string | null
    /** 默认 true：回 cloud_pending；耗尽/死错误传 false */
    requeue?: boolean
  }): Promise<void> {
    await this.ensureReady()
    const nowIso = new Date().toISOString()
    const requeue = input.requeue !== false
    await indexedDBManager.withTransaction(
      MEMORY_MEDIA_REF_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        const existing = parseRefRecord(await requestToPromise(store.get(input.refId)))
        if (!existing) {
          return
        }
        const next: MemoryMediaRefRecord = {
          ...existing,
          status: requeue ? 'cloud_pending' : 'cloud_failed',
          failureCode: input.failureCode,
          nextRetryAt: input.nextRetryAt,
          updatedAt: nowIso
        }
        await requestToPromise(store.put(next))
      }
    )
  }

  /**
   * 门禁软失败（未开同步 / 未 ack / 非 Pro / 无 token）：
   * 从 `cloud_fetching` 放回 `cloud_pending`，清 nextRetryAt，便于门打开后立刻再认领。
   */
  async releaseCloudFetchingToPending(refId: string): Promise<void> {
    await this.ensureReady()
    const nowIso = new Date().toISOString()
    await indexedDBManager.withTransaction(
      MEMORY_MEDIA_REF_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        const existing = parseRefRecord(await requestToPromise(store.get(refId)))
        if (!existing || existing.status !== 'cloud_fetching') {
          return
        }
        const next: MemoryMediaRefRecord = {
          ...existing,
          status: 'cloud_pending',
          nextRetryAt: null,
          updatedAt: nowIso
        }
        await requestToPromise(store.put(next))
      }
    )
  }

  /**
   * 远端墓碑：对齐本机 deletedAt；无本机 ref 则忽略。
   */
  async applyRemoteMediaRefTombstone(input: {
    ownerId: string
    memoryItemId: string
    sha256: string
    deletedAt: string
    updatedAt: string
  }): Promise<boolean> {
    await this.ensureReady()
    const refs = await this.listRefsByItem(input.ownerId, input.memoryItemId)
    const match = refs.find(r => r.blobSha256 === input.sha256)
    if (!match) {
      return false
    }
    if (match.deletedAt != null && match.deletedAt >= input.deletedAt) {
      return true
    }
    const nowIso = new Date().toISOString()
    await this.putRef({
      ...match,
      deletedAt: input.deletedAt,
      updatedAt: input.updatedAt > match.updatedAt ? input.updatedAt : nowIso
    })
    return true
  }

  /**
   * 写入云端 refs + 元数据占位 blob（字节待拉）；LWW 按 updatedAt。
   */
  async upsertCloudPendingRefWithStub(input: {
    ref: MemoryMediaRefRecord
    blobMeta: Omit<MemoryMediaBlobRecord, 'bytes' | 'thumbBytes'>
    memoryItemStoreName: string
  }): Promise<'written' | 'skipped_lww' | 'item_deleted'> {
    await this.ensureReady()
    const blobId = buildMemoryMediaBlobId(input.ref.ownerId, input.blobMeta.sha256)
    const stubBlob: MemoryMediaBlobRecord = {
      ...input.blobMeta,
      id: blobId,
      bytes: new ArrayBuffer(0),
      thumbBytes: null,
      bytesLocalPending: true
    }
    const outcome = await indexedDBManager.withTransaction(
      [...MEDIA_TX_STORES, input.memoryItemStoreName],
      'readwrite',
      async transaction => {
        const itemStore = transaction.objectStore(input.memoryItemStoreName)
        const rawItem = await requestToPromise(itemStore.get(input.ref.memoryItemId))
        const deletedAt =
          rawItem && typeof rawItem === 'object' && 'deletedAt' in rawItem
            ? (rawItem as { deletedAt: unknown }).deletedAt
            : undefined
        if (rawItem != null && deletedAt != null) {
          return 'item_deleted' as const
        }

        const refStore = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
        const blobStore = transaction.objectStore(MEMORY_MEDIA_BLOB_STORE)
        const metaStore = transaction.objectStore(MEMORY_MEDIA_META_STORE)

        const existingRef = parseRefRecord(
          await requestToPromise(
            refStore.get(
              buildMemoryMediaRefId(input.ref.ownerId, input.ref.memoryItemId, input.ref.refKey)
            )
          )
        )
        if (existingRef && existingRef.updatedAt > input.ref.updatedAt) {
          return 'skipped_lww' as const
        }
        if (existingRef?.status === 'ready' && existingRef.blobSha256 === input.ref.blobSha256) {
          const existingBlob = parseBlobRecord(await requestToPromise(blobStore.get(blobId)))
          if (existingBlob && !existingBlob.bytesLocalPending) {
            return 'skipped_lww' as const
          }
        }

        const existingBlob = parseBlobRecord(await requestToPromise(blobStore.get(blobId)))
        if (!existingBlob || existingBlob.bytesLocalPending) {
          await requestToPromise(blobStore.put(stubBlob))
          await recountMediaMetaInTx(
            blobStore,
            metaStore,
            input.ref.ownerId,
            stubBlob.lastAccessedAt
          )
        }

        const parsedRef = MemoryMediaRefRecordSchema.parse({
          ...input.ref,
          id: buildMemoryMediaRefId(input.ref.ownerId, input.ref.memoryItemId, input.ref.refKey),
          status: 'cloud_pending',
          blobSha256: input.ref.blobSha256,
          failureCode: null
        })
        await requestToPromise(refStore.put(parsedRef))
        return 'written' as const
      }
    )
    if (outcome === 'written') {
      reconcilePendingVaultPurgeAfterOwnerWrite(input.ref.ownerId)
    }
    return outcome
  }

  /** 云字节验盘后落库：ref→ready，清 bytesLocalPending，再生缩略图计入 meta。 */
  async commitCloudDownloadedBlob(input: {
    ref: MemoryMediaRefRecord
    blob: MemoryMediaBlobRecord
  }): Promise<void> {
    await this.ensureReady()
    if (input.blob.bytesLocalPending) {
      throw new Error('commitCloudDownloadedBlob 禁止仍带 bytesLocalPending')
    }
    const blobId = buildMemoryMediaBlobId(input.blob.ownerId, input.blob.sha256)
    const meta = MemoryMediaBlobMetaSchema.parse({ ...input.blob, id: blobId })
    const toStore: MemoryMediaBlobRecord = {
      ...meta,
      bytes: input.blob.bytes,
      thumbBytes: input.blob.thumbBytes
    }
    const readyRef = MemoryMediaRefRecordSchema.parse({
      ...input.ref,
      status: 'ready',
      blobSha256: input.blob.sha256,
      failureCode: null,
      nextRetryAt: null
    })
    await indexedDBManager.withTransaction([...MEDIA_TX_STORES], 'readwrite', async transaction => {
      const blobStore = transaction.objectStore(MEMORY_MEDIA_BLOB_STORE)
      const refStore = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
      const metaStore = transaction.objectStore(MEMORY_MEDIA_META_STORE)
      const previous = parseBlobRecord(await requestToPromise(blobStore.get(blobId)))
      const previousBytes = previous != null && !previous.bytesLocalPending ? previous.byteSize : 0
      await requestToPromise(blobStore.put(toStore))
      await requestToPromise(refStore.put(readyRef))
      const ownerId = input.blob.ownerId
      const nowIso = toStore.lastAccessedAt
      const metaRow = parseMetaRow(await requestToPromise(metaStore.get(ownerId)))
      if (!metaRow) {
        await recountMediaMetaInTx(blobStore, metaStore, ownerId, nowIso)
        return
      }
      const nextBytes = metaRow.totalBytes - previousBytes + toStore.byteSize
      const nextCount =
        previous != null && !previous.bytesLocalPending ? metaRow.blobCount : metaRow.blobCount
      await requestToPromise(
        metaStore.put({
          ...metaRow,
          totalBytes: Math.max(0, nextBytes),
          blobCount: Math.max(metaRow.blobCount, nextCount),
          updatedAt: nowIso,
          softQuotaWarnedAt:
            nextBytes > MEMORY_MEDIA_SOFT_QUOTA_BYTES && metaRow.softQuotaWarnedAt == null
              ? nowIso
              : metaRow.softQuotaWarnedAt
        } satisfies MemoryMediaMetaRow)
      )
    })
    reconcilePendingVaultPurgeAfterOwnerWrite(input.blob.ownerId)
  }
}

export const memoryMediaRepository = new MemoryMediaRepository()
