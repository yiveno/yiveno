/**
 * `memory_link_status`：按源条目存巡检结论（派生；可重算；不进 Backup）。
 */

import { MEMORY_LINK_STATUS_STORE } from '@/infrastructure/indexeddb/constants'
import { initializeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db'
import {
  buildMemoryLinkStatusId,
  MemoryLinkStatusRecordSchema,
  type MemoryLinkStatusRecord
} from '@/infrastructure/indexeddb/memory-link-status-types'
import { listDistinctOwnerIdsFromStore } from '@/infrastructure/indexeddb/list-distinct-owner-ids'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import { logger } from '@/infrastructure/logging/logger'

/** 点查 id 超过此数 → 回退 listByOwner + Set 过滤（大候选时串行 get 劣于 getAll）。 */
export const MEMORY_LINK_STATUS_POINT_LOOKUP_ID_CAP = 256 as const

function parseRecord(raw: unknown): MemoryLinkStatusRecord | null {
  const parsed = MemoryLinkStatusRecordSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

export class MemoryLinkStatusRepository {
  async ensureReady(): Promise<void> {
    await initializeMemoryDatabase()
  }

  async getBySource(
    ownerId: string,
    sourceMemoryItemId: string
  ): Promise<MemoryLinkStatusRecord | null> {
    await this.ensureReady()
    const id = buildMemoryLinkStatusId(ownerId, sourceMemoryItemId)
    return indexedDBManager.withTransaction(
      MEMORY_LINK_STATUS_STORE,
      'readonly',
      async transaction => {
        const raw = await requestToPromise(
          transaction.objectStore(MEMORY_LINK_STATUS_STORE).get(id)
        )
        return parseRecord(raw)
      }
    )
  }

  /** 按 owner 批量读（巡检调度 / 大批量 Recall 回退）。 */
  async listByOwner(ownerId: string): Promise<MemoryLinkStatusRecord[]> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_LINK_STATUS_STORE,
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_LINK_STATUS_STORE)
        const all = (await requestToPromise(store.getAll())) as unknown[]
        const out: MemoryLinkStatusRecord[] = []
        for (const raw of all) {
          const row = parseRecord(raw)
          if (row != null && row.ownerId === ownerId) {
            out.push(row)
          }
        }
        return out
      }
    )
  }

  /** store 行数（空表短路点查）。 */
  async countAll(): Promise<number> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_LINK_STATUS_STORE,
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_LINK_STATUS_STORE)
        return requestToPromise(store.count())
      }
    )
  }

  /**
   * 按源条目 id 批量读（Recall 候选集）。
   * - 空表 → []
   * - uniqueIds 超 {@link MEMORY_LINK_STATUS_POINT_LOOKUP_ID_CAP} 或 preferFullScan → listByOwner + Set
   * - 小批量：同事务 Promise.all 流水线 get
   */
  async getManyBySources(
    ownerId: string,
    sourceMemoryItemIds: readonly string[],
    options?: { preferFullScan?: boolean }
  ): Promise<MemoryLinkStatusRecord[]> {
    if (sourceMemoryItemIds.length === 0) {
      return []
    }
    await this.ensureReady()
    const uniqueIds = [...new Set(sourceMemoryItemIds)]
    const total = await this.countAll()
    if (total === 0) {
      return []
    }

    const preferFullScan =
      options?.preferFullScan === true || uniqueIds.length > MEMORY_LINK_STATUS_POINT_LOOKUP_ID_CAP
    if (preferFullScan) {
      const idSet = new Set(uniqueIds)
      const all = await this.listByOwner(ownerId)
      return all.filter(row => idSet.has(row.sourceMemoryItemId))
    }

    return indexedDBManager.withTransaction(
      MEMORY_LINK_STATUS_STORE,
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_LINK_STATUS_STORE)
        const raws = await Promise.all(
          uniqueIds.map(sourceMemoryItemId =>
            requestToPromise(store.get(buildMemoryLinkStatusId(ownerId, sourceMemoryItemId)))
          )
        )
        const out: MemoryLinkStatusRecord[] = []
        for (const raw of raws) {
          const row = parseRecord(raw)
          if (row != null) {
            out.push(row)
          }
        }
        return out
      }
    )
  }

  async putRecord(record: MemoryLinkStatusRecord): Promise<void> {
    await this.ensureReady()
    const parsed = MemoryLinkStatusRecordSchema.safeParse(record)
    if (!parsed.success) {
      logger.warn('Dreaming', 'memory_link_status schema 校验失败', {
        sourceMemoryItemId: record.sourceMemoryItemId,
        issues: parsed.error.issues.slice(0, 3)
      })
      return
    }
    await indexedDBManager.withTransaction(
      MEMORY_LINK_STATUS_STORE,
      'readwrite',
      async transaction => {
        await requestToPromise(transaction.objectStore(MEMORY_LINK_STATUS_STORE).put(parsed.data))
      }
    )
  }

  /** 条目被移除时联动删该源巡检行。 */
  async deleteBySource(ownerId: string, sourceMemoryItemId: string): Promise<boolean> {
    await this.ensureReady()
    const id = buildMemoryLinkStatusId(ownerId, sourceMemoryItemId)
    return indexedDBManager.withTransaction(
      MEMORY_LINK_STATUS_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_LINK_STATUS_STORE)
        const existing = await requestToPromise(store.get(id))
        if (!existing) {
          return false
        }
        await requestToPromise(store.delete(id))
        return true
      }
    )
  }

  /** `purgeOwnerLocalData` 整桶硬清（可重算派生）。 */
  async clearOwner(ownerId: string): Promise<number> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_LINK_STATUS_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_LINK_STATUS_STORE)
        const all = (await requestToPromise(store.getAll())) as unknown[]
        let deleted = 0
        for (const raw of all) {
          const row = parseRecord(raw)
          if (row == null || row.ownerId !== ownerId) {
            continue
          }
          await requestToPromise(store.delete(row.id))
          deleted += 1
        }
        return deleted
      }
    )
  }

  /** 全表去重 ownerId（孤儿盘点）。 */
  async listDistinctOwnerIds(): Promise<string[]> {
    await this.ensureReady()
    return listDistinctOwnerIdsFromStore(MEMORY_LINK_STATUS_STORE)
  }
}

export const memoryLinkStatusRepository = new MemoryLinkStatusRepository()
