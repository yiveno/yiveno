/**
 * 摘录媒体旁路三表读写：refs / blobs / meta。
 * 引用计数唯一真相 = `by_owner_blob` 索引计数；不维护整数计数器。
 */

import {
  MEMORY_MEDIA_BLOB_INDEX_BY_OWNER,
  MEMORY_MEDIA_BLOB_STORE,
  MEMORY_MEDIA_META_STORE,
  MEMORY_MEDIA_REF_INDEX_BY_OWNER,
  MEMORY_MEDIA_REF_INDEX_BY_OWNER_BLOB,
  MEMORY_MEDIA_REF_INDEX_BY_OWNER_ITEM,
  MEMORY_MEDIA_REF_STORE
} from '@/infrastructure/indexeddb/constants'
import { initializeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import {
  MEMORY_MEDIA_ORPHAN_SWEEP_LIMIT,
  MemoryMediaBlobMetaSchema,
  MemoryMediaMetaRowSchema,
  MemoryMediaRefRecordSchema,
  buildMemoryMediaBlobId,
  buildMemoryMediaRefId,
  type MemoryMediaBlobRecord,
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
  if (!isArrayBuffer(row.bytes)) {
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
    lastAccessedAt: row.lastAccessedAt
  })
  if (!meta.success) {
    return null
  }
  const thumbBytes =
    row.thumbBytes == null ? null : isArrayBuffer(row.thumbBytes) ? row.thumbBytes : null
  if (row.thumbBytes != null && thumbBytes == null) {
    return null
  }
  return { ...meta.data, bytes: row.bytes, thumbBytes }
}

function parseRefRecord(raw: unknown): MemoryMediaRefRecord | null {
  const parsed = MemoryMediaRefRecordSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

function parseMetaRow(raw: unknown): MemoryMediaMetaRow | null {
  const parsed = MemoryMediaMetaRowSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

/** 游标重算 owner 媒体 meta（totalBytes + blobCount）。 */
async function recountMediaMetaInTx(
  blobStore: IDBObjectStore,
  metaStore: IDBObjectStore,
  ownerId: string,
  nowIso: string
): Promise<MemoryMediaMetaRow> {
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
        totalBytes += blob.byteSize
        blobCount += 1
      }
      cursor.continue()
    }
    request.onerror = () => reject(request.error ?? new Error('媒体 meta 重算游标失败'))
  })
  const row: MemoryMediaMetaRow = {
    ownerId,
    totalBytes,
    blobCount,
    updatedAt: nowIso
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
  await requestToPromise(
    metaStore.put({
      ownerId,
      totalBytes: nextBytes,
      blobCount: nextCount,
      updatedAt: nowIso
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
    return indexedDBManager.withTransaction(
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
      await requestToPromise(
        metaStore.put({
          ownerId: toStore.ownerId,
          totalBytes: nextBytes,
          blobCount: nextCount,
          updatedAt: nowIso
        } satisfies MemoryMediaMetaRow)
      )
    })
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
        for (const itemId of uniqueIds) {
          const refs = await listRefsByItemInTx(refStore, ownerId, itemId)
          for (const ref of refs) {
            if (ref.blobSha256) {
              affectedSha.add(ref.blobSha256)
            }
            await requestToPromise(refStore.delete(ref.id))
            releasedRefs += 1
          }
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
                ownerId: toOwnerId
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
                ownerId: toOwnerId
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
          if (deletedRefs >= limit) {
            hitLimit = true
            break
          }
          if (ref.blobSha256) {
            affectedSha.add(ref.blobSha256)
          }
          await requestToPromise(refStore.delete(ref.id))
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
              owners.add(cursor.key)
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
            owners.add(cursor.key)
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
}

export const memoryMediaRepository = new MemoryMediaRepository()
