/**
 * `portrait_tombstones` 读写：按 id upsert、按 owner 列举 / 清空 / remap。
 */

import {
  PORTRAIT_TOMBSTONES_INDEX_BY_OWNER,
  PORTRAIT_TOMBSTONES_STORE
} from '@/infrastructure/indexeddb/constants'
import { initializeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import { listDistinctOwnerIdsFromStore } from '@/infrastructure/indexeddb/list-distinct-owner-ids'
import {
  PortraitTombstoneRecordSchema,
  buildPortraitTombstoneId,
  type PortraitTombstoneRecord
} from '@/core/portrait/portrait-tombstone'
import { logger } from '@/infrastructure/logging/logger'

function parseRecord(raw: unknown): PortraitTombstoneRecord | null {
  const parsed = PortraitTombstoneRecordSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

export class PortraitTombstonesRepository {
  async ensureReady(): Promise<void> {
    await initializeMemoryDatabase()
  }

  /** 按主键读一条。 */
  async getById(id: string): Promise<PortraitTombstoneRecord | null> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      PORTRAIT_TOMBSTONES_STORE,
      'readonly',
      async transaction => {
        const raw = await requestToPromise(
          transaction.objectStore(PORTRAIT_TOMBSTONES_STORE).get(id)
        )
        return parseRecord(raw)
      }
    )
  }

  /** Upsert 单行。 */
  async put(record: PortraitTombstoneRecord): Promise<PortraitTombstoneRecord> {
    await this.ensureReady()
    const parsed = PortraitTombstoneRecordSchema.parse(record)
    return indexedDBManager.withTransaction(
      PORTRAIT_TOMBSTONES_STORE,
      'readwrite',
      async transaction => {
        await requestToPromise(transaction.objectStore(PORTRAIT_TOMBSTONES_STORE).put(parsed))
        return parsed
      }
    )
  }

  /** 批量 upsert。 */
  async putMany(records: readonly PortraitTombstoneRecord[]): Promise<number> {
    await this.ensureReady()
    if (records.length === 0) {
      return 0
    }
    return indexedDBManager.withTransaction(
      PORTRAIT_TOMBSTONES_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(PORTRAIT_TOMBSTONES_STORE)
        let written = 0
        for (const record of records) {
          const parsed = PortraitTombstoneRecordSchema.safeParse(record)
          if (!parsed.success) {
            logger.warn('Portrait', '跳过非法墓碑行', {
              idPreview: String((record as { id?: unknown }).id ?? '').slice(0, 80)
            })
            continue
          }
          await requestToPromise(store.put(parsed.data))
          written += 1
        }
        return written
      }
    )
  }

  /** 当前 owner 全表。 */
  async listByOwner(ownerId: string): Promise<PortraitTombstoneRecord[]> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      PORTRAIT_TOMBSTONES_STORE,
      'readonly',
      async transaction => {
        const store = transaction.objectStore(PORTRAIT_TOMBSTONES_STORE)
        let rawList: unknown
        if (store.indexNames.contains(PORTRAIT_TOMBSTONES_INDEX_BY_OWNER)) {
          rawList = await requestToPromise(
            store.index(PORTRAIT_TOMBSTONES_INDEX_BY_OWNER).getAll(ownerId)
          )
        } else {
          rawList = await requestToPromise(store.getAll())
        }
        return (Array.isArray(rawList) ? rawList : [])
          .map(parseRecord)
          .filter((row): row is PortraitTombstoneRecord => row != null && row.ownerId === ownerId)
      }
    )
  }

  /** 按主键删除。 */
  async deleteById(id: string): Promise<boolean> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      PORTRAIT_TOMBSTONES_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(PORTRAIT_TOMBSTONES_STORE)
        const existing = await requestToPromise(store.get(id))
        if (existing == null) {
          return false
        }
        await requestToPromise(store.delete(id))
        return true
      }
    )
  }

  /** 硬清当前 owner（purge / 测试）。 */
  async clearByOwner(ownerId: string): Promise<number> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      PORTRAIT_TOMBSTONES_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(PORTRAIT_TOMBSTONES_STORE)
        const rawList = await requestToPromise(store.getAll())
        let deleted = 0
        for (const raw of Array.isArray(rawList) ? rawList : []) {
          if (!raw || typeof raw !== 'object') {
            continue
          }
          const bag = raw as Record<string, unknown>
          if (bag.ownerId !== ownerId) {
            continue
          }
          const id = typeof bag.id === 'string' ? bag.id : null
          if (!id) {
            continue
          }
          await requestToPromise(store.delete(id))
          deleted += 1
        }
        if (deleted > 0) {
          logger.info('Portrait', '已清除当前 owner 画像墓碑', { ownerId, deleted })
        }
        return deleted
      }
    )
  }

  /**
   * owner 桶 remap：重写主键；冲突保留较早 deletedAt（抑制更久）。
   */
  async remapOwnerId(fromOwnerId: string, toOwnerId: string): Promise<number> {
    if (fromOwnerId === toOwnerId) {
      return 0
    }
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      PORTRAIT_TOMBSTONES_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(PORTRAIT_TOMBSTONES_STORE)
        const rawList = await requestToPromise(store.getAll())
        const incoming = (Array.isArray(rawList) ? rawList : [])
          .map(parseRecord)
          .filter(
            (row): row is PortraitTombstoneRecord => row != null && row.ownerId === fromOwnerId
          )

        let remapped = 0
        for (const row of incoming) {
          const newId = buildPortraitTombstoneId(toOwnerId, row.slot, row.value)
          const existingRaw = await requestToPromise(store.get(newId))
          const existing = parseRecord(existingRaw)
          const next: PortraitTombstoneRecord = existing
            ? {
                ...existing,
                // 任一曾在文本中 / 曾缺席则保留更严抑制痕迹
                themeInTextAtDelete: existing.themeInTextAtDelete || row.themeInTextAtDelete,
                clearedFromText: existing.clearedFromText && row.clearedFromText,
                deletedAt: existing.deletedAt <= row.deletedAt ? existing.deletedAt : row.deletedAt,
                preferenceTextVersion: existing.preferenceTextVersion
              }
            : {
                ...row,
                id: newId,
                ownerId: toOwnerId
              }
          const parsed = PortraitTombstoneRecordSchema.parse(next)
          await requestToPromise(store.put(parsed))
          if (row.id !== newId) {
            await requestToPromise(store.delete(row.id))
          }
          remapped += 1
        }
        if (remapped > 0) {
          logger.info('Portrait', '已 remap 画像墓碑 owner', {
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
    return listDistinctOwnerIdsFromStore(PORTRAIT_TOMBSTONES_STORE)
  }
}

export const portraitTombstonesRepository = new PortraitTombstonesRepository()
