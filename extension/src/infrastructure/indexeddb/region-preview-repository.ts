/**
 * `memory_region_previews`：按 memoryItemId 存框选裁剪 JPEG。
 * 本地-only；不进 Backup / 云同步。超条数时按 capturedAt 升序淘汰（openKeyCursor，不 getAll）。
 */

import {
  MEMORY_REGION_PREVIEW_INDEX_BY_CAPTURED,
  MEMORY_REGION_PREVIEW_INDEX_BY_OWNER,
  MEMORY_REGION_PREVIEW_STORE
} from '@/infrastructure/indexeddb/constants'
import { initializeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db'
import { listDistinctOwnerIdsFromStore } from '@/infrastructure/indexeddb/list-distinct-owner-ids'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import {
  REGION_PREVIEW_MAX_ENTRIES,
  RegionPreviewMetaSchema,
  type RegionPreviewStoredRow
} from '@/infrastructure/indexeddb/region-preview-types'
import { logger } from '@/infrastructure/logging/logger'

/** 测试用：覆盖全局条数上限；生产保持 null。 */
let regionPreviewMaxEntriesForTests: number | null = null

/** 测试钩子：设置/清空全局条数上限覆盖。 */
export function setRegionPreviewMaxEntriesForTests(maxEntries: number | null): void {
  regionPreviewMaxEntriesForTests = maxEntries
}

function resolveRegionPreviewMaxEntries(): number {
  return regionPreviewMaxEntriesForTests ?? REGION_PREVIEW_MAX_ENTRIES
}

function isArrayBuffer(value: unknown): value is ArrayBuffer {
  return value instanceof ArrayBuffer
}

function parseStoredRow(raw: unknown): RegionPreviewStoredRow | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const row = raw as Record<string, unknown>
  if (!isArrayBuffer(row.bytes)) {
    return null
  }
  const meta = RegionPreviewMetaSchema.safeParse({
    id: row.id,
    ownerId: row.ownerId,
    memoryItemId: row.memoryItemId,
    mimeType: row.mimeType,
    byteSize: row.byteSize,
    width: row.width,
    height: row.height,
    capturedAt: row.capturedAt,
    rectCss: row.rectCss,
    viewport: row.viewport,
    devicePixelRatio: row.devicePixelRatio
  })
  if (!meta.success) {
    return null
  }
  return { ...meta.data, bytes: row.bytes }
}

export class RegionPreviewRepository {
  async ensureReady(): Promise<void> {
    await initializeMemoryDatabase()
  }

