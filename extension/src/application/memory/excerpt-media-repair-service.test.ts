/**
 * 存量一键修复：盘点零网络、入队、取消无脏 pending、重复启动拒绝、用量与软警告。
 */

import 'fake-indexeddb/auto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  cancelExcerptMediaRepair,
  clearPagePreviewCacheForCurrentOwner,
  getExcerptMediaRepairInventory,
  getExcerptMediaRepairProgress,
  getMemoryMediaUsage,
  startExcerptMediaRepair
} from '@/application/memory/excerpt-media-repair-service'
import { resetExcerptMediaQueueForTests } from '@/application/memory/excerpt-media-queue'
import { LOCAL_PROFILE_STORAGE_KEY, type LocalProfile } from '@/core/identity/local-profile'
import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import { MEMORY_ITEM_STORE } from '@/infrastructure/indexeddb/constants'
import {
  initializeMemoryDatabase,
  resetMemoryDatabaseInitializationForTests
} from '@/infrastructure/indexeddb/memory-db'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import {
  MEMORY_MEDIA_SOFT_QUOTA_BYTES,
  buildMemoryMediaBlobId,
  type MemoryMediaBlobRecord
} from '@/infrastructure/indexeddb/memory-media-types'
import { pagePreviewRepository } from '@/infrastructure/indexeddb/page-preview-repository'
import { buildPagePreviewId } from '@/infrastructure/indexeddb/page-preview-types'
import {
  clearExcerptMediaRepairInventoryCache,
  readExcerptMediaRepairInventoryCache,
  writeExcerptMediaRepairInventoryCache
} from '@/infrastructure/storage/excerpt-media-repair-inventory-cache'
import {
  clearExcerptMediaRepairJob,
  readExcerptMediaRepairJob,
  writeExcerptMediaRepairJob
} from '@/infrastructure/storage/excerpt-media-repair-job-storage'
import { MEMORY_VAULT_REVISION_LOCAL_KEY } from '@/infrastructure/storage/memory-vault-revision-key'
import { makeTinyPngBytes } from '@/infrastructure/media/image-fixtures'

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ITEM = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const NOW = '2026-12-14T12:00:00.000Z'

const localProfile: LocalProfile = {
  localProfileId: OWNER,
  createdAt: NOW,
  schemaVersion: 1
}

type StorageMap = Record<string, unknown>

function createChromeStorageMock(initial: StorageMap = {}) {
  const localStore: StorageMap = { ...initial }
  const sessionStore: StorageMap = {}
  const makeArea = (store: StorageMap) => ({
    get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
      if (typeof keys === 'string') {
        return { [keys]: store[keys] }
      }
      if (Array.isArray(keys)) {
        return Object.fromEntries(keys.map(key => [key, store[key]]))
      }
      const out: StorageMap = { ...keys }
      for (const key of Object.keys(keys)) {
        if (key in store) {
          out[key] = store[key]
        }
      }
      return out
    }),
    set: vi.fn(async (items: StorageMap) => {
      Object.assign(store, items)
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      for (const key of Array.isArray(keys) ? keys : [keys]) {
        delete store[key]
      }
    })
  })
  return {
    storage: {
      local: makeArea(localStore),
      session: makeArea(sessionStore)
    },
    alarms: {
      create: vi.fn(async () => undefined),
      get: vi.fn(async () => undefined),
      clear: vi.fn(async () => true),
      onAlarm: { addListener: vi.fn() }
    }
  }
}

async function putExcerpt(selectedText: string, id = ITEM): Promise<void> {
  await initializeMemoryDatabase()
  const item = createTextExcerptMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: OWNER,
    payload: {
      selectedText,
      pageTitle: ''
    },
    captureEntry: 'manual',
    now: () => NOW
  })
  const toPut = { ...item, id, deletedAt: null }
  await indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readwrite', async tx => {
    await requestToPromise(tx.objectStore(MEMORY_ITEM_STORE).put(toPut))
  })
}

function stubImageDecodeApis(): void {
  const fakeBitmap = {
    width: 16,
    height: 16,
    close: vi.fn()
  } as unknown as ImageBitmap
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => fakeBitmap)
  )
  class FakeCanvas {
    width: number
    height: number
    constructor(w: number, h: number) {
      this.width = w
      this.height = h
    }
    getContext() {
      return { drawImage: vi.fn() }
    }
    async convertToBlob(opts: { type: string }) {
      return new Blob([Uint8Array.from([1, 2, 3, 4])], { type: opts.type })
    }
  }
  vi.stubGlobal('OffscreenCanvas', FakeCanvas as unknown as typeof OffscreenCanvas)
}

