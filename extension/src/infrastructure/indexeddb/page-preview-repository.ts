/**
 * `memory_page_previews`：按 owner+urlKey 存 JPEG；IDB 落盘 ArrayBuffer，API 面 Blob。
 * LRU 淘汰最久未展示。
 */

import {
  MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER,
  MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER_SHOWN_LRU,
  MEMORY_PAGE_PREVIEW_META_STORE,
  MEMORY_PAGE_PREVIEW_STORE
} from '@/infrastructure/indexeddb/constants'
import { initializeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db'
import { listDistinctOwnerIdsFromStore } from '@/infrastructure/indexeddb/list-distinct-owner-ids'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import {
  PagePreviewMetaRowSchema,
  type PagePreviewMetaRow
} from '@/infrastructure/indexeddb/page-preview-meta'
import {
  buildPagePreviewId,
  PAGE_PREVIEW_MAX_BYTES,
  PAGE_PREVIEW_MAX_ENTRIES,
  PagePreviewMetaSchema,
  type PagePreviewRecord,
  type PagePreviewStoredRow
} from '@/infrastructure/indexeddb/page-preview-types'
import { logger } from '@/infrastructure/logging/logger'

/** 测试用：覆盖条数/字节上限；生产保持 null。 */
let pagePreviewLruLimitsForTests: {
  maxEntries: number
  maxBytes: number
} | null = null

/** 测试钩子：设置/清空 LRU 上限覆盖。 */
export function setPagePreviewLruLimitsForTests(
  limits: { maxEntries: number; maxBytes: number } | null
): void {
  pagePreviewLruLimitsForTests = limits
}

function resolvePagePreviewLruLimits(): { maxEntries: number; maxBytes: number } {
  return (
    pagePreviewLruLimitsForTests ?? {
      maxEntries: PAGE_PREVIEW_MAX_ENTRIES,
      maxBytes: PAGE_PREVIEW_MAX_BYTES
    }
  )
}

function isArrayBuffer(value: unknown): value is ArrayBuffer {
  return value instanceof ArrayBuffer
}

/** 识别入参 Blob（写入前）。 */
function isBlob(value: unknown): value is Blob {
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    return true
  }
  if (!value || typeof value !== 'object') {
    return false
  }
  const candidate = value as { size?: unknown; type?: unknown; arrayBuffer?: unknown }
  return (
    typeof candidate.size === 'number' &&
    typeof candidate.type === 'string' &&
    typeof candidate.arrayBuffer === 'function'
  )
}

function parseRecord(raw: unknown): PagePreviewRecord | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const row = raw as Record<string, unknown>
  const meta = PagePreviewMetaSchema.safeParse({
    id: row.id,
    ownerId: row.ownerId,
    urlKey: row.urlKey,
    byteSize: row.byteSize,
    width: row.width,
    height: row.height,
    capturedAt: row.capturedAt,
    lastShownAt: row.lastShownAt,
    source: row.source
  })
  if (!meta.success) {
    return null
  }
  if (!isArrayBuffer(row.bytes)) {
    return null
  }
  const mimeType = typeof row.mimeType === 'string' && row.mimeType ? row.mimeType : 'image/jpeg'
  return {
    ...meta.data,
    blob: new Blob([row.bytes], { type: mimeType })
  }
}

async function toStoredRow(record: PagePreviewRecord): Promise<PagePreviewStoredRow> {
  const meta = PagePreviewMetaSchema.parse({
    id: record.id,
    ownerId: record.ownerId,
    urlKey: record.urlKey,
    byteSize: record.byteSize,
    width: record.width,
    height: record.height,
    capturedAt: record.capturedAt,
    lastShownAt: record.lastShownAt,
    source: record.source
  })
  if (!isBlob(record.blob)) {
    throw new Error('page_preview blob 无效')
  }
  const bytes = await record.blob.arrayBuffer()
  return {
    ...meta,
    bytes,
    mimeType: record.blob.type || 'image/jpeg'
  }
}

export class PagePreviewRepository {
  async ensureReady(): Promise<void> {
    await initializeMemoryDatabase()
  }

  async getByUrl(ownerId: string, urlKey: string): Promise<PagePreviewRecord | null> {
    await this.ensureReady()
    const id = buildPagePreviewId(ownerId, urlKey)
    return indexedDBManager.withTransaction(
      MEMORY_PAGE_PREVIEW_STORE,
      'readonly',
      async transaction => {
        const raw = await requestToPromise(
          transaction.objectStore(MEMORY_PAGE_PREVIEW_STORE).get(id)
        )
        return parseRecord(raw)
      }
    )
  }