  async getByMemoryItemId(
    ownerId: string,
    memoryItemId: string
  ): Promise<RegionPreviewStoredRow | null> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_REGION_PREVIEW_STORE,
      'readonly',
      async transaction => {
        const raw = await requestToPromise(
          transaction.objectStore(MEMORY_REGION_PREVIEW_STORE).get(memoryItemId)
        )
        const row = parseStoredRow(raw)
        if (!row || row.ownerId !== ownerId) {
          return null
        }
        return row
      }
    )
  }

  /**
   * 写入框选裁剪；超全局条数上限时按 capturedAt 升序淘汰最旧。
   * 禁止 getAll；条数用 count；openKeyCursor 不加载 ArrayBuffer。
   * 刚写入 keepId 不淘汰（与改前一致）。无字节上限（改前亦无）。
   */
  async put(row: RegionPreviewStoredRow): Promise<void> {
    await this.ensureReady()
    const meta = RegionPreviewMetaSchema.parse({
      id: row.id,
      ownerId: row.ownerId,
      memoryItemId: row.memoryItemId,
      mimeType: row.mimeType,
      byteSize: row.byteSize,
      width: row.width,
      height: row.height,
      capturedAt: row.capturedAt,
      rectCss: row.rectCss,
      viewport: row.viewport,
      devicePixelRatio: row.devicePixelRatio
    })
    if (!isArrayBuffer(row.bytes)) {
      throw new Error('region_preview bytes 无效')
    }
    const stored: RegionPreviewStoredRow = { ...meta, bytes: row.bytes }

    await indexedDBManager.withTransaction(
      MEMORY_REGION_PREVIEW_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_REGION_PREVIEW_STORE)
        await requestToPromise(store.put(stored))

        const maxEntries = resolveRegionPreviewMaxEntries()
        const liveCount = await requestToPromise(store.count())
        const capturedIndex = store.index(MEMORY_REGION_PREVIEW_INDEX_BY_CAPTURED)
        // 单次 key cursor 收集 victims，结束一次性删除（与 page_preview 同口径）
        const victims =
          liveCount <= maxEntries
            ? []
            : await new Promise<string[]>((resolve, reject) => {
                const collected: string[] = []
                let projected = liveCount
                const request = capturedIndex.openKeyCursor(null, 'next')
                request.onsuccess = () => {
                  const cursor = request.result
                  if (!cursor || projected <= maxEntries) {
                    resolve(collected)
                    return
                  }
                  const primaryKey = String(cursor.primaryKey)
                  if (primaryKey === stored.id) {
                    cursor.continue()
                    return
                  }
                  collected.push(primaryKey)
                  projected -= 1
                  cursor.continue()
                }
                request.onerror = () =>
                  reject(request.error ?? new Error('region_preview LRU keyCursor 失败'))
              })
        for (const victimId of victims) {
          await requestToPromise(store.delete(victimId))
        }
        if (victims.length > 0) {
          logger.info('RegionPreview', '淘汰旧框选裁剪', {
            ownerId: stored.ownerId,
            evicted: victims.length
          })
        }
      }
    )
  }

  async deleteByMemoryItemId(memoryItemId: string): Promise<boolean> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_REGION_PREVIEW_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_REGION_PREVIEW_STORE)
        const existing = await requestToPromise(store.get(memoryItemId))
        if (!existing) {
          return false
        }
        await requestToPromise(store.delete(memoryItemId))
        return true
      }
    )
  }

  /** 快速判断指定 owner 是否有任意框选裁剪（只读 count，0 行时可避免开 readwrite 事务）。 */
  async hasAnyByOwner(ownerId: string): Promise<boolean> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_REGION_PREVIEW_STORE,
      'readonly',
      async transaction => {
        const count = await requestToPromise(
          transaction
            .objectStore(MEMORY_REGION_PREVIEW_STORE)
            .index(MEMORY_REGION_PREVIEW_INDEX_BY_OWNER)
            .count(ownerId)
        )
        return typeof count === 'number' && count > 0
      }
    )
  }

  /** 批量删除指定条目的框选裁剪（单事务；无预览时不开 readwrite 事务）。 */
  async deleteManyByMemoryItemIds(
    memoryItemIds: readonly string[],
    ownerId?: string
  ): Promise<number> {
    const uniqueIds = [...new Set(memoryItemIds.map(id => id.trim()).filter(Boolean))]
    if (uniqueIds.length === 0) {
      return 0
    }
    await this.ensureReady()
    if (ownerId) {
      const hasAny = await this.hasAnyByOwner(ownerId)
      if (!hasAny) {
        return 0
      }
    }
    return indexedDBManager.withTransaction(
      MEMORY_REGION_PREVIEW_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_REGION_PREVIEW_STORE)
        const idSet = new Set(uniqueIds)
        if (ownerId) {
          const existingKeys = (await requestToPromise(
            store.index(MEMORY_REGION_PREVIEW_INDEX_BY_OWNER).getAllKeys(ownerId)
          )) as IDBValidKey[]
          const matching = existingKeys.filter(key => idSet.has(String(key)))
          if (matching.length === 0) {
            return 0
          }
          await Promise.all(matching.map(key => requestToPromise(store.delete(key))))
          return matching.length
        }
        let deleted = 0
        await Promise.all(
          uniqueIds.map(async id => {
            const existing = await requestToPromise(store.get(id))
            if (existing) {
              await requestToPromise(store.delete(id))
              deleted += 1
            }
          })
        )
        return deleted
      }
    )
  }

  /** 盘点门闸：该 owner 框选裁剪行数。 */
  async countByOwner(ownerId: string): Promise<number> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_REGION_PREVIEW_STORE,
      'readonly',
      async transaction => {
        const index = transaction
          .objectStore(MEMORY_REGION_PREVIEW_STORE)
          .index(MEMORY_REGION_PREVIEW_INDEX_BY_OWNER)
        const keys = (await requestToPromise(index.getAllKeys(ownerId))) as IDBValidKey[]
        return keys.length
      }
    )
  }

  /** `purgeOwnerLocalData` 整桶硬清。 */
  async clearOwner(ownerId: string): Promise<number> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_REGION_PREVIEW_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_REGION_PREVIEW_STORE)
        const index = store.index(MEMORY_REGION_PREVIEW_INDEX_BY_OWNER)
        const keys = (await requestToPromise(index.getAllKeys(ownerId))) as IDBValidKey[]
        for (const key of keys) {
          await requestToPromise(store.delete(key))
        }
        return keys.length
      }
    )
  }

  /**
   * 全量 owner 迁移：按 by_owner 改写 ownerId；主键为 memoryItemId，不碰撞。
   * @returns 改写行数
   */
  async remapOwnerId(fromOwnerId: string, toOwnerId: string): Promise<number> {
    if (fromOwnerId === toOwnerId) {
      return 0
    }
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_REGION_PREVIEW_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_REGION_PREVIEW_STORE)
        const index = store.index(MEMORY_REGION_PREVIEW_INDEX_BY_OWNER)
        const rawList = (await requestToPromise(index.getAll(fromOwnerId))) as unknown[]
        let remapped = 0
        for (const raw of rawList) {
          const row = parseStoredRow(raw)
          if (!row || row.ownerId !== fromOwnerId) {
            continue
          }
          const next: RegionPreviewStoredRow = { ...row, ownerId: toOwnerId }
          await requestToPromise(store.put(next))
          remapped += 1
        }
        if (remapped > 0) {
          logger.info('RegionPreview', '已 remap 框选裁剪 owner', {
            fromOwnerId,
            toOwnerId,
            remapped
          })
        }
        return remapped
      }
    )
  }

  /** 全表去重 ownerId（孤儿盘点）。 */
  async listDistinctOwnerIds(): Promise<string[]> {
    await this.ensureReady()
    return listDistinctOwnerIdsFromStore(MEMORY_REGION_PREVIEW_STORE)
  }
}

export const regionPreviewRepository = new RegionPreviewRepository()
