import 'fake-indexeddb/auto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { buildExcerptMediaPendingRefs } from '@/application/memory/build-excerpt-media-pending-refs'
import {
  kickExcerptMediaQueue,
  recoverExcerptMediaQueueOnStartup,
  resetExcerptMediaQueueForTests
} from '@/application/memory/excerpt-media-queue'
import * as processRefMod from '@/application/memory/excerpt-media-process-ref'
import { processExcerptMediaRef } from '@/application/memory/excerpt-media-process-ref'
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
  buildMemoryMediaRefId,
  type MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'
import { makeTinyPngBytes } from '@/infrastructure/media/image-fixtures'

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ITEM = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const NOW = '2026-12-14T10:00:00.000Z'

const localProfile: LocalProfile = {
  localProfileId: OWNER,
  createdAt: NOW,
  schemaVersion: 1
}

type StorageMap = Record<string, unknown>

function createChromeStorageMock(initial: StorageMap = {}) {
  const store: StorageMap = { ...initial }
  return {
    storage: {
      local: {
        get: vi.fn(async (keys: string | string[] | Record<string, unknown>) => {
          if (typeof keys === 'string') {
            return { [keys]: store[keys] }
          }
          if (Array.isArray(keys)) {
            const out: StorageMap = {}
            for (const key of keys) {
              out[key] = store[key]
            }
            return out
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
        })
      }
    },
    alarms: {
      create: vi.fn(async () => undefined),
      get: vi.fn(async () => undefined),
      clear: vi.fn(async () => true),
      onAlarm: { addListener: vi.fn() }
    }
  }
}

async function putActiveExcerpt(id = ITEM): Promise<void> {
  await initializeMemoryDatabase()
  const item = createTextExcerptMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: OWNER,
    payload: {
      selectedText: 'hello ![x](https://cdn.example.com/a.png)',
      pageTitle: ''
    },
    captureEntry: 'manual'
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

describe('excerpt media queue', () => {
  beforeEach(async () => {
    resetExcerptMediaQueueForTests()
    resetMemoryDatabaseInitializationForTests()
    vi.stubGlobal('chrome', createChromeStorageMock({ [LOCAL_PROFILE_STORAGE_KEY]: localProfile }))
    for (const database of await indexedDB.databases()) {
      if (database.name) {
        indexedDB.deleteDatabase(database.name)
      }
    }
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('http 图入队为 blocked，处理路径不发请求', async () => {
    const refs = await buildExcerptMediaPendingRefs({
      ownerId: OWNER,
      memoryItemId: ITEM,
      selectedText: '![x](http://cdn.example.com/a.png)',
      nowIso: NOW
    })
    expect(refs[0]?.status).toBe('blocked_unsafe')
    expect(refs[0]?.failureCode).toBe('http_not_auto_fetched')
    const fetchImpl = vi.fn()
    const forced: MemoryMediaRefRecord = {
      ...refs[0]!,
      status: 'fetching',
      attemptCount: 1
    }
    const result = await processExcerptMediaRef(forced, {
      fetchImpl: fetchImpl as unknown as typeof fetch
    })
    expect(result.outcome === 'failed' || result.outcome === 'blocked').toBe(true)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('保存不等抓取：putRefs 后立即返回；队列异步落库', async () => {
    stubImageDecodeApis()
    await putActiveExcerpt()
    const refs = await buildExcerptMediaPendingRefs({
      ownerId: OWNER,
      memoryItemId: ITEM,
      selectedText: '![x](https://cdn.example.com/a.png)',
      nowIso: NOW
    })
    const written = await memoryMediaRepository.putRefsMany(refs)
    expect(written).toBe(1)
    expect(refs[0]?.status).toBe('pending')

    const pngCopy = Uint8Array.from(makeTinyPngBytes())
    const fetchImpl = vi.fn(async () => new Response(new Blob([pngCopy]), { status: 200 }))

    kickExcerptMediaQueue({ fetchImpl: fetchImpl as unknown as typeof fetch })
    await vi.waitFor(
      async () => {
        const list = await memoryMediaRepository.listRefsByItem(OWNER, ITEM)
        expect(list[0]?.status).toBe('ready')
      },
      { timeout: 5000 }
    )
    expect(fetchImpl).toHaveBeenCalled()
    const ready = (await memoryMediaRepository.listRefsByItem(OWNER, ITEM))[0]
    expect(ready?.blobSha256).toMatch(/^[a-f0-9]{64}$/)
    const blob = await memoryMediaRepository.getBlob(OWNER, ready!.blobSha256!)
    expect(blob).not.toBeNull()
  })

  it('SW 重启：stale fetching 复位为 pending 并可续跑', async () => {
    stubImageDecodeApis()
    await putActiveExcerpt()
    const refs = await buildExcerptMediaPendingRefs({
      ownerId: OWNER,
      memoryItemId: ITEM,
      selectedText: '![x](https://cdn.example.com/a.png)',
      nowIso: NOW
    })
    const stale: MemoryMediaRefRecord = {
      ...refs[0]!,
      status: 'fetching',
      lastAttemptAt: '2020-01-01T00:00:00.000Z',
      attemptCount: 1,
      updatedAt: '2020-01-01T00:00:00.000Z'
    }
    await memoryMediaRepository.putRefsMany([stale])

    // 先 stub 全局 fetch，避免 recover 踢队列时打真网
    const pngCopy = Uint8Array.from(makeTinyPngBytes())
    const fetchImpl = vi.fn(async () => new Response(new Blob([pngCopy]), { status: 200 }))
    vi.stubGlobal('fetch', fetchImpl)

    await recoverExcerptMediaQueueOnStartup()
    const after = await memoryMediaRepository.getRef(
      buildMemoryMediaRefId(OWNER, ITEM, stale.refKey)
    )
    // recover 复位后立即踢队列 → fetching 或已 ready
    expect(['pending', 'fetching', 'ready']).toContain(after?.status)

    await vi.waitFor(
      async () => {
        const list = await memoryMediaRepository.listRefsByItem(OWNER, ITEM)
        expect(list[0]?.status).toBe('ready')
      },
      { timeout: 5000 }
    )
    expect(fetchImpl).toHaveBeenCalled()
  })

  it('首抓网错后闹钟重领第 2 次成功', async () => {
    stubImageDecodeApis()
    await putActiveExcerpt()
    const refs = await buildExcerptMediaPendingRefs({
      ownerId: OWNER,
      memoryItemId: ITEM,
      selectedText: '![x](https://cdn.example.com/a.png)',
      nowIso: NOW
    })
    await memoryMediaRepository.putRefsMany(refs)
    const refId = buildMemoryMediaRefId(OWNER, ITEM, refs[0]!.refKey)

    let calls = 0
    const pngCopy = Uint8Array.from(makeTinyPngBytes())
    const fetchImpl = vi.fn(async () => {
      calls += 1
      if (calls === 1) {
        throw new TypeError('Failed to fetch')
      }
      return new Response(new Blob([pngCopy]), { status: 200 })
    })

    kickExcerptMediaQueue({ fetchImpl: fetchImpl as unknown as typeof fetch })
    await vi.waitFor(
      async () => {
        const afterFail = await memoryMediaRepository.getRef(refId)
        expect(afterFail?.status).toBe('pending')
        expect(afterFail?.failureCode).toBe('network_retryable')
        expect(afterFail?.attemptCount).toBe(1)
        expect(afterFail?.nextRetryAt).toBeTruthy()
      },
      { timeout: 5000 }
    )

    const failed = await memoryMediaRepository.getRef(refId)
    expect(failed).not.toBeNull()
    // 模拟退避到期：把 nextRetryAt 拨到过去，再踢队列（闹钟路径）
    await memoryMediaRepository.putRefsMany([
      {
        ...failed!,
        nextRetryAt: '2000-01-01T00:00:00.000Z'
      }
    ])

    kickExcerptMediaQueue({ fetchImpl: fetchImpl as unknown as typeof fetch })
    await vi.waitFor(
      async () => {
        const ready = await memoryMediaRepository.getRef(refId)
        expect(ready?.status).toBe('ready')
        expect(ready?.attemptCount).toBe(2)
      },
      { timeout: 5000 }
    )
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('删除竞态：软删后不写 blob', async () => {
    await putActiveExcerpt()
    const refs = await buildExcerptMediaPendingRefs({
      ownerId: OWNER,
      memoryItemId: ITEM,
      selectedText: '![x](https://cdn.example.com/a.png)',
      nowIso: NOW
    })
    const fetching: MemoryMediaRefRecord = {
      ...refs[0]!,
      status: 'fetching',
      attemptCount: 1,
      lastAttemptAt: NOW
    }
    await memoryMediaRepository.putRefsMany([fetching])

    await indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readwrite', async tx => {
      const store = tx.objectStore(MEMORY_ITEM_STORE)
      const raw = await requestToPromise(store.get(ITEM))
      if (raw && typeof raw === 'object') {
        await requestToPromise(store.put({ ...raw, deletedAt: NOW }))
      }
    })

    const result = await memoryMediaRepository.putBlobWithRefsIfItemAlive({
      blob: {
        id: `${OWNER}\0${'a'.repeat(64)}`,
        ownerId: OWNER,
        sha256: 'a'.repeat(64),
        mimeType: 'image/png',
        byteSize: 4,
        width: 1,
        height: 1,
        originalByteSize: 4,
        originalMimeType: 'image/png',
        encodedKind: 'original',
        isAnimated: false,
        hasAlpha: false,
        thumbByteSize: 0,
        thumbWidth: 0,
        thumbHeight: 0,
        thumbMimeType: null,
        createdAt: NOW,
        lastAccessedAt: NOW,
        bytes: new Uint8Array([1, 2, 3, 4]).buffer,
        thumbBytes: null
      },
      refs: [{ ...fetching, firstFrameOnly: false }],
      memoryItemStoreName: MEMORY_ITEM_STORE
    })
    expect(result.committed).toBe(false)
    const blob = await memoryMediaRepository.getBlob(OWNER, 'a'.repeat(64))
    expect(blob).toBeNull()
  })

  it('队列 catch 有界重试：attemptCount 耗尽后 nextRetryAt=null 终态 failed', async () => {
    await putActiveExcerpt()
    const refs = await buildExcerptMediaPendingRefs({
      ownerId: OWNER,
      memoryItemId: ITEM,
      selectedText: '![x](https://cdn.example.com/a.png)',
      nowIso: NOW
    })
    // 认领后 attemptCount 2→3；nextRetryIso(3) 耗尽 → null
    const pending: MemoryMediaRefRecord = {
      ...refs[0]!,
      status: 'pending',
      attemptCount: 2,
      nextRetryAt: null,
      lastAttemptAt: NOW
    }
    await memoryMediaRepository.putRefsMany([pending])
    const refId = buildMemoryMediaRefId(OWNER, ITEM, pending.refKey)

    const spy = vi
      .spyOn(processRefMod, 'processExcerptMediaRef')
      .mockRejectedValue(new Error('forced_process_throw'))

    kickExcerptMediaQueue()

    await vi.waitFor(
      async () => {
        const after = await memoryMediaRepository.getRef(refId)
        expect(after?.status).toBe('failed')
        expect(after?.nextRetryAt).toBeNull()
        expect(after?.failureCode).toBe('network_retryable')
      },
      { timeout: 5000 }
    )
    spy.mockRestore()
  })
})