  /**
   * 读取并刷新 lastShownAt，直接回传 IDB 行的 bytes（供跨消息；不构造 Blob）。
   */
  async getAndTouchShownBytes(
    ownerId: string,
    urlKey: string,
    shownAt = new Date().toISOString()
  ): Promise<PagePreviewStoredRow | null> {
    await this.ensureReady()
    const id = buildPagePreviewId(ownerId, urlKey)
    return indexedDBManager.withTransaction(
      MEMORY_PAGE_PREVIEW_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_PAGE_PREVIEW_STORE)
        const raw = await requestToPromise(store.get(id))
        if (!raw || typeof raw !== 'object') {
          return null
        }
        const row = raw as Record<string, unknown>
        if (!isArrayBuffer(row.bytes)) {
          return null
        }
        const meta = PagePreviewMetaSchema.safeParse({
          id: row.id,
          ownerId: row.ownerId,
          urlKey: row.urlKey,
          byteSize: row.byteSize,
          width: row.width,
          height: row.height,
          capturedAt: row.capturedAt,
          lastShownAt: shownAt,
          source: row.source
        })
        if (!meta.success) {
          return null
        }
        const mimeType =
          typeof row.mimeType === 'string' && row.mimeType ? row.mimeType : 'image/jpeg'
        const stored: PagePreviewStoredRow = {
          ...meta.data,
          bytes: row.bytes,
          mimeType
        }
        await requestToPromise(store.put(stored))
        return stored
      }
    )
  }

  /** 读取并刷新 lastShownAt（悬停展示时调用；Blob API 面）。 */
  async getAndTouchShown(
    ownerId: string,
    urlKey: string,
    shownAt = new Date().toISOString()
  ): Promise<PagePreviewRecord | null> {
    const stored = await this.getAndTouchShownBytes(ownerId, urlKey, shownAt)
    if (!stored) {
      return null
    }
    return {
      id: stored.id,
      ownerId: stored.ownerId,
      urlKey: stored.urlKey,
      byteSize: stored.byteSize,
      width: stored.width,
      height: stored.height,
      capturedAt: stored.capturedAt,
      lastShownAt: stored.lastShownAt,
      source: stored.source,
      blob: new Blob([stored.bytes], { type: stored.mimeType })
    }
  }

  /** 按 owner 索引范围读；禁止 store.getAll 拉全库 ArrayBuffer（OOM）。 */
  async listByOwner(ownerId: string): Promise<PagePreviewRecord[]> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_PAGE_PREVIEW_STORE,
      'readonly',
      async transaction => {
        const index = transaction
          .objectStore(MEMORY_PAGE_PREVIEW_STORE)
          .index(MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER)
        const all = (await requestToPromise(index.getAll(ownerId))) as unknown[]
        const out: PagePreviewRecord[] = []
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

  /**
   * 写入预览；超条数或超字节时按 lastShownAt→capturedAt 升序淘汰最久未展示。
   * 禁止 getAll 拉全量 ArrayBuffer；条数用 count，字节用 meta 聚合（可自愈）。
   * 刚写入的 keepId 不进淘汰；单张已超上限时仍保留 keepId（与改前一致）。
   */
  async putRecord(record: PagePreviewRecord): Promise<{ evicted: number }> {
    await this.ensureReady()
    let toStore: PagePreviewStoredRow
    try {
      toStore = await toStoredRow(record)
    } catch (error) {
      logger.warn('PagePreview', 'page_preview 写入校验失败', {
        urlKey: record.urlKey,
        error: error instanceof Error ? error.message : String(error)
      })
      throw error
    }

    return indexedDBManager.withTransaction(
      [MEMORY_PAGE_PREVIEW_STORE, MEMORY_PAGE_PREVIEW_META_STORE],
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_PAGE_PREVIEW_STORE)
        const metaStore = transaction.objectStore(MEMORY_PAGE_PREVIEW_META_STORE)

        const previousRaw = await requestToPromise(store.get(toStore.id))
        const previous = parseStoredRow(previousRaw)
        const previousBytes = previous?.byteSize ?? 0

        await requestToPromise(store.put(toStore))

        // meta 命中：增量维护；缺失/负向漂移：自愈重算（已含刚写入行，勿再 ±）
        const metaRaw = await requestToPromise(metaStore.get(toStore.ownerId))
        const metaParsed = PagePreviewMetaRowSchema.safeParse(metaRaw)
        let totalBytes: number
        if (metaParsed.success) {
          const next = metaParsed.data.totalBytes - previousBytes + toStore.byteSize
          totalBytes =
            next < 0 ? await recomputePagePreviewTotalBytes(store, toStore.ownerId) : next
        } else {
          totalBytes = await recomputePagePreviewTotalBytes(store, toStore.ownerId)
        }

        const limits = resolvePagePreviewLruLimits()
        const ownerIndex = store.index(MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER)
        let liveCount = await requestToPromise(ownerIndex.count(toStore.ownerId))
        const lruIndex = store.index(MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER_SHOWN_LRU)
        const range = IDBKeyRange.bound(
          [toStore.ownerId, '', '', 0],
          [toStore.ownerId, '\uffff', '\uffff', Number.MAX_SAFE_INTEGER]
        )

        // 单次 key cursor 顺序收集 victims；结束一次性删 + 写 meta
        const victims = await collectPagePreviewEvictionVictims(
          lruIndex,
          range,
          toStore.id,
          liveCount,
          totalBytes,
          limits
        )
        for (const victim of victims) {
          await requestToPromise(store.delete(victim.id))
          liveCount -= 1
          totalBytes -= victim.byteSize
        }

        if (totalBytes < 0) {
          totalBytes = await recomputePagePreviewTotalBytes(store, toStore.ownerId)
        } else if (
          victims.length === 0 &&
          (totalBytes > limits.maxBytes ||
            (liveCount === 1 && totalBytes !== toStore.byteSize) ||
            (liveCount === 0 && totalBytes !== 0))
        ) {
          // 无 victim 可删但仍超上限 / 与 keep 不符 → 虚高 meta，重算写回
          totalBytes = await recomputePagePreviewTotalBytes(store, toStore.ownerId)
        }

        await requestToPromise(
          metaStore.put({
            ownerId: toStore.ownerId,
            totalBytes
          } satisfies PagePreviewMetaRow)
        )

        return { evicted: victims.length }
      }
    )
  }

  /** 按 owner+urlKey 删一条预览（条目被云端删除时联动）。 */
  async deleteByUrl(ownerId: string, urlKey: string): Promise<boolean> {
    await this.ensureReady()
    const id = buildPagePreviewId(ownerId, urlKey)
    return indexedDBManager.withTransaction(
      [MEMORY_PAGE_PREVIEW_STORE, MEMORY_PAGE_PREVIEW_META_STORE],
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_PAGE_PREVIEW_STORE)
        const metaStore = transaction.objectStore(MEMORY_PAGE_PREVIEW_META_STORE)
        const existing = parseStoredRow(await requestToPromise(store.get(id)))
        if (!existing) {
          return false
        }
        await requestToPromise(store.delete(id))
        const metaRaw = await requestToPromise(metaStore.get(ownerId))
        const metaParsed = PagePreviewMetaRowSchema.safeParse(metaRaw)
        let totalBytes: number
        if (metaParsed.success) {
          const next = metaParsed.data.totalBytes - existing.byteSize
          totalBytes = next < 0 ? await recomputePagePreviewTotalBytes(store, ownerId) : next
        } else {
          totalBytes = await recomputePagePreviewTotalBytes(store, ownerId)
        }
        await requestToPromise(metaStore.put({ ownerId, totalBytes } satisfies PagePreviewMetaRow))
        return true
      }
    )
  }

  /** `purgeOwnerLocalData` 整桶硬清。 */
  async clearOwner(ownerId: string): Promise<number> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      [MEMORY_PAGE_PREVIEW_STORE, MEMORY_PAGE_PREVIEW_META_STORE],
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_PAGE_PREVIEW_STORE)
        const metaStore = transaction.objectStore(MEMORY_PAGE_PREVIEW_META_STORE)
        const index = store.index(MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER)
        const keys = (await requestToPromise(index.getAllKeys(ownerId))) as IDBValidKey[]
        for (const key of keys) {
          await requestToPromise(store.delete(key))
        }
        await requestToPromise(metaStore.delete(ownerId))
        return keys.length
      }
    )
  }

  /** 测试/诊断：读持久化总字节（缺失则自愈重算）。 */
  async getTotalBytesForOwner(ownerId: string): Promise<number> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      [MEMORY_PAGE_PREVIEW_STORE, MEMORY_PAGE_PREVIEW_META_STORE],
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_PAGE_PREVIEW_STORE)
        const metaStore = transaction.objectStore(MEMORY_PAGE_PREVIEW_META_STORE)
        const totalBytes = await readOrHealPagePreviewTotalBytes(store, metaStore, ownerId)
        await requestToPromise(metaStore.put({ ownerId, totalBytes } satisfies PagePreviewMetaRow))
        return totalBytes
      }
    )
  }

  /**
   * 全量 owner 迁移：重写 toOwnerId+urlKey；冲突保留较新 capturedAt；删旧键并触发目标桶 LRU。
   */
  async remapOwnerId(fromOwnerId: string, toOwnerId: string): Promise<number> {
    if (fromOwnerId === toOwnerId) {
      return 0
    }
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      [MEMORY_PAGE_PREVIEW_STORE, MEMORY_PAGE_PREVIEW_META_STORE],
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_PAGE_PREVIEW_STORE)
        const metaStore = transaction.objectStore(MEMORY_PAGE_PREVIEW_META_STORE)
        const fromIndex = store.index(MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER)
        const fromKeys = (await requestToPromise(
          fromIndex.getAllKeys(fromOwnerId)
        )) as IDBValidKey[]
        // 无源行：仅清 from meta，不重算 to 桶
        if (fromKeys.length === 0) {
          await requestToPromise(metaStore.delete(fromOwnerId))
          return 0
        }
        const incoming: PagePreviewStoredRow[] = []
        for (const key of fromKeys) {
          const stored = parseStoredRow(await requestToPromise(store.get(key)))
          if (stored != null && stored.ownerId === fromOwnerId) {
            incoming.push(stored)
          }
        }

        let remapped = 0
        for (const row of incoming) {
          const newId = buildPagePreviewId(toOwnerId, row.urlKey)
          const existingRaw = await requestToPromise(store.get(newId))
          const existing = parseStoredRow(existingRaw)
          let keep: PagePreviewStoredRow
          if (existing && existing.capturedAt >= row.capturedAt) {
            keep = existing
          } else {
            keep = {
              ...row,
              id: newId,
              ownerId: toOwnerId
            }
          }
          await requestToPromise(store.put(keep))
          if (row.id !== newId) {
            await requestToPromise(store.delete(row.id))
          }
          remapped += 1
        }

        await requestToPromise(metaStore.delete(fromOwnerId))
        let totalBytes = await recomputePagePreviewTotalBytes(store, toOwnerId)

        const limits = resolvePagePreviewLruLimits()
        const ownerIndex = store.index(MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER)
        let liveCount = await requestToPromise(ownerIndex.count(toOwnerId))
        const lruIndex = store.index(MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER_SHOWN_LRU)
        const range = IDBKeyRange.bound(
          [toOwnerId, '', '', 0],
          [toOwnerId, '\uffff', '\uffff', Number.MAX_SAFE_INTEGER]
        )
        const victims = await collectPagePreviewEvictionVictims(
          lruIndex,
          range,
          /* keepId */ '',
          liveCount,
          totalBytes,
          limits
        )
        for (const victim of victims) {
          await requestToPromise(store.delete(victim.id))
          liveCount -= 1
          totalBytes -= victim.byteSize
        }
        if (totalBytes < 0) {
          totalBytes = await recomputePagePreviewTotalBytes(store, toOwnerId)
        } else if (
          victims.length === 0 &&
          (totalBytes > limits.maxBytes || (liveCount === 0 && totalBytes !== 0))
        ) {
          totalBytes = await recomputePagePreviewTotalBytes(store, toOwnerId)
        }
        await requestToPromise(
          metaStore.put({ ownerId: toOwnerId, totalBytes } satisfies PagePreviewMetaRow)
        )

        if (remapped > 0) {
          logger.info('PagePreview', '已 remap 页预览 owner', {
            fromOwnerId,
            toOwnerId,
            remapped,
            evicted: victims.length
          })
        }
        return remapped
      }
    )
  }

  /**
   * 全表去重 ownerId（孤儿盘点）。
   * 合并预览行与 meta（仅有 meta 残留也须盘到）。
   */
  async listDistinctOwnerIds(): Promise<string[]> {
    await this.ensureReady()
    const [fromRows, fromMeta] = await Promise.all([
      listDistinctOwnerIdsFromStore(MEMORY_PAGE_PREVIEW_STORE),
      listDistinctOwnerIdsFromStore(MEMORY_PAGE_PREVIEW_META_STORE, { keyPathIsOwnerId: true })
    ])
    return [...new Set([...fromRows, ...fromMeta])]
  }
}

