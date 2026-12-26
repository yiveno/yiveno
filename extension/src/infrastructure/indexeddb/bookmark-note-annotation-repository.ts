/**
 * `bookmark_note_annotations`：书签附注真相源（ADR-033 批 C）。
 * 新写 cap 5000；存量 / 同步 put 可放宽至 BOOKMARK_NOTE_ASSET_NOTE_MAX。
 * 投影到同 owner 同 urlKey 全部书签 clues.note 由调用方或 projectToBookmarks 完成。
 */

import {
  BOOKMARK_NOTE_ASSET_NOTE_MAX,
  BOOKMARK_NOTE_CLIENT_MAX,
  BookmarkNoteAnnotationSchema,
  BookmarkNoteLimitError,
  buildBookmarkNoteAnnotationId,
  isBookmarkNoteTombstone,
  pickBookmarkNoteBackfillCandidate,
  pickBookmarkNoteLwwWinner,
  type BookmarkNoteAnnotation
} from '@/core/memory/bookmark-note-annotation'
import { normalizeBookmarkNoteUrlKey } from '@/core/memory/bookmark-note-url-key'
import {
  BOOKMARK_NOTE_ANNOTATIONS_INDEX_BY_OWNER,
  BOOKMARK_NOTE_ANNOTATIONS_STORE
} from '@/infrastructure/indexeddb/constants'
import { reconcilePendingVaultPurgeAfterOwnerWrite } from '@/infrastructure/identity/reconcile-pending-vault-purge-on-owner-write'
import { initializeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import { logger } from '@/infrastructure/logging/logger'

function parseRecord(raw: unknown): BookmarkNoteAnnotation | null {
  const parsed = BookmarkNoteAnnotationSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

export type ListBookmarkNoteAnnotationsOptions = {
  /** 默认 false：排除墓碑；true = 含墓碑（同步 / remap / 导出） */
  includeDeleted?: boolean
}

export class BookmarkNoteAnnotationRepository {
  async ensureReady(): Promise<void> {
    await initializeMemoryDatabase()
  }

  async getByUrlKey(ownerId: string, urlKey: string): Promise<BookmarkNoteAnnotation | null> {
    await this.ensureReady()
    const id = buildBookmarkNoteAnnotationId(ownerId, urlKey)
    return indexedDBManager.withTransaction(
      BOOKMARK_NOTE_ANNOTATIONS_STORE,
      'readonly',
      async transaction => {
        const raw = await requestToPromise(
          transaction.objectStore(BOOKMARK_NOTE_ANNOTATIONS_STORE).get(id)
        )
        const row = parseRecord(raw)
        return row != null && row.ownerId === ownerId ? row : null
      }
    )
  }

  async listByOwner(
    ownerId: string,
    options: ListBookmarkNoteAnnotationsOptions = {}
  ): Promise<BookmarkNoteAnnotation[]> {
    await this.ensureReady()
    const includeDeleted = options.includeDeleted === true
    return indexedDBManager.withTransaction(
      BOOKMARK_NOTE_ANNOTATIONS_STORE,
      'readonly',
      async transaction => {
        const store = transaction.objectStore(BOOKMARK_NOTE_ANNOTATIONS_STORE)
        let rawList: unknown
        if (store.indexNames.contains(BOOKMARK_NOTE_ANNOTATIONS_INDEX_BY_OWNER)) {
          rawList = await requestToPromise(
            store.index(BOOKMARK_NOTE_ANNOTATIONS_INDEX_BY_OWNER).getAll(ownerId)
          )
        } else {
          rawList = await requestToPromise(store.getAll())
        }
        return (Array.isArray(rawList) ? rawList : [])
          .map(parseRecord)
          .filter((row): row is BookmarkNoteAnnotation => {
            if (row == null || row.ownerId !== ownerId) return false
            if (!includeDeleted && isBookmarkNoteTombstone(row)) return false
            return true
          })
          .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0))
      }
    )
  }

  /**
   * 增量 push：updatedAt 严格大于 since 的行（含墓碑）。
   * since 缺省 → 全量（含墓碑）。
   */
  async listUpdatedAfter(ownerId: string, since: string | null): Promise<BookmarkNoteAnnotation[]> {
    const all = await this.listByOwner(ownerId, { includeDeleted: true })
    if (since == null) {
      return all
    }
    return all.filter(row => row.updatedAt > since)
  }

  /** 账号桶是否存在回填待推标记行（含墓碑；只读）。 */
  async hasBackfillPendingPush(ownerId: string): Promise<boolean> {
    const rows = await this.listByOwner(ownerId, { includeDeleted: true })
    return rows.some(row => row.backfillPendingPush === true)
  }

  /** 全表去重 ownerId（孤儿盘点；含墓碑）。 */
  async listDistinctOwnerIds(): Promise<string[]> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      BOOKMARK_NOTE_ANNOTATIONS_STORE,
      'readonly',
      async transaction => {
        const rawList = await requestToPromise(
          transaction.objectStore(BOOKMARK_NOTE_ANNOTATIONS_STORE).getAll()
        )
        const owners = new Set<string>()
        for (const raw of Array.isArray(rawList) ? rawList : []) {
          if (!raw || typeof raw !== 'object') continue
          const ownerId = (raw as { ownerId?: unknown }).ownerId
          if (typeof ownerId === 'string' && ownerId.length > 0) {
            owners.add(ownerId)
          }
        }
        return [...owners]
      }
    )
  }

  /**
   * 盲 put（同步 / 回填 / remap）。
   * 不强制 CLIENT_MAX（存量可超 5000）；仍拒超 ASSET_NOTE_MAX。
   */
  async put(record: BookmarkNoteAnnotation): Promise<BookmarkNoteAnnotation> {
    const noteLen = record.note?.length ?? 0
    if (noteLen > BOOKMARK_NOTE_ASSET_NOTE_MAX) {
      throw new BookmarkNoteLimitError('BOOKMARK_NOTE_ASSET_TOO_LONG')
    }
    const parsed = BookmarkNoteAnnotationSchema.parse(record)
    await this.ensureReady()
    await indexedDBManager.withTransaction(
      BOOKMARK_NOTE_ANNOTATIONS_STORE,
      'readwrite',
      async transaction => {
        await requestToPromise(transaction.objectStore(BOOKMARK_NOTE_ANNOTATIONS_STORE).put(parsed))
      }
    )
    reconcilePendingVaultPurgeAfterOwnerWrite(parsed.ownerId)
    return parsed
  }

  /**
   * 新写 / 编辑附注（存活）。超 CLIENT_MAX 拒绝。
   * 若已有较新 annotation → 不覆盖（防旧投影回写）。
   */
  async upsertAliveNote(input: {
    ownerId: string
    url: string
    note: string
    updatedAt: string
    createdAt?: string
    /** true = 强制 CLIENT_MAX（默认）；false = 允许存量长度至 ASSET_MAX */
    enforceClientMax?: boolean
    /**
     * 存量回填专用：写入本机待推标记。默认不带——普通编辑/新建构造新 record 天然清标记。
     */
    backfillPendingPush?: boolean
  }): Promise<BookmarkNoteAnnotation> {
    const trimmed = input.note.trim()
    if (!trimmed) {
      throw new BookmarkNoteLimitError('empty')
    }
    const enforceClientMax = input.enforceClientMax !== false
    if (enforceClientMax && trimmed.length > BOOKMARK_NOTE_CLIENT_MAX) {
      throw new BookmarkNoteLimitError()
    }
    if (trimmed.length > BOOKMARK_NOTE_ASSET_NOTE_MAX) {
      throw new BookmarkNoteLimitError('BOOKMARK_NOTE_ASSET_TOO_LONG')
    }

    const { urlKey, url } = normalizeBookmarkNoteUrlKey(input.url)
    const existing = await this.getByUrlKey(input.ownerId, urlKey)
    if (existing != null && existing.updatedAt > input.updatedAt) {
      logger.info('BookmarkNote', '跳过较旧附注写（保留较新 annotation）', {
        ownerId: input.ownerId,
        urlKey,
        existingUpdatedAt: existing.updatedAt,
        incomingUpdatedAt: input.updatedAt
      })
      return existing
    }

    const record = BookmarkNoteAnnotationSchema.parse({
      id: buildBookmarkNoteAnnotationId(input.ownerId, urlKey),
      ownerId: input.ownerId,
      urlKey,
      url: url || input.url.trim() || urlKey,
      note: trimmed,
      createdAt: existing?.createdAt ?? input.createdAt ?? input.updatedAt,
      updatedAt: input.updatedAt,
      ...(input.backfillPendingPush === true ? { backfillPendingPush: true } : {})
    })
    return this.put(record)
  }

  /**
   * 显式清附注：写墓碑。updatedAt 由调用方传入（与 clues.note 投影同一时刻）。
   */
  async writeTombstone(input: {
    ownerId: string
    url: string
    updatedAt: string
  }): Promise<BookmarkNoteAnnotation> {
    const { urlKey, url } = normalizeBookmarkNoteUrlKey(input.url)
    const existing = await this.getByUrlKey(input.ownerId, urlKey)
    if (existing != null && existing.updatedAt > input.updatedAt) {
      logger.info('BookmarkNote', '跳过较旧墓碑写', {
        ownerId: input.ownerId,
        urlKey,
        existingUpdatedAt: existing.updatedAt,
        incomingUpdatedAt: input.updatedAt
      })
      return existing
    }
    const record = BookmarkNoteAnnotationSchema.parse({
      id: buildBookmarkNoteAnnotationId(input.ownerId, urlKey),
      ownerId: input.ownerId,
      urlKey,
      url: existing?.url ?? (url || input.url.trim() || urlKey),
      note: null,
      createdAt: existing?.createdAt ?? input.updatedAt,
      updatedAt: input.updatedAt,
      deletedAt: input.updatedAt
    })
    return this.put(record)
  }

  /** 硬清 owner（含墓碑）。 */
  async clearByOwner(ownerId: string): Promise<number> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      BOOKMARK_NOTE_ANNOTATIONS_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(BOOKMARK_NOTE_ANNOTATIONS_STORE)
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
        logger.info('BookmarkNote', '已硬清 owner 书签附注', { ownerId, deleted })
        return deleted
      }
    )
  }

  /**
   * owner 桶迁移：逐 urlKey LWW（墓碑同权；相等 to 侧 / remote 胜 → 保留目标）。
   * 超限存量原样迁（put 走 ASSET_MAX）。
   */
  async remapOwnerId(fromOwnerId: string, toOwnerId: string): Promise<number> {
    if (fromOwnerId === toOwnerId) {
      return 0
    }
    const fromRows = await this.listByOwner(fromOwnerId, { includeDeleted: true })
    if (fromRows.length === 0) {
      return 0
    }

    let remapped = 0
    for (const from of fromRows) {
      const toExisting = await this.getByUrlKey(toOwnerId, from.urlKey)
      if (toExisting == null) {
        await this.put(
          BookmarkNoteAnnotationSchema.parse({
            ...from,
            id: buildBookmarkNoteAnnotationId(toOwnerId, from.urlKey),
            ownerId: toOwnerId
          })
        )
        await this.hardDeleteById(from.id)
        remapped += 1
        continue
      }

      const { winner, localWins } = pickBookmarkNoteLwwWinner(from, toExisting)
      // localWins = from 较新 → 写入目标；否则保留目标，硬清源
      if (localWins) {
        await this.put(
          BookmarkNoteAnnotationSchema.parse({
            ...winner,
            id: buildBookmarkNoteAnnotationId(toOwnerId, from.urlKey),
            ownerId: toOwnerId
          })
        )
        remapped += 1
      }
      if (from.id !== toExisting.id) {
        await this.hardDeleteById(from.id)
      }
    }
    logger.info('BookmarkNote', 'remapOwnerId 完成', {
      fromOwnerId,
      toOwnerId,
      remapped,
      fromCount: fromRows.length
    })
    return remapped
  }

  async hardDeleteById(id: string): Promise<void> {
    await this.ensureReady()
    await indexedDBManager.withTransaction(
      BOOKMARK_NOTE_ANNOTATIONS_STORE,
      'readwrite',
      async transaction => {
        await requestToPromise(transaction.objectStore(BOOKMARK_NOTE_ANNOTATIONS_STORE).delete(id))
      }
    )
  }

  /**
   * 硬清账号桶附注墓碑，只保留存活行供退登回迁。
   * 与偏好墓碑同口径：禁止跨号静默吸收墓碑经 LWW 删对方云端/本机附注。
   */
  async hardDeleteTombstonesByOwner(ownerId: string): Promise<number> {
    const rows = await this.listByOwner(ownerId, { includeDeleted: true })
    let deleted = 0
    for (const row of rows) {
      if (!isBookmarkNoteTombstone(row)) continue
      await this.hardDeleteById(row.id)
      deleted += 1
    }
    if (deleted > 0) {
      logger.info('BookmarkNote', '硬清附注墓碑', { ownerId, deleted })
    }
    return deleted
  }
}

