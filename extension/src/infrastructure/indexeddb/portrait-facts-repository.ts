/**
 * `portrait_facts` 读写：按 id upsert、按 owner 列举 / 清空。
 * 永不因 decline 删行；clearByOwner 仅清库入口。
 */

import {
  PORTRAIT_FACTS_INDEX_BY_OWNER,
  PORTRAIT_FACTS_STORE
} from '@/infrastructure/indexeddb/constants'
import { reconcilePendingVaultPurgeAfterOwnerWrite } from '@/infrastructure/identity/reconcile-pending-vault-purge-on-owner-write'
import { initializeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import {
  buildPortraitFactId,
  mergePortraitFactsForOwnerRemap,
  PortraitFactRecordSchema,
  type PortraitFactRecord
} from '@/core/portrait/portrait-facts'
import { logger } from '@/infrastructure/logging/logger'

function parseRecord(raw: unknown): PortraitFactRecord | null {
  const parsed = PortraitFactRecordSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

export class PortraitFactsRepository {
  async ensureReady(): Promise<void> {
    await initializeMemoryDatabase()
  }

  /** 按主键读一条。 */
  async getById(id: string): Promise<PortraitFactRecord | null> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(PORTRAIT_FACTS_STORE, 'readonly', async transaction => {
      const raw = await requestToPromise(transaction.objectStore(PORTRAIT_FACTS_STORE).get(id))
      return parseRecord(raw)
    })
  }

  /** Upsert 单行（覆盖写）。 */
  async put(record: PortraitFactRecord): Promise<PortraitFactRecord> {
    await this.ensureReady()
    const parsed = PortraitFactRecordSchema.parse(record)
    const written = await indexedDBManager.withTransaction(
      PORTRAIT_FACTS_STORE,
      'readwrite',
      async transaction => {
        await requestToPromise(transaction.objectStore(PORTRAIT_FACTS_STORE).put(parsed))
        return parsed
      }
    )
    reconcilePendingVaultPurgeAfterOwnerWrite(written.ownerId)
    return written
  }

  /** 批量 upsert。 */
  async putMany(records: readonly PortraitFactRecord[]): Promise<number> {
    await this.ensureReady()
    if (records.length === 0) {
      return 0
    }
    const result = await indexedDBManager.withTransaction(
      PORTRAIT_FACTS_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(PORTRAIT_FACTS_STORE)
        let written = 0
        const owners = new Set<string>()
        for (const record of records) {
          const parsed = PortraitFactRecordSchema.safeParse(record)
          if (!parsed.success) {
            logger.warn('Portrait', '跳过非法画像行', {
              idPreview: record.id.slice(0, 80)
            })
            continue
          }
          await requestToPromise(store.put(parsed.data))
          owners.add(parsed.data.ownerId)
          written += 1
        }
        return { written, owners }
      }
    )
    for (const ownerId of result.owners) {
      reconcilePendingVaultPurgeAfterOwnerWrite(ownerId)
    }
    return result.written
  }

  /** 全表去重 ownerId（登录残留盘点：仅有画像无条目的桶）。 */
  async listDistinctOwnerIds(): Promise<string[]> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(PORTRAIT_FACTS_STORE, 'readonly', async transaction => {
      const rawList = await requestToPromise(transaction.objectStore(PORTRAIT_FACTS_STORE).getAll())
      const owners = new Set<string>()
      for (const raw of Array.isArray(rawList) ? rawList : []) {
        if (!raw || typeof raw !== 'object') {
          continue
        }
        const ownerId = (raw as { ownerId?: unknown }).ownerId
        if (typeof ownerId === 'string' && ownerId.length > 0) {
          owners.add(ownerId)
        }
      }
      return [...owners]
    })
  }

  /** 当前 owner 全表。 */
  async listByOwner(ownerId: string): Promise<PortraitFactRecord[]> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(PORTRAIT_FACTS_STORE, 'readonly', async transaction => {
      const store = transaction.objectStore(PORTRAIT_FACTS_STORE)
      let rawList: unknown
      if (store.indexNames.contains(PORTRAIT_FACTS_INDEX_BY_OWNER)) {
        rawList = await requestToPromise(store.index(PORTRAIT_FACTS_INDEX_BY_OWNER).getAll(ownerId))
      } else {
        rawList = await requestToPromise(store.getAll())
      }
      return (Array.isArray(rawList) ? rawList : [])
        .map(parseRecord)
        .filter((row): row is PortraitFactRecord => row != null && row.ownerId === ownerId)
    })
  }

  /**
   * 硬清当前 owner（仅 `purgeOwnerLocalData` / 清了解；同步合并不得调用）。
   * 损坏行（Zod 失败）只要 raw.ownerId 匹配也删，禁止跳过。
   */
  async clearByOwner(ownerId: string): Promise<number> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      PORTRAIT_FACTS_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(PORTRAIT_FACTS_STORE)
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
        logger.info('Portrait', '已清除当前 owner 画像事实', { ownerId, deleted })
        return deleted
      }
    )
  }

  /**
   * 全量 owner 迁移：重写主键 toOwnerId+slot+normalizedValue。
   * 冲突：invalid 优先、sources 取并集；写新键后删旧键。
   */
  async remapOwnerId(fromOwnerId: string, toOwnerId: string): Promise<number> {
    if (fromOwnerId === toOwnerId) {
      return 0
    }
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      PORTRAIT_FACTS_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(PORTRAIT_FACTS_STORE)
        const rawList = await requestToPromise(store.getAll())
        const incoming = (Array.isArray(rawList) ? rawList : [])
          .map(parseRecord)
          .filter((row): row is PortraitFactRecord => row != null && row.ownerId === fromOwnerId)

        let remapped = 0
        for (const row of incoming) {
          const newId = buildPortraitFactId(toOwnerId, row.slot, row.value)
          const existingRaw = await requestToPromise(store.get(newId))
          const existing = parseRecord(existingRaw)
          const next = existing
            ? mergePortraitFactsForOwnerRemap(toOwnerId, existing, row)
            : {
                ...row,
                id: newId,
                ownerId: toOwnerId
              }
          const parsed = PortraitFactRecordSchema.parse(next)
          await requestToPromise(store.put(parsed))
          if (row.id !== newId) {
            await requestToPromise(store.delete(row.id))
          }
          remapped += 1
        }
        if (remapped > 0) {
          logger.info('Portrait', '已 remap 画像事实 owner', {
            fromOwnerId,
            toOwnerId,
            remapped
          })
        }
        return remapped
      }
    )
  }
}

export const portraitFactsRepository = new PortraitFactsRepository()
