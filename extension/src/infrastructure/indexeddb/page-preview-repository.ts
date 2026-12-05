/**
 * `memory_page_previews`：按 owner+urlKey 存 JPEG；IDB 落盘 ArrayBuffer，API 面 Blob。
 * LRU 淘汰最久未展示。
 */

import { MEMORY_PAGE_PREVIEW_STORE } from '@/infrastructure/indexeddb/constants'
import { initializeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import {
  buildPagePreviewId,
  PAGE_PREVIEW_MAX_BYTES,
  PAGE_PREVIEW_MAX_ENTRIES,
  PagePreviewMetaSchema,
  pickPagePreviewLruVictims,
  type PagePreviewRecord,
  type PagePreviewStoredRow
} from '@/infrastructure/indexeddb/page-preview-types'
import { logger } from '@/infrastructure/logging/logger'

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

  async listByOwner(ownerId: string): Promise<PagePreviewRecord[]> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_PAGE_PREVIEW_STORE,
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_PAGE_PREVIEW_STORE)
        const all = (await requestToPromise(store.getAll())) as unknown[]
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
   * 写入预览；超条数或超字节时淘汰最久未展示。
   * 返回淘汰条数。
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
      MEMORY_PAGE_PREVIEW_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_PAGE_PREVIEW_STORE)
        await requestToPromise(store.put(toStore))

        // 同事务内用 store.getAll 再按 owner 过滤（避免 fake-indexeddb 索引未即时可见）
        const allRaw = (await requestToPromise(store.getAll())) as unknown[]
        const rows: PagePreviewRecord[] = []
        for (const raw of allRaw) {
          const row = parseRecord(raw)
          if (row != null && row.ownerId === record.ownerId) {
            rows.push(row)
          }
        }

        const victimIds = pickPagePreviewLruVictims(
          rows.map(row => ({
            id: row.id,
            byteSize: row.byteSize,
            lastShownAt: row.lastShownAt,
            capturedAt: row.capturedAt
          })),
          toStore.id,
          { maxEntries: PAGE_PREVIEW_MAX_ENTRIES, maxBytes: PAGE_PREVIEW_MAX_BYTES }
        )
        for (const victimId of victimIds) {
          await requestToPromise(store.delete(victimId))
        }

        return { evicted: victimIds.length }
      }
    )
  }

  /** 按 owner+urlKey 删一条预览（条目被云端删除时联动）。 */
  async deleteByUrl(ownerId: string, urlKey: string): Promise<boolean> {
    await this.ensureReady()
    const id = buildPagePreviewId(ownerId, urlKey)
    return indexedDBManager.withTransaction(
      MEMORY_PAGE_PREVIEW_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_PAGE_PREVIEW_STORE)
        const existing = await requestToPromise(store.get(id))
        if (!existing) {
          return false
        }
        await requestToPromise(store.delete(id))
        return true
      }
    )
  }

  /** `purgeOwnerLocalData` 整桶硬清。 */
  async clearOwner(ownerId: string): Promise<number> {
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_PAGE_PREVIEW_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_PAGE_PREVIEW_STORE)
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

  /**
   * 全量 owner 迁移：重写 toOwnerId+urlKey；冲突保留较新 capturedAt；删旧键并触发目标桶 LRU。
   */
  async remapOwnerId(fromOwnerId: string, toOwnerId: string): Promise<number> {
    if (fromOwnerId === toOwnerId) {
      return 0
    }
    await this.ensureReady()
    return indexedDBManager.withTransaction(
      MEMORY_PAGE_PREVIEW_STORE,
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_PAGE_PREVIEW_STORE)
        const allRaw = (await requestToPromise(store.getAll())) as unknown[]
        const incoming: PagePreviewStoredRow[] = []
        for (const raw of allRaw) {
          const stored = parseStoredRow(raw)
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

        // 目标桶 LRU（同事务；与 putRecord 同口径）
        const afterRaw = (await requestToPromise(store.getAll())) as unknown[]
        const targetRows: PagePreviewRecord[] = []
        for (const raw of afterRaw) {
          const parsed = parseRecord(raw)
          if (parsed != null && parsed.ownerId === toOwnerId) {
            targetRows.push(parsed)
          }
        }
        const victimIds = pickPagePreviewLruVictims(
          targetRows.map(row => ({
            id: row.id,
            byteSize: row.byteSize,
            lastShownAt: row.lastShownAt,
            capturedAt: row.capturedAt
          })),
          '',
          { maxEntries: PAGE_PREVIEW_MAX_ENTRIES, maxBytes: PAGE_PREVIEW_MAX_BYTES }
        )
        for (const victimId of victimIds) {
          await requestToPromise(store.delete(victimId))
        }

        if (remapped > 0) {
          logger.info('PagePreview', '已 remap 页预览 owner', {
            fromOwnerId,
            toOwnerId,
            remapped,
            evicted: victimIds.length
          })
        }
        return remapped
      }
    )
  }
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
