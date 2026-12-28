/**
 * 保全 zip 恢复：侧车 JSON 非法 / sha 不符 → unresolved 继续，不整单抛错。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  importLocalMemoryBackupMock,
  getCurrentOwnerIdMock,
  putBlobWithRefsAtomicMock,
  getByIdMock
} = vi.hoisted(() => ({
  importLocalMemoryBackupMock: vi.fn(),
  getCurrentOwnerIdMock: vi.fn(),
  putBlobWithRefsAtomicMock: vi.fn(),
  getByIdMock: vi.fn()
}))

vi.mock('@/application/capture/import-local-memory-service', () => ({
  LocalMemoryImportError: class LocalMemoryImportError extends Error {
    errorCode: string
    constructor(errorCode: string, message?: string) {
      super(message ?? errorCode)
      this.name = 'LocalMemoryImportError'
      this.errorCode = errorCode
    }
  },
  importLocalMemoryBackup: (...args: unknown[]) => importLocalMemoryBackupMock(...args),
  withLocalMemoryImportLock: <T>(fn: () => Promise<T>) => fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getCurrentOwnerId: getCurrentOwnerIdMock
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    getById: (...args: unknown[]) => getByIdMock(...args)
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-media-repository', () => ({
  memoryMediaRepository: {
    putBlobWithRefsAtomic: (...args: unknown[]) => putBlobWithRefsAtomicMock(...args)
  }
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() }
}))

const kickMediaUploadQueueMock = vi.hoisted(() => vi.fn())
vi.mock('@/application/sync/media-upload-queue', () => ({
  kickMediaUploadQueue: kickMediaUploadQueueMock
}))

vi.mock('@/application/memory/bookmark-sync-alignment-cache', () => ({
  invalidateBookmarkSyncAlignmentCache: vi.fn()
}))

vi.mock('@/application/sync/rollback-sync-push-watermarks-after-import', () => ({
  rollbackSyncPushWatermarksAfterImport: vi.fn(async () => undefined)
}))

import { buildZipStore } from '@/core/common/zip-store'
import { sha256HexOfBytes } from '@/core/excerpt-format/sha256-hex'
import { importSignOutPreservationZip } from '@/application/capture/import-sign-out-preservation-zip'

const ownerId = '11111111-1111-4111-8111-111111111111'
const itemId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

describe('importSignOutPreservationZip', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getCurrentOwnerIdMock.mockResolvedValue(ownerId)
    importLocalMemoryBackupMock.mockResolvedValue({
      restoredItems: 1,
      restoredNotes: 0,
      restoredPreferences: 0,
      restoredPortraitFacts: 0,
      skippedItems: 0,
      skippedNotes: 0,
      restoredItemIds: [itemId]
    })
    putBlobWithRefsAtomicMock.mockResolvedValue(undefined)
    getByIdMock.mockResolvedValue({
      id: itemId,
      ownerId,
      type: 'text_excerpt',
      deletedAt: null
    })
  })

  it('成功恢复媒体时清除已传标记并 kick 上传队列', async () => {
    const assetBytes = new Uint8Array([9, 8, 7, 6])
    const sha = await sha256HexOfBytes(assetBytes)
    const relativePath = `assets/${sha.slice(0, 16)}.webp`
    const mediaIndex = [
      {
        relativePath,
        blob: {
          id: `${ownerId}\0${sha}`,
          ownerId,
          sha256: sha,
          mimeType: 'image/webp',
          byteSize: assetBytes.byteLength,
          width: 10,
          height: 10,
          originalByteSize: assetBytes.byteLength,
          originalMimeType: 'image/webp',
          encodedKind: 'webp',
          isAnimated: false,
          hasAlpha: false,
          thumbByteSize: 0,
          thumbWidth: 0,
          thumbHeight: 0,
          thumbMimeType: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          lastAccessedAt: '2026-01-01T00:00:00.000Z',
          cloudUploadedWebAt: '2026-06-01T00:00:00.000Z',
          cloudUploadedOrigAt: '2026-06-01T00:00:00.000Z'
        },
        refs: [
          {
            id: `${ownerId}\0${itemId}\0k1`,
            ownerId,
            memoryItemId: itemId,
            refKey: 'k1',
            sourceKind: 'markdown_image',
            sourceUrl: 'https://cdn.example.com/a.png',
            sourceUrlHash: 'h',
            urlLooksSigned: false,
            alt: '',
            status: 'ready',
            blobSha256: sha,
            failureCode: null,
            firstFrameOnly: false,
            attemptCount: 1,
            lastAttemptAt: '2026-01-01T00:00:00.000Z',
            nextRetryAt: null,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z'
          }
        ]
      }
    ]

    const zipBytes = buildZipStore([
      { path: 'backup.json', bytes: utf8('{"placeholder":true}') },
      { path: 'media-index.json', bytes: utf8(JSON.stringify(mediaIndex)) },
      { path: relativePath, bytes: assetBytes }
    ])

    const result = await importSignOutPreservationZip(zipBytes)
    expect(result.restoredAssets).toBe(1)
    const call = putBlobWithRefsAtomicMock.mock.calls[0]?.[0] as {
      blob: { cloudUploadedWebAt: unknown; cloudUploadedOrigAt: unknown }
    }
    expect(call.blob.cloudUploadedWebAt).toBeNull()
    expect(call.blob.cloudUploadedOrigAt).toBeNull()
    expect(kickMediaUploadQueueMock).toHaveBeenCalledOnce()
  })

  it('manifest / media-index 非法 JSON 记 unresolved 并继续（Backup 已落）', async () => {
    const zipBytes = buildZipStore([
      { path: 'backup.json', bytes: utf8('{"placeholder":true}') },
      { path: 'manifest.json', bytes: utf8('{not-json') },
      { path: 'media-index.json', bytes: utf8('[[[') }
    ])

    const result = await importSignOutPreservationZip(zipBytes)
    expect(importLocalMemoryBackupMock).toHaveBeenCalledOnce()
    expect(result.restoredItems).toBe(1)
    expect(result.manifest).toBeNull()
    expect(result.restoredAssets).toBe(0)
    expect(result.skippedAssets).toBe(1)
    expect(result.unresolvedImageRefs.some(r => r.reason === 'manifest_json_invalid')).toBe(true)
    expect(result.unresolvedImageRefs.some(r => r.reason === 'media_index_json_invalid')).toBe(true)
    expect(putBlobWithRefsAtomicMock).not.toHaveBeenCalled()
  })

  it('资产 sha256 与元数据不符 → unresolved 不落库', async () => {
    const assetBytes = new Uint8Array([1, 2, 3, 4])
    const realSha = await sha256HexOfBytes(assetBytes)
    const wrongSha = 'b'.repeat(64)
    expect(wrongSha).not.toBe(realSha)

    const relativePath = `assets/${wrongSha.slice(0, 16)}.png`
    const mediaIndex = [
      {
        relativePath,
        blob: {
          id: `${ownerId}\0${wrongSha}`,
          ownerId,
          sha256: wrongSha,
          mimeType: 'image/png',
          byteSize: assetBytes.byteLength,
          width: 10,
          height: 10,
          originalByteSize: assetBytes.byteLength,
          originalMimeType: 'image/png',
          encodedKind: 'original',
          isAnimated: false,
          hasAlpha: false,
          thumbByteSize: 0,
          thumbWidth: 0,
          thumbHeight: 0,
          thumbMimeType: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          lastAccessedAt: '2026-01-01T00:00:00.000Z'
        },
        refs: [
          {
            id: `${ownerId}\0${itemId}\0k1`,
            ownerId,
            memoryItemId: itemId,
            refKey: 'k1',
            sourceKind: 'markdown_image',
            sourceUrl: 'https://cdn.example.com/a.png',
            sourceUrlHash: 'h',
            urlLooksSigned: false,
            alt: '',
            status: 'ready',
            blobSha256: wrongSha,
            failureCode: null,
            firstFrameOnly: false,
            attemptCount: 1,
            lastAttemptAt: '2026-01-01T00:00:00.000Z',
            nextRetryAt: null,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z'
          }
        ]
      }
    ]

    const zipBytes = buildZipStore([
      { path: 'backup.json', bytes: utf8('{"placeholder":true}') },
      { path: 'media-index.json', bytes: utf8(JSON.stringify(mediaIndex)) },
      { path: relativePath, bytes: assetBytes }
    ])

    const result = await importSignOutPreservationZip(zipBytes)
    expect(result.restoredAssets).toBe(0)
    expect(result.skippedAssets).toBe(1)
    expect(result.unresolvedImageRefs.some(r => r.reason === 'asset_sha256_mismatch')).toBe(true)
    expect(putBlobWithRefsAtomicMock).not.toHaveBeenCalled()
  })

  it('软删摘录的 media-index ref 不落 blob/ref', async () => {
    getByIdMock.mockResolvedValue({
      id: itemId,
      ownerId,
      type: 'text_excerpt',
      deletedAt: '2026-03-01T00:00:00.000Z'
    })
    const assetBytes = new Uint8Array([1, 2, 3, 4])
    const sha = await sha256HexOfBytes(assetBytes)
    const relativePath = `assets/${sha.slice(0, 16)}.png`
    const mediaIndex = [
      {
        relativePath,
        blob: {
          id: `${ownerId}\0${sha}`,
          ownerId,
          sha256: sha,
          mimeType: 'image/png',
          byteSize: assetBytes.byteLength,
          width: 10,
          height: 10,
          originalByteSize: assetBytes.byteLength,
          originalMimeType: 'image/png',
          encodedKind: 'original',
          isAnimated: false,
          hasAlpha: false,
          thumbByteSize: 0,
          thumbWidth: 0,
          thumbHeight: 0,
          thumbMimeType: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          lastAccessedAt: '2026-01-01T00:00:00.000Z'
        },
        refs: [
          {
            id: `${ownerId}\0${itemId}\0k1`,
            ownerId,
            memoryItemId: itemId,
            refKey: 'k1',
            sourceKind: 'markdown_image',
            sourceUrl: 'https://cdn.example.com/a.png',
            sourceUrlHash: 'h',
            urlLooksSigned: false,
            alt: '',
            status: 'ready',
            blobSha256: sha,
            failureCode: null,
            firstFrameOnly: false,
            attemptCount: 1,
            lastAttemptAt: '2026-01-01T00:00:00.000Z',
            nextRetryAt: null,
            createdAt: '2026-01-01T00:00:00.000Z',
            updatedAt: '2026-01-01T00:00:00.000Z'
          }
        ]
      }
    ]

    const zipBytes = buildZipStore([
      { path: 'backup.json', bytes: utf8('{"placeholder":true}') },
      { path: 'media-index.json', bytes: utf8(JSON.stringify(mediaIndex)) },
      { path: relativePath, bytes: assetBytes }
    ])

    const result = await importSignOutPreservationZip(zipBytes)
    expect(result.restoredAssets).toBe(0)
    expect(result.skippedAssets).toBe(1)
    expect(result.unresolvedImageRefs.some(r => r.reason === 'memory_item_soft_deleted')).toBe(true)
    expect(putBlobWithRefsAtomicMock).not.toHaveBeenCalled()
  })
})
