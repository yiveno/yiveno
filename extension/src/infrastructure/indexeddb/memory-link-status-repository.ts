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
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import { logger } from '@/infrastructure/logging/logger'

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

  /** 按 owner 批量读（巡检调度 / 维护用；Recall 打分改走 {@link getManyBySources}）。 */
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

  /** 按源条目 id 批量点查（Recall 候选集；同事务内 get，非全表 getAll）。 */
  async getManyBySources(
    ownerId: string,
    sourceMemoryItemIds: readonly string[]
  ): Promise<MemoryLinkStatusRecord[]> {
    if (sourceMemoryItemIds.length === 0) {
      return []
    }
    await this.ensureReady()
    const uniqueIds = [...new Set(sourceMemoryItemIds)]
    return indexedDBManager.withTransaction(
      MEMORY_LINK_STATUS_STORE,
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_LINK_STATUS_STORE)
        const out: MemoryLinkStatusRecord[] = []
        for (const sourceMemoryItemId of uniqueIds) {
          const raw = await requestToPromise(
            store.get(buildMemoryLinkStatusId(ownerId, sourceMemoryItemId))
          )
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
}

export const memoryLinkStatusRepository = new MemoryLinkStatusRepository()
