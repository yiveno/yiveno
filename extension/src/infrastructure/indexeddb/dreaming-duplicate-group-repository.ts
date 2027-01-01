/**
 * dreaming_duplicate_groups：同一折叠键下多源 MemoryItem 链接（只标不删）。
 */

import { z } from 'zod'

import type { DreamingDuplicateGroupLink } from '@/core/dreaming/capture-dreaming-preprocess'
import { DREAMING_DUPLICATE_GROUP_STORE } from '@/infrastructure/indexeddb/constants'
import { initializeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db'
import { listDistinctOwnerIdsFromStore } from '@/infrastructure/indexeddb/list-distinct-owner-ids'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import { logger } from '@/infrastructure/logging/logger'

export const DreamingDuplicateGroupRecordSchema = z.object({
  id: z.string().min(1),
  ownerId: z.string().uuid(),
  foldKey: z.string().min(1),
  enrichmentReuseKey: z.string().nullable(),
  embedReuseKey: z.string().nullable(),
  /** 同组源条目 id（允许多条并存；不合并计数）。 */
  sourceMemoryItemIds: z.array(z.string().uuid()),
  updatedAt: z.string().datetime()
})

export type DreamingDuplicateGroupRecord = z.infer<typeof DreamingDuplicateGroupRecordSchema>

function parseGroup(raw: unknown): DreamingDuplicateGroupRecord | null {
  const parsed = DreamingDuplicateGroupRecordSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

export class DreamingDuplicateGroupRepository {
  async ensureReady(): Promise<void> {
    await initializeMemoryDatabase()
  }

  async getById(id: string): Promise<DreamingDuplicateGroupRecord | null> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      DREAMING_DUPLICATE_GROUP_STORE,
      'readonly',
      async transaction => {
        const raw = await requestToPromise(
          transaction.objectStore(DREAMING_DUPLICATE_GROUP_STORE).get(id)
        )
        return parseGroup(raw)
      }
    )
  }

  /**
   * 把一条 Capture 预处理链接并入组：同 foldKey 追加 source id，不删旧行、不合并计数。
   */
  async upsertLink(
    link: DreamingDuplicateGroupLink,
    nowMs: number = Date.now()
  ): Promise<DreamingDuplicateGroupRecord> {
    await this.ensureReady()
    const nowIso = new Date(nowMs).toISOString()

    return indexedDBManager.withTransaction(
      DREAMING_DUPLICATE_GROUP_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(DREAMING_DUPLICATE_GROUP_STORE)
        const existing = parseGroup(await requestToPromise(store.get(link.id)))
        const memberIds = existing?.sourceMemoryItemIds ?? []
        const nextIds = memberIds.includes(link.sourceMemoryItemId)
          ? memberIds
          : [...memberIds, link.sourceMemoryItemId]

        const record: DreamingDuplicateGroupRecord = {
          id: link.id,
          ownerId: link.ownerId,
          foldKey: link.foldKey,
          enrichmentReuseKey: link.enrichmentReuseKey,
          embedReuseKey: link.embedReuseKey,
          sourceMemoryItemIds: nextIds,
          updatedAt: nowIso
        }
        const parsed = DreamingDuplicateGroupRecordSchema.parse(record)
        await requestToPromise(store.put(parsed))
        logger.info('Dreaming', 'duplicate-group 已更新', {
          foldKey: link.foldKey,
          members: parsed.sourceMemoryItemIds.length,
          sourceMemoryItemId: link.sourceMemoryItemId
        })
        return parsed
      }
    )
  }

  /**
   * 批量并入多条 Capture 预处理链接：同批同 foldKey 先在内存中合并，单事务读写落盘。
   * 用于批量导入等高吞吐路径，避免逐条开事务与刷屏日志。
   */
  async upsertLinks(
    links: readonly DreamingDuplicateGroupLink[],
    nowMs: number = Date.now()
  ): Promise<number> {
    if (links.length === 0) {
      return 0
    }
    await this.ensureReady()
    const nowIso = new Date(nowMs).toISOString()

    // 先在内存中按组 id 归并同批重复链接，减少同事务内对同一 key 的重复 get/put
    const grouped = new Map<
      string,
      {
        id: string
        ownerId: string
        foldKey: string
        enrichmentReuseKey: string | null
        embedReuseKey: string | null
        sourceMemoryItemIds: string[]
        sourceIdSet: Set<string>
      }
    >()
    for (const link of links) {
      const existing = grouped.get(link.id)
      if (!existing) {
        grouped.set(link.id, {
          id: link.id,
          ownerId: link.ownerId,
          foldKey: link.foldKey,
          enrichmentReuseKey: link.enrichmentReuseKey,
          embedReuseKey: link.embedReuseKey,
          sourceMemoryItemIds: [link.sourceMemoryItemId],
          sourceIdSet: new Set([link.sourceMemoryItemId])
        })
      } else {
        existing.enrichmentReuseKey = link.enrichmentReuseKey
        existing.embedReuseKey = link.embedReuseKey
        if (!existing.sourceIdSet.has(link.sourceMemoryItemId)) {
          existing.sourceIdSet.add(link.sourceMemoryItemId)
          existing.sourceMemoryItemIds.push(link.sourceMemoryItemId)
        }
      }
    }

    const entries = [...grouped.values()]
    await indexedDBManager.withTransaction(
      DREAMING_DUPLICATE_GROUP_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(DREAMING_DUPLICATE_GROUP_STORE)
        const existingRaws = await Promise.all(
          entries.map(entry => requestToPromise(store.get(entry.id)))
        )
        const puts: Promise<IDBValidKey>[] = []
        for (let index = 0; index < entries.length; index += 1) {
          const entry = entries[index]!
          const existing = parseGroup(existingRaws[index])
          const mergedIds = existing ? [...existing.sourceMemoryItemIds] : []
          const mergedSet = new Set(mergedIds)
          for (const sourceId of entry.sourceMemoryItemIds) {
            if (!mergedSet.has(sourceId)) {
              mergedSet.add(sourceId)
              mergedIds.push(sourceId)
            }
          }
          const record: DreamingDuplicateGroupRecord = {
            id: entry.id,
            ownerId: entry.ownerId,
            foldKey: entry.foldKey,
            enrichmentReuseKey: entry.enrichmentReuseKey,
            embedReuseKey: entry.embedReuseKey,
            sourceMemoryItemIds: mergedIds,
            updatedAt: nowIso
          }
          const parsed = DreamingDuplicateGroupRecordSchema.parse(record)
          puts.push(requestToPromise(store.put(parsed)))
        }
        await Promise.all(puts)
      }
    )

    logger.info('Dreaming', 'duplicate-group 已批量更新', {
      groups: entries.length,
      links: links.length
    })
    return entries.length
  }

  /**
   * 从各组去掉已删除源 id；成员空则删组。
   * 同步合并且仅部分条目消失时用（非整桶清）。
   */
  async removeSourceIds(ownerId: string, removedIds: ReadonlySet<string>): Promise<number> {
    if (removedIds.size === 0) {
      return 0
    }
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      DREAMING_DUPLICATE_GROUP_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(DREAMING_DUPLICATE_GROUP_STORE)
        const all = await requestToPromise(store.getAll())
        let touched = 0
        for (const raw of Array.isArray(all) ? all : []) {
          const group = parseGroup(raw)
          if (group == null || group.ownerId !== ownerId) {
            continue
          }
          const nextIds = group.sourceMemoryItemIds.filter(id => !removedIds.has(id))
          if (nextIds.length === group.sourceMemoryItemIds.length) {
            continue
          }
          touched += 1
          if (nextIds.length === 0) {
            await requestToPromise(store.delete(group.id))
            continue
          }
          await requestToPromise(
            store.put({
              ...group,
              sourceMemoryItemIds: nextIds,
              updatedAt: new Date().toISOString()
            })
          )
        }
        return touched
      }
    )
  }

  /** `purgeOwnerLocalData` 整桶硬清。 */
  async clearOwnerGroups(ownerId: string): Promise<number> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      DREAMING_DUPLICATE_GROUP_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(DREAMING_DUPLICATE_GROUP_STORE)
        const all = await requestToPromise(store.getAll())
        let deleted = 0
        for (const raw of Array.isArray(all) ? all : []) {
          const group = parseGroup(raw)
          if (group == null || group.ownerId !== ownerId) {
            continue
          }
          await requestToPromise(store.delete(group.id))
          deleted += 1
        }
        if (deleted > 0) {
          logger.info('Dreaming', '已清除 owner duplicate-groups', { ownerId, deleted })
        }
        return deleted
      }
    )
  }

  /** 全表去重 ownerId（孤儿盘点）。 */
  async listDistinctOwnerIds(): Promise<string[]> {
    await this.ensureReady()
    return listDistinctOwnerIdsFromStore(DREAMING_DUPLICATE_GROUP_STORE)
  }
}

export const dreamingDuplicateGroupRepository = new DreamingDuplicateGroupRepository()