/** 读 meta.totalBytes；缺失/异常则按 LRU 复合索引 key 分量重算（自愈；零 ArrayBuffer）。 */
async function readOrHealPagePreviewTotalBytes(
  store: IDBObjectStore,
  metaStore: IDBObjectStore,
  ownerId: string
): Promise<number> {
  const raw = await requestToPromise(metaStore.get(ownerId))
  const parsed = PagePreviewMetaRowSchema.safeParse(raw)
  if (parsed.success) {
    return parsed.data.totalBytes
  }
  return recomputePagePreviewTotalBytes(store, ownerId)
}

/**
 * 走 `by_owner_shown_lru` openKeyCursor，累加 key 的 byteSize 分量；不加载 ArrayBuffer。
 */
async function recomputePagePreviewTotalBytes(
  store: IDBObjectStore,
  ownerId: string
): Promise<number> {
  const lruIndex = store.index(MEMORY_PAGE_PREVIEW_INDEX_BY_OWNER_SHOWN_LRU)
  const range = IDBKeyRange.bound(
    [ownerId, '', '', 0],
    [ownerId, '\uffff', '\uffff', Number.MAX_SAFE_INTEGER]
  )
  return new Promise<number>((resolve, reject) => {
    let total = 0
    const request = lruIndex.openKeyCursor(range, 'next')
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) {
        resolve(total)
        return
      }
      const key = cursor.key
      if (Array.isArray(key) && typeof key[3] === 'number') {
        total += key[3]
      }
      cursor.continue()
    }
    request.onerror = () =>
      reject(request.error ?? new Error('page_preview totalBytes keyCursor 重算失败'))
  })
}