describe('excerpt-media-repair-service', () => {
  beforeEach(async () => {
    resetMemoryDatabaseInitializationForTests()
    resetExcerptMediaQueueForTests()
    for (const database of await indexedDB.databases()) {
      if (database.name) {
        indexedDB.deleteDatabase(database.name)
      }
    }
    vi.stubGlobal(
      'chrome',
      createChromeStorageMock({
        [LOCAL_PROFILE_STORAGE_KEY]: localProfile,
        [MEMORY_VAULT_REVISION_LOCAL_KEY]: 1
      })
    )
    // 队列 kick 不真正抓网：stub fetch 失败快结
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network blocked in repair unit test')
      })
    )
    await clearExcerptMediaRepairInventoryCache()
    await clearExcerptMediaRepairJob()
    await initializeMemoryDatabase()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    resetExcerptMediaQueueForTests()
  })

  it('盘点零网络：打开盘点不触发 fetch', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    await putExcerpt('![a](https://cdn.example.com/a.png)')
    const inv = await getExcerptMediaRepairInventory()
    expect(inv.excerptCount).toBe(1)
    expect(inv.imageCount).toBe(1)
    expect(inv.cloudMediaPullInFlight).toBe(false)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('盘点：ready 不计；失败计入；第二次走缓存', async () => {
    await putExcerpt(
      '![ok](https://cdn.example.com/ok.png)\n![bad](https://cdn.example.com/bad.png)\n![http](http://cdn.example.com/h.png)'
    )
    const built = await (
      await import('@/application/memory/build-excerpt-media-pending-refs')
    ).buildExcerptMediaPendingRefs({
      ownerId: OWNER,
      memoryItemId: ITEM,
      selectedText: '![ok](https://cdn.example.com/ok.png)\n![bad](https://cdn.example.com/bad.png)'
    })
    const ok = built.find(r => r.sourceUrl.includes('ok.png'))!
    const bad = built.find(r => r.sourceUrl.includes('bad.png'))!
    await memoryMediaRepository.putRefsMany([
      {
        ...ok,
        status: 'ready',
        blobSha256: 'c'.repeat(64),
        failureCode: null
      },
      {
        ...bad,
        status: 'failed',
        failureCode: 'gone'
      }
    ])

    const first = await getExcerptMediaRepairInventory()
    expect(first.excerptCount).toBe(1)
    expect(first.imageCount).toBe(1)
    expect(first.fromCache).toBe(false)

    const second = await getExcerptMediaRepairInventory()
    expect(second.fromCache).toBe(true)
    expect(second.imageCount).toBe(1)
  })

  it('盘点缓存：指纹一致命中；meta 指纹变化后重扫；旧缓存缺指纹重扫不报错', async () => {
    await putExcerpt('![a](https://cdn.example.com/a.png)')

    const first = await getExcerptMediaRepairInventory()
    expect(first.fromCache).toBe(false)
    expect(first.imageCount).toBe(1)

    const hit = await getExcerptMediaRepairInventory()
    expect(hit.fromCache).toBe(true)
    expect(hit.imageCount).toBe(1)

    // 图入本机 → meta 指纹变（vaultRevision 不变）→ 缓存失效重扫
    const sha = 'f'.repeat(64)
    const built = await (
      await import('@/application/memory/build-excerpt-media-pending-refs')
    ).buildExcerptMediaPendingRefs({
      ownerId: OWNER,
      memoryItemId: ITEM,
      selectedText: '![a](https://cdn.example.com/a.png)'
    })
    const ref = built[0]!
    const blob: MemoryMediaBlobRecord = {
      id: buildMemoryMediaBlobId(OWNER, sha),
      ownerId: OWNER,
      sha256: sha,
      mimeType: 'image/png',
      byteSize: 64,
      width: 8,
      height: 8,
      originalByteSize: 64,
      originalMimeType: 'image/png',
      encodedKind: 'png',
      isAnimated: false,
      hasAlpha: false,
      thumbByteSize: 0,
      thumbWidth: 0,
      thumbHeight: 0,
      thumbMimeType: null,
      createdAt: NOW,
      lastAccessedAt: NOW,
      bytes: new ArrayBuffer(8),
      thumbBytes: null
    }
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob,
      refs: [
        {
          ...ref,
          status: 'ready',
          blobSha256: sha,
          failureCode: null,
          updatedAt: NOW
        }
      ]
    })

    const afterMeta = await getExcerptMediaRepairInventory()
    expect(afterMeta.fromCache).toBe(false)
    expect(afterMeta.imageCount).toBe(0)

    // 旧缓存缺指纹 → 按未命中重扫，不抛错
    await writeExcerptMediaRepairInventoryCache({
      ownerId: OWNER,
      vaultRevision: 1,
      excerptCount: 99,
      imageCount: 99,
      scannedAt: NOW
    })
    const legacy = await getExcerptMediaRepairInventory()
    expect(legacy.fromCache).toBe(false)
    expect(legacy.imageCount).toBe(0)
  })

  it('启动修复批量入队；重复启动拒绝；取消删 pending 无脏', async () => {
    await putExcerpt('![a](https://cdn.example.com/a.png)\n![b](https://cdn.example.com/b.png)')

    const started = await startExcerptMediaRepair()
    expect(started.started).toBe(true)
    expect(started.enqueuedCount).toBe(2)
    expect(started.imageCount).toBe(2)

    const refs = await memoryMediaRepository.listRefsByItem(OWNER, ITEM)
    expect(refs).toHaveLength(2)

    const again = await startExcerptMediaRepair()
    expect(again.started).toBe(false)
    expect(again.reason).toBe('already_running')

    // 若队列已认领为 fetching，先等一小拍再取消；取消只删 pending
    const cancelled = await cancelExcerptMediaRepair()
    expect(cancelled.cancelled).toBe(true)

    const after = await memoryMediaRepository.listRefsByItem(OWNER, ITEM)
    const pendingLeft = after.filter(r => r.status === 'pending')
    expect(pendingLeft).toHaveLength(0)

    const progress = await getExcerptMediaRepairProgress()
    expect(progress.status).toBe('cancelled')
  })

  it('真实队列推进 job key 进度', async () => {
    stubImageDecodeApis()
    await putExcerpt('![a](https://cdn.example.com/a.png)')
    const pngCopy = Uint8Array.from(makeTinyPngBytes())
    // start 会立刻踢队列；须先 stub 成功 fetch，否则首败进退避、本测看不到终态
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Blob([pngCopy]), { status: 200 }))
    )

    const started = await startExcerptMediaRepair()
    expect(started.started).toBe(true)
    const jobBefore = await readExcerptMediaRepairJob()
    expect(jobBefore?.status).toBe('running')
    const updatedAtBefore = jobBefore!.updatedAt

    await vi.waitFor(
      async () => {
        const job = await readExcerptMediaRepairJob()
        expect(job?.updatedAt).not.toBe(updatedAtBefore)
      },
      { timeout: 5000 }
    )

    await vi.waitFor(
      async () => {
        const progress = await getExcerptMediaRepairProgress()
        expect(progress.status).toBe('completed')
        expect(progress.completed).toBe(1)
        expect(progress.remaining).toBe(0)
      },
      { timeout: 5000 }
    )
    const jobAfter = await readExcerptMediaRepairJob()
    expect(jobAfter?.status).toBe('completed')
  })

  it('failed 大于 0 时盘点缓存不归零', async () => {
    await putExcerpt('![a](https://cdn.example.com/gone.png)')
    const built = await (
      await import('@/application/memory/build-excerpt-media-pending-refs')
    ).buildExcerptMediaPendingRefs({
      ownerId: OWNER,
      memoryItemId: ITEM,
      selectedText: '![a](https://cdn.example.com/gone.png)',
      nowIso: NOW
    })
    const ref = {
      ...built[0]!,
      status: 'failed' as const,
      failureCode: 'gone' as const,
      attemptCount: 3,
      nextRetryAt: null
    }
    await memoryMediaRepository.putRefsMany([ref])
    await writeExcerptMediaRepairInventoryCache({
      ownerId: OWNER,
      vaultRevision: 1,
      excerptCount: 3,
      imageCount: 5,
      scannedAt: NOW,
      mediaMetaFingerprint: { blobCount: 0, totalBytes: 0, updatedAt: '' }
    })
    await writeExcerptMediaRepairJob({
      jobId: 'job-fail-nonzero',
      ownerId: OWNER,
      status: 'running',
      trackedRefIds: [ref.id],
      startedAt: NOW,
      updatedAt: NOW
    })

    const progress = await getExcerptMediaRepairProgress()
    expect(progress.status).toBe('completed')
    expect(progress.failed).toBe(1)
    expect(progress.remaining).toBe(0)

    const cache = await readExcerptMediaRepairInventoryCache()
    // 有失败缺口：不得硬写 excerptCount/imageCount 为 0
    if (cache) {
      expect(cache.excerptCount).not.toBe(0)
      expect(cache.imageCount).not.toBe(0)
    }
  })

  it('用量与 meta 一致；超 500MB 显示 soft warn', async () => {
    await putExcerpt('body for soft quota')
    const over = MEMORY_MEDIA_SOFT_QUOTA_BYTES + 2048
    const sha = 'd'.repeat(64)
    const blob: MemoryMediaBlobRecord = {
      id: buildMemoryMediaBlobId(OWNER, sha),
      ownerId: OWNER,
      sha256: sha,
      mimeType: 'image/png',
      byteSize: over,
      width: 10,
      height: 10,
      originalByteSize: over,
      originalMimeType: 'image/png',
      encodedKind: 'png',
      isAnimated: false,
      hasAlpha: false,
      thumbByteSize: 0,
      thumbWidth: 0,
      thumbHeight: 0,
      thumbMimeType: null,
      createdAt: NOW,
      lastAccessedAt: NOW,
      bytes: new ArrayBuffer(8),
      thumbBytes: null
    }
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob,
      refs: [
        {
          id: `${OWNER}\0${ITEM}\0mddeadbeefdeadbe`,
          ownerId: OWNER,
          memoryItemId: ITEM,
          refKey: 'mddeadbeefdeadbe',
          sourceKind: 'markdown_image',
          sourceUrl: 'https://cdn.example.com/big.png',
          sourceUrlHash: sha,
          urlLooksSigned: false,
          alt: '',
          status: 'ready',
          blobSha256: sha,
          failureCode: null,
          firstFrameOnly: false,
          attemptCount: 1,
          lastAttemptAt: NOW,
          nextRetryAt: null,
          createdAt: NOW,
          updatedAt: NOW
        }
      ]
    })

    const usage = await getMemoryMediaUsage()
    expect(usage.blobCount).toBe(1)
    expect(usage.totalBytes).toBe(over)
    expect(usage.overSoftQuota).toBe(true)
    expect(usage.softQuotaBytes).toBe(MEMORY_MEDIA_SOFT_QUOTA_BYTES)
    expect(usage.softQuotaWarnedAt).not.toBeNull()
  })

  it('清预览缓存返回 cleared 且不动媒体表', async () => {
    await putExcerpt('body keeps media')
    const sha = 'e'.repeat(64)
    const blob: MemoryMediaBlobRecord = {
      id: buildMemoryMediaBlobId(OWNER, sha),
      ownerId: OWNER,
      sha256: sha,
      mimeType: 'image/png',
      byteSize: 128,
      width: 8,
      height: 8,
      originalByteSize: 128,
      originalMimeType: 'image/png',
      encodedKind: 'png',
      isAnimated: false,
      hasAlpha: false,
      thumbByteSize: 0,
      thumbWidth: 0,
      thumbHeight: 0,
      thumbMimeType: null,
      createdAt: NOW,
      lastAccessedAt: NOW,
      bytes: new ArrayBuffer(8),
      thumbBytes: null
    }
    await memoryMediaRepository.putBlobWithRefsAtomic({
      blob,
      refs: [
        {
          id: `${OWNER}\0${ITEM}\0mdkeepmedia000001`,
          ownerId: OWNER,
          memoryItemId: ITEM,
          refKey: 'mdkeepmedia000001',
          sourceKind: 'markdown_image',
          sourceUrl: 'https://cdn.example.com/keep.png',
          sourceUrlHash: sha,
          urlLooksSigned: false,
          alt: '',
          status: 'ready',
          blobSha256: sha,
          failureCode: null,
          firstFrameOnly: false,
          attemptCount: 1,
          lastAttemptAt: NOW,
          nextRetryAt: null,
          createdAt: NOW,
          updatedAt: NOW
        }
      ]
    })

    const previewBlob = new Blob([new Uint8Array(40)], { type: 'image/jpeg' })
    await pagePreviewRepository.putRecord({
      id: buildPagePreviewId(OWNER, 'https://example.com/preview-a'),
      ownerId: OWNER,
      urlKey: 'https://example.com/preview-a',
      blob: previewBlob,
      byteSize: previewBlob.size,
      width: 320,
      height: 200,
      capturedAt: NOW,
      lastShownAt: NOW,
      source: 'capture'
    })
    await pagePreviewRepository.putRecord({
      id: buildPagePreviewId(OWNER, 'https://example.com/preview-b'),
      ownerId: OWNER,
      urlKey: 'https://example.com/preview-b',
      blob: previewBlob,
      byteSize: previewBlob.size,
      width: 320,
      height: 200,
      capturedAt: NOW,
      lastShownAt: NOW,
      source: 'capture'
    })

    const beforeMeta = await memoryMediaRepository.getMeta(OWNER)
    expect(beforeMeta?.blobCount).toBe(1)
    expect(await pagePreviewRepository.listByOwner(OWNER)).toHaveLength(2)

    const result = await clearPagePreviewCacheForCurrentOwner()
    expect(result.cleared).toBe(2)
    expect(await pagePreviewRepository.listByOwner(OWNER)).toHaveLength(0)

    const afterMeta = await memoryMediaRepository.getMeta(OWNER)
    expect(afterMeta?.blobCount).toBe(beforeMeta?.blobCount)
    expect(afterMeta?.totalBytes).toBe(beforeMeta?.totalBytes)
    const refs = await memoryMediaRepository.listRefsByItem(OWNER, ITEM)
    expect(refs).toHaveLength(1)
    expect(await memoryMediaRepository.getBlob(OWNER, sha)).not.toBeNull()
  })
})
