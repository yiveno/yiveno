/**
 * `note_entries`：附注时间轴真相源（ADR-034）。
 * 新写按锚点 CLIENT_MAX；存量 / 同步 put 可放宽至 ASSET_MAX。
 * 投影到 clues.note / BookmarkNoteAnnotation 由调用方完成，本仓库绝不反向生成节点。
 */

import {
  NoteEntrySchema,
  NOTE_ENTRY_ASSET_BODY_MAX,
  compareNoteEntriesByCreatedAtDesc,
  isNoteEntryAlive,
  isNoteEntryTombstone,
  noteEntryClientMaxForAnchor,
  NoteEntryLimitError,
  pickNoteEntryLwwWinner,
  resolveRemappedNoteEntryId,
  type NoteEntry,
  type NoteEntryAnchorKind,
  type NoteEntryOrigin
} from '@/core/memory/note-entry'
import {
  NOTE_ENTRIES_BACKFILL_META_STORE,
  NOTE_ENTRIES_INDEX_BY_OWNER,
  NOTE_ENTRIES_INDEX_BY_OWNER_MEMORY_ITEM,
  NOTE_ENTRIES_INDEX_BY_OWNER_URL_KEY,
  NOTE_ENTRIES_STORE
} from '@/infrastructure/indexeddb/constants'
import { reconcilePendingVaultPurgeAfterOwnerWrite } from '@/infrastructure/identity/reconcile-pending-vault-purge-on-owner-write'
import { initializeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import { logger } from '@/infrastructure/logging/logger'

function parseRecord(raw: unknown): NoteEntry | null {
  const parsed = NoteEntrySchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

export type ListNoteEntriesOptions = {
  /** 默认 false：排除墓碑；true = 含墓碑（同步 / remap / 导出） */
  includeDeleted?: boolean
}

/** 每 owner 回填游标（可中断续跑）。 */
export type NoteEntriesBackfillMeta = {
  ownerId: string
  /** 摘录 clues.note → 节点是否已完成 */
  excerptDone: boolean
  /** 书签 annotation → 节点是否已完成 */
  bookmarkDone: boolean
  updatedAt: string
}

export class NoteEntryRepository {
  async ensureReady(): Promise<void> {
    await initializeMemoryDatabase()
  }

  async getById(id: string): Promise<NoteEntry | null> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(NOTE_ENTRIES_STORE, 'readonly', async transaction => {
      const raw = await requestToPromise(transaction.objectStore(NOTE_ENTRIES_STORE).get(id))
      return parseRecord(raw)
    })
  }

  async listByOwner(ownerId: string, options: ListNoteEntriesOptions = {}): Promise<NoteEntry[]> {
    await this.ensureReady()
    const includeDeleted = options.includeDeleted === true
    return indexedDBManager.withTransaction(NOTE_ENTRIES_STORE, 'readonly', async transaction => {
      const store = transaction.objectStore(NOTE_ENTRIES_STORE)
      let rawList: unknown
      if (store.indexNames.contains(NOTE_ENTRIES_INDEX_BY_OWNER)) {
        rawList = await requestToPromise(store.index(NOTE_ENTRIES_INDEX_BY_OWNER).getAll(ownerId))
      } else {
        rawList = await requestToPromise(store.getAll())
      }
      return (Array.isArray(rawList) ? rawList : [])
        .map(parseRecord)
        .filter((row): row is NoteEntry => {
          if (row == null || row.ownerId !== ownerId) return false
          if (!includeDeleted && isNoteEntryTombstone(row)) return false
          return true
        })
        .sort(compareNoteEntriesByCreatedAtDesc)
    })
  }

  /** 按摘录锚点列出（默认含墓碑供同步；展示侧再滤存活）。 */
  async listByMemoryItemId(
    ownerId: string,
    memoryItemId: string,
    options: ListNoteEntriesOptions = {}
  ): Promise<NoteEntry[]> {
    await this.ensureReady()
    const includeDeleted = options.includeDeleted === true
    return indexedDBManager.withTransaction(NOTE_ENTRIES_STORE, 'readonly', async transaction => {
      const store = transaction.objectStore(NOTE_ENTRIES_STORE)
      let rawList: unknown
      if (store.indexNames.contains(NOTE_ENTRIES_INDEX_BY_OWNER_MEMORY_ITEM)) {
        rawList = await requestToPromise(
          store.index(NOTE_ENTRIES_INDEX_BY_OWNER_MEMORY_ITEM).getAll([ownerId, memoryItemId])
        )
      } else {
        rawList = await requestToPromise(
          store.indexNames.contains(NOTE_ENTRIES_INDEX_BY_OWNER)
            ? store.index(NOTE_ENTRIES_INDEX_BY_OWNER).getAll(ownerId)
            : store.getAll()
        )
      }
      return (Array.isArray(rawList) ? rawList : [])
        .map(parseRecord)
        .filter((row): row is NoteEntry => {
          if (row == null || row.ownerId !== ownerId) return false
          if (row.anchorKind !== 'memory_item' || row.memoryItemId !== memoryItemId) return false
          if (!includeDeleted && isNoteEntryTombstone(row)) return false
          return true
        })
        .sort(compareNoteEntriesByCreatedAtDesc)
    })
  }

  /** 按书签 urlKey 列出。 */
  async listByUrlKey(
    ownerId: string,
    urlKey: string,
    options: ListNoteEntriesOptions = {}
  ): Promise<NoteEntry[]> {
    await this.ensureReady()
    const includeDeleted = options.includeDeleted === true
    return indexedDBManager.withTransaction(NOTE_ENTRIES_STORE, 'readonly', async transaction => {
      const store = transaction.objectStore(NOTE_ENTRIES_STORE)
      let rawList: unknown
      if (store.indexNames.contains(NOTE_ENTRIES_INDEX_BY_OWNER_URL_KEY)) {
        rawList = await requestToPromise(
          store.index(NOTE_ENTRIES_INDEX_BY_OWNER_URL_KEY).getAll([ownerId, urlKey])
        )
      } else {
        rawList = await requestToPromise(
          store.indexNames.contains(NOTE_ENTRIES_INDEX_BY_OWNER)
            ? store.index(NOTE_ENTRIES_INDEX_BY_OWNER).getAll(ownerId)
            : store.getAll()
        )
      }
      return (Array.isArray(rawList) ? rawList : [])
        .map(parseRecord)
        .filter((row): row is NoteEntry => {
          if (row == null || row.ownerId !== ownerId) return false
          if (row.anchorKind !== 'bookmark_url' || row.urlKey !== urlKey) return false
          if (!includeDeleted && isNoteEntryTombstone(row)) return false
          return true
        })
        .sort(compareNoteEntriesByCreatedAtDesc)
    })
  }

  /** 增量 push：updatedAt 严格大于 since 的行（含墓碑）。since 缺省 → 全量。 */
  async listUpdatedAfter(ownerId: string, since: string | null): Promise<NoteEntry[]> {
    const all = await this.listByOwner(ownerId, { includeDeleted: true })
    if (since == null) return all
    return all.filter(row => row.updatedAt > since)
  }

  async hasBackfillPendingPush(ownerId: string): Promise<boolean> {
    const rows = await this.listByOwner(ownerId, { includeDeleted: true })
    return rows.some(row => row.backfillPendingPush === true)
  }

  async listDistinctOwnerIds(): Promise<string[]> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(NOTE_ENTRIES_STORE, 'readonly', async transaction => {
      const rawList = await requestToPromise(transaction.objectStore(NOTE_ENTRIES_STORE).getAll())
      const owners = new Set<string>()
      for (const raw of Array.isArray(rawList) ? rawList : []) {
        if (!raw || typeof raw !== 'object') continue
        const ownerId = (raw as { ownerId?: unknown }).ownerId
        if (typeof ownerId === 'string' && ownerId.length > 0) {
          owners.add(ownerId)
        }
      }
      return [...owners]
    })
  }

  /**
   * 盲 put（同步 / 回填 / remap）。
   * 不强制 CLIENT_MAX；仍拒超 ASSET_MAX。
   */
  async put(record: NoteEntry): Promise<NoteEntry> {
    const bodyLen = record.body?.length ?? 0
    if (bodyLen > NOTE_ENTRY_ASSET_BODY_MAX) {
      throw new NoteEntryLimitError('NOTE_ENTRY_ASSET_TOO_LONG')
    }
    const parsed = NoteEntrySchema.parse(record)
    await this.ensureReady()
    await indexedDBManager.withTransaction(NOTE_ENTRIES_STORE, 'readwrite', async transaction => {
      await requestToPromise(transaction.objectStore(NOTE_ENTRIES_STORE).put(parsed))
    })
    reconcilePendingVaultPurgeAfterOwnerWrite(parsed.ownerId)
    return parsed
  }

  /**
   * 新增存活节点。超 CLIENT_MAX 拒绝（enforceClientMax 默认 true）。
   * 编辑不走此入口——须用 updateBody（保留 createdAt）。
   */
  async createAlive(input: {
    id: string
    ownerId: string
    anchorKind: NoteEntryAnchorKind
    memoryItemId?: string | null
    urlKey?: string | null
    url?: string | null
    body: string
    createdAt: string
    updatedAt: string
    origin: NoteEntryOrigin
    enforceClientMax?: boolean
    backfillPendingPush?: boolean
  }): Promise<NoteEntry> {
    const trimmed = input.body.trim()
    if (!trimmed) {
      throw new NoteEntryLimitError('empty')
    }
    const enforceClientMax = input.enforceClientMax !== false
    const clientMax = noteEntryClientMaxForAnchor(input.anchorKind)
    if (enforceClientMax && trimmed.length > clientMax) {
      throw new NoteEntryLimitError()
    }
    if (trimmed.length > NOTE_ENTRY_ASSET_BODY_MAX) {
      throw new NoteEntryLimitError('NOTE_ENTRY_ASSET_TOO_LONG')
    }

    const existing = await this.getById(input.id)
    if (existing != null) {
      // 确定性 id 已存在：幂等返回（迁移 / 合成重试）；不覆盖用户删后的墓碑
      return existing
    }

    const record = NoteEntrySchema.parse({
      id: input.id,
      ownerId: input.ownerId,
      anchorKind: input.anchorKind,
      memoryItemId: input.anchorKind === 'memory_item' ? (input.memoryItemId ?? null) : null,
      urlKey: input.anchorKind === 'bookmark_url' ? (input.urlKey ?? null) : null,
      url: input.anchorKind === 'bookmark_url' ? (input.url ?? null) : null,
      body: trimmed,
      createdAt: input.createdAt,
      updatedAt: input.updatedAt,
      deletedAt: null,
      origin: input.origin,
      ...(input.backfillPendingPush === true ? { backfillPendingPush: true } : {})
    })
    return this.put(record)
  }

  /**
   * 编辑存活节点正文：只改 body + updatedAt；保留 createdAt / 时间位置。
   * 允许保留超 CLIENT_MAX 的存量长度；进一步加长仍拒超 CLIENT_MAX（相对原长放宽到 max(原长, CLIENT_MAX)）。
   */
  async updateBody(input: {
    id: string
    body: string
    updatedAt: string
    ownerId: string
  }): Promise<NoteEntry | null> {
    const existing = await this.getById(input.id)
    if (existing == null || existing.ownerId !== input.ownerId) {
      return null
    }
    if (isNoteEntryTombstone(existing)) {
      return null
    }

    const trimmed = input.body.trim()
    if (!trimmed) {
      throw new NoteEntryLimitError('empty')
    }

    const clientMax = noteEntryClientMaxForAnchor(existing.anchorKind)
    const priorLen = existing.body?.length ?? 0
    const allowedMax = Math.max(clientMax, priorLen)
    if (trimmed.length > allowedMax) {
      throw new NoteEntryLimitError()
    }
    if (trimmed.length > NOTE_ENTRY_ASSET_BODY_MAX) {
      throw new NoteEntryLimitError('NOTE_ENTRY_ASSET_TOO_LONG')
    }

    const { backfillPendingPush: _drop, ...rest } = existing
    return this.put(
      NoteEntrySchema.parse({
        ...rest,
        body: trimmed,
        updatedAt: input.updatedAt,
        deletedAt: null,
        origin: existing.origin === 'sync' ? existing.origin : 'user_detail'
      })
    )
  }

  /** 写墓碑（不物理删除同步真相）。 */
  async writeTombstone(input: {
    id: string
    ownerId: string
    updatedAt: string
  }): Promise<NoteEntry | null> {
    const existing = await this.getById(input.id)
    if (existing == null || existing.ownerId !== input.ownerId) {
      return null
    }
    if (existing.updatedAt > input.updatedAt) {
      logger.info('NoteEntry', '跳过较旧墓碑写', {
        id: input.id,
        existingUpdatedAt: existing.updatedAt,
        incomingUpdatedAt: input.updatedAt
      })
      return existing
    }
    const { backfillPendingPush: _drop, ...rest } = existing
    return this.put(
      NoteEntrySchema.parse({
        ...rest,
        body: null,
        updatedAt: input.updatedAt,
        deletedAt: input.updatedAt
      })
    )
  }

  async hardDeleteById(id: string): Promise<void> {
    await this.ensureReady()
    await indexedDBManager.withTransaction(NOTE_ENTRIES_STORE, 'readwrite', async transaction => {
      await requestToPromise(transaction.objectStore(NOTE_ENTRIES_STORE).delete(id))
    })
  }

  /** 硬清墓碑，保留存活节点供 remap（与 bookmark annotation 同口径）。 */
  async hardDeleteTombstonesByOwner(ownerId: string): Promise<number> {
    const rows = await this.listByOwner(ownerId, { includeDeleted: true })
    let deleted = 0
    for (const row of rows) {
      if (!isNoteEntryTombstone(row)) continue
      await this.hardDeleteById(row.id)
      deleted += 1
    }
    return deleted
  }

  async clearByOwner(ownerId: string): Promise<number> {
    await this.ensureReady()
    return indexedDBManager
      .withTransaction(NOTE_ENTRIES_STORE, 'readwrite', async transaction => {
        const store = transaction.objectStore(NOTE_ENTRIES_STORE)
        const rawList = await requestToPromise(store.getAll())
        let deleted = 0
        for (const raw of Array.isArray(rawList) ? rawList : []) {
          if (!raw || typeof raw !== 'object') continue
          const bag = raw as Record<string, unknown>
          if (bag.ownerId !== ownerId) continue
          const id = typeof bag.id === 'string' ? bag.id : null
          if (!id) continue
          await requestToPromise(store.delete(id))
          deleted += 1
        }
        // 同步清回填 meta
        if (transaction.db.objectStoreNames.contains(NOTE_ENTRIES_BACKFILL_META_STORE)) {
          // meta 在另一 store：本事务未开；另开清
        }
        logger.info('NoteEntry', '已硬清 owner 时间轴节点', { ownerId, deleted })
        return deleted
      })
      .then(async deleted => {
        await this.clearBackfillMeta(ownerId)
        return deleted
      })
  }

  /**
   * owner 桶迁移：逐节点改 owner；确定性哈希 id 随 owner 重算；目标侧同 id 已存在则 LWW。
   * 摘录锚点 memoryItemId 随条目 remap 由调用方在条目 remap 后另行修正（见 timeline service）。
   */
  async remapOwnerId(fromOwnerId: string, toOwnerId: string): Promise<number> {
    if (fromOwnerId === toOwnerId) return 0
    const fromRows = await this.listByOwner(fromOwnerId, { includeDeleted: true })
    if (fromRows.length === 0) return 0

    let remapped = 0
    for (const from of fromRows) {
      const nextId = await rewriteNoteEntryIdForOwnerRemap(from, toOwnerId)
      const toExisting = await this.getById(nextId)
      if (toExisting == null) {
        await this.put(
          NoteEntrySchema.parse({
            ...from,
            id: nextId,
            ownerId: toOwnerId
          })
        )
        if (from.id !== nextId) {
          await this.hardDeleteById(from.id)
        }
        remapped += 1
        continue
      }

      const { localWins } = pickNoteEntryLwwWinner(from, toExisting)
      if (localWins) {
        await this.put(
          NoteEntrySchema.parse({
            ...from,
            id: nextId,
            ownerId: toOwnerId
          })
        )
        remapped += 1
      }
      if (from.id !== nextId) {
        await this.hardDeleteById(from.id)
      }
    }

    await this.clearBackfillMeta(fromOwnerId)
    logger.info('NoteEntry', 'remapOwnerId 完成', {
      fromOwnerId,
      toOwnerId,
      remapped,
      fromCount: fromRows.length
    })
    return remapped
  }

  async getBackfillMeta(ownerId: string): Promise<NoteEntriesBackfillMeta | null> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      NOTE_ENTRIES_BACKFILL_META_STORE,
      'readonly',
      async transaction => {
        if (!transaction.objectStoreNames.contains(NOTE_ENTRIES_BACKFILL_META_STORE)) {
          return null
        }
        const raw = await requestToPromise(
          transaction.objectStore(NOTE_ENTRIES_BACKFILL_META_STORE).get(ownerId)
        )
        if (!raw || typeof raw !== 'object') return null
        const bag = raw as Record<string, unknown>
        if (bag.ownerId !== ownerId) return null
        return {
          ownerId,
          excerptDone: bag.excerptDone === true,
          bookmarkDone: bag.bookmarkDone === true,
          updatedAt: typeof bag.updatedAt === 'string' ? bag.updatedAt : new Date(0).toISOString()
        }
      }
    )
  }

  async putBackfillMeta(meta: NoteEntriesBackfillMeta): Promise<void> {
    await this.ensureReady()
    await indexedDBManager.withTransaction(
      NOTE_ENTRIES_BACKFILL_META_STORE,
      'readwrite',
      async transaction => {
        await requestToPromise(transaction.objectStore(NOTE_ENTRIES_BACKFILL_META_STORE).put(meta))
      }
    )
  }

  async clearBackfillMeta(ownerId: string): Promise<void> {
    await this.ensureReady()
    await indexedDBManager.withTransaction(
      NOTE_ENTRIES_BACKFILL_META_STORE,
      'readwrite',
      async transaction => {
        if (!transaction.objectStoreNames.contains(NOTE_ENTRIES_BACKFILL_META_STORE)) return
        await requestToPromise(
          transaction.objectStore(NOTE_ENTRIES_BACKFILL_META_STORE).delete(ownerId)
        )
      }
    )
  }

  /** 存活节点数（锚点计数展示用）。 */
  async countAliveByAnchor(input: {
    ownerId: string
    anchorKind: NoteEntryAnchorKind
    memoryItemId?: string
    urlKey?: string
  }): Promise<number> {
    const rows =
      input.anchorKind === 'memory_item' && input.memoryItemId
        ? await this.listByMemoryItemId(input.ownerId, input.memoryItemId, {
            includeDeleted: false
          })
        : input.anchorKind === 'bookmark_url' && input.urlKey
          ? await this.listByUrlKey(input.ownerId, input.urlKey, { includeDeleted: false })
          : []
    return rows.filter(isNoteEntryAlive).length
  }
}

/**
 * owner 桶迁移时重算节点 id：
 * - 确定性迁移 / 合成哈希：用 toOwnerId 重哈希（owner 在哈希材料内）
 * - 随机 uuid / 其它：id 不变，只改行上 ownerId
 */
export async function rewriteNoteEntryIdForOwnerRemap(
  entry: NoteEntry,
  toOwnerId: string
): Promise<string> {
  if (
    entry.origin === 'legacy_excerpt_migration' ||
    entry.origin === 'legacy_bookmark_migration' ||
    entry.origin === 'legacy_client_synth' ||
    entry.id.includes('\0ne_legacy_')
  ) {
    return resolveRemappedNoteEntryId({
      ...entry,
      ownerId: toOwnerId
    })
  }
  return entry.id
}

export const noteEntryRepository = new NoteEntryRepository()
