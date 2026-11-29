/**
 * `memory_region_previews`：按 memoryItemId 存框选裁剪 JPEG。
 * 本地-only；不进 Backup / 云同步。上限见 pickRegionPreviewEvictionVictims。
 */

import {
  MEMORY_REGION_PREVIEW_INDEX_BY_OWNER,
  MEMORY_REGION_PREVIEW_STORE
} from '@/infrastructure/indexeddb/constants'
import { initializeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import {
  pickRegionPreviewEvictionVictims,
  REGION_PREVIEW_MAX_ENTRIES,
  RegionPreviewMetaSchema,
  type RegionPreviewStoredRow
} from '@/infrastructure/indexeddb/region-preview-types'
import { logger } from '@/infrastructure/logging/logger'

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

        const allRaw = (await requestToPromise(store.getAll())) as unknown[]
        const candidates = allRaw
          .map(parseStoredRow)
          .filter((r): r is RegionPreviewStoredRow => r !== null)
          .map(r => ({ id: r.id, capturedAt: r.capturedAt }))
        const victims = pickRegionPreviewEvictionVictims(
          candidates,
          stored.id,
          REGION_PREVIEW_MAX_ENTRIES
        )
        for (const id of victims) {
          await requestToPromise(store.delete(id))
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

  /** 硬清当前 owner（CLEAR_LOCAL_MEMORY）。 */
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
}

export const regionPreviewRepository = new RegionPreviewRepository()