/**
 * 单次 key cursor 按 LRU 顺序收集淘汰 victims（跳过 keepId）；不删行、不写 meta。
 */
async function collectPagePreviewEvictionVictims(
  lruIndex: IDBIndex,
  range: IDBKeyRange,
  keepId: string,
  liveCount: number,
  totalBytes: number,
  limits: { maxEntries: number; maxBytes: number }
): Promise<Array<{ id: string; byteSize: number }>> {
  if (liveCount <= limits.maxEntries && totalBytes <= limits.maxBytes) {
    return []
  }
  return new Promise((resolve, reject) => {
    const victims: Array<{ id: string; byteSize: number }> = []
    let projectedCount = liveCount
    let projectedBytes = totalBytes
    const request = lruIndex.openKeyCursor(range, 'next')
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor || (projectedCount <= limits.maxEntries && projectedBytes <= limits.maxBytes)) {
        resolve(victims)
        return
      }
      const primaryKey = String(cursor.primaryKey)
      if (keepId && primaryKey === keepId) {
        cursor.continue()
        return
      }
      const key = cursor.key
      const byteSize = Array.isArray(key) && typeof key[3] === 'number' ? key[3] : 0
      victims.push({ id: primaryKey, byteSize })
      projectedCount -= 1
      projectedBytes -= byteSize
      cursor.continue()
    }
    request.onerror = () =>
      reject(request.error ?? new Error('page_preview LRU 收集 keyCursor 失败'))
  })
}

/** 解析 IDB 落盘行（含 bytes；remap 用）。 */
function parseStoredRow(raw: unknown): PagePreviewStoredRow | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const row = raw as Record<string, unknown>
  if (!isArrayBuffer(row.bytes)) {
    return null
  }
  const meta = PagePreviewMetaSchema.safeParse({
    id: row.id,
    ownerId: row.ownerId,
    urlKey: row.urlKey,
    byteSize: row.byteSize,
    width: row.width,
    height: row.height,
    capturedAt: row.capturedAt,
    lastShownAt: row.lastShownAt,
    source: row.source
  })
  if (!meta.success) {
    return null
  }
  const mimeType = typeof row.mimeType === 'string' && row.mimeType ? row.mimeType : 'image/jpeg'
  return { ...meta.data, bytes: row.bytes, mimeType }
}

export const pagePreviewRepository = new PagePreviewRepository()