export const bookmarkNoteAnnotationRepository = new BookmarkNoteAnnotationRepository()

/**
 * 从两桶书签 clues.note 幂等回填 annotation。
 * - 仅存活 bookmark；软删书签不回填；摘录不回填
 * - 同 owner 同 urlKey 冲突：updatedAt 较新；相等取较长文本
 * - 仅 existing == null 时写入（存量首次回填）；绝不覆盖已有 annotation / 墓碑
 * - 存量超 5000 原样写入（enforceClientMax=false）
 */
export async function backfillBookmarkNoteAnnotationsFromBookmarks(input: {
  ownerIds: readonly string[]
  listBookmarks: (ownerId: string) => Promise<
    ReadonlyArray<{
      type: string
      payload?: { url?: string }
      clues?: { note?: string }
      updatedAt: string
      deletedAt?: string | null
    }>
  >
}): Promise<{ written: number; skipped: number }> {
  let written = 0
  let skipped = 0

  for (const ownerId of input.ownerIds) {
    const items = await input.listBookmarks(ownerId)
    const byKey = new Map<string, { url: string; note: string; updatedAt: string }>()

    for (const item of items) {
      if (item.type !== 'bookmark') continue
      // 软删书签：跳过（禁止用软删行的 updatedAt / 旧附注反盖 annotation）
      if (item.deletedAt != null) continue
      const note = item.clues?.note?.trim()
      if (!note) continue
      const rawUrl = item.payload?.url?.trim()
      if (!rawUrl) continue
      const { urlKey, url } = normalizeBookmarkNoteUrlKey(rawUrl)
      const candidate = { url: url || rawUrl, note, updatedAt: item.updatedAt }
      const existing = byKey.get(urlKey)
      if (existing == null) {
        byKey.set(urlKey, candidate)
      } else {
        const picked = pickBookmarkNoteBackfillCandidate(existing, candidate)
        byKey.set(urlKey, { ...picked, url: candidate.url || existing.url })
      }
    }

    for (const [urlKey, candidate] of byKey) {
      const existing = await bookmarkNoteAnnotationRepository.getByUrlKey(ownerId, urlKey)
      // 仅首次回填：已有 annotation / 墓碑一律不覆盖（即使书签 updatedAt 较新）
      // 亦不给既有行补 backfillPendingPush——既有行可能已同步；补标记会误触发全量 pull。
      // 本修复上线前已落盘的无标记漏推行无法与已同步行区分；生产尚未部署批 C/D、无存量用户数据，不做追溯。
      if (existing != null) {
        skipped += 1
        continue
      }
      await bookmarkNoteAnnotationRepository.upsertAliveNote({
        ownerId,
        url: candidate.url,
        note: candidate.note,
        updatedAt: candidate.updatedAt,
        enforceClientMax: false,
        backfillPendingPush: true
      })
      written += 1
    }
  }

  logger.info('BookmarkNote', '存量回填完成', {
    written,
    skipped,
    ownerCount: input.ownerIds.length
  })
  return { written, skipped }
}
