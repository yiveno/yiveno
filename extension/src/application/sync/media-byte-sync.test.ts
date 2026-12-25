import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const getSyncPrefsMock = vi.hoisted(() => vi.fn())
const patchSyncPrefsMock = vi.hoisted(() => vi.fn())
const getPrivacyPrefsMock = vi.hoisted(() => vi.fn())
const getDeviceSessionMock = vi.hoisted(() => vi.fn())
const isProMock = vi.hoisted(() => vi.fn())
const presignMock = vi.hoisted(() => vi.fn())
const confirmMock = vi.hoisted(() => vi.fn())
const pushRefsMock = vi.hoisted(() => vi.fn())
const getBlobMock = vi.hoisted(() => vi.fn())
const listBlobsMock = vi.hoisted(() => vi.fn())
const listRefsMock = vi.hoisted(() => vi.fn())
const markUploadedMock = vi.hoisted(() => vi.fn())
const harvestMock = vi.hoisted(() => vi.fn())
const clearBackoffFieldsMock = vi.hoisted(() => vi.fn(async () => ({ enabled: true })))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: (...args: unknown[]) => getSyncPrefsMock(...args),
  patchSyncPrefs: (...args: unknown[]) => patchSyncPrefsMock(...args),
  clearMediaSyncBackoffFieldsInPrefs: () => clearBackoffFieldsMock()
}))
vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  getPrivacyPrefs: (...args: unknown[]) => getPrivacyPrefsMock(...args)
}))
vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: (...args: unknown[]) => getDeviceSessionMock(...args)
}))
vi.mock('@/infrastructure/identity/subscription-service', () => ({
  isProActiveFromSnapshot: (...args: unknown[]) => isProMock(...args)
}))
vi.mock('@/infrastructure/messaging/media-sync-api-client', () => ({
  presignMediaPut: (...args: unknown[]) => presignMock(...args),
  confirmMediaUpload: (...args: unknown[]) => confirmMock(...args),
  pushMediaRefs: (...args: unknown[]) => pushRefsMock(...args)
}))
vi.mock('@/infrastructure/indexeddb/memory-media-repository', () => ({
  memoryMediaRepository: {
    getBlob: (...args: unknown[]) => getBlobMock(...args),
    listBlobsByOwner: (...args: unknown[]) => listBlobsMock(...args),
    listRefsByOwner: (...args: unknown[]) => listRefsMock(...args),
    markCloudVariantUploaded: (...args: unknown[]) => markUploadedMock(...args),
    clearCloudUploadMarkersForOwner: vi.fn(),
    harvestTombstonedRefs: (...args: unknown[]) => harvestMock(...args)
  }
}))

import {
  collectMediaUploadWork,
  pushPendingMediaRefs,
  resetLocalMediaSyncState,
  resetMediaQuotaBlockedForTests,
  uploadMediaVariant
} from '@/application/sync/media-byte-sync'
import {
  resetExtensionMediaSyncProbeForTests,
  snapshotExtensionMediaSyncProbeCounts
} from '@/infrastructure/sync/media-sync-probe'

const OWNER = '00000000-0000-4000-8000-000000000101'
const SHA = 'a'.repeat(64)

describe('media-byte-sync', () => {
  beforeEach(() => {
    resetMediaQuotaBlockedForTests()
    resetExtensionMediaSyncProbeForTests()
    getSyncPrefsMock.mockResolvedValue({ enabled: true })
    getPrivacyPrefsMock.mockResolvedValue({ noticeAckedVersion: 7 })
    isProMock.mockResolvedValue(true)
    getDeviceSessionMock.mockResolvedValue({ deviceToken: 'ydt_' + 'b'.repeat(64) })
    listRefsMock.mockResolvedValue([
      {
        id: 'r1',
        ownerId: OWNER,
        memoryItemId: '00000000-0000-4000-8000-000000000201',
        refKey: 'k',
        status: 'ready',
        blobSha256: SHA,
        deletedAt: null,
        updatedAt: '2026-12-24T02:00:00.000Z'
      }
    ])
    listBlobsMock.mockResolvedValue([
      {
        ownerId: OWNER,
        sha256: SHA,
        bytes: new ArrayBuffer(8),
        encodedKind: 'webp',
        mimeType: 'image/webp',
        originalMimeType: 'image/png',
        cloudUploadedWebAt: null,
        cloudUploadedOrigAt: null
      }
    ])
    getBlobMock.mockResolvedValue({
      ownerId: OWNER,
      sha256: SHA,
      bytes: new ArrayBuffer(8),
      encodedKind: 'webp',
      mimeType: 'image/webp',
      originalMimeType: 'image/png'
    })
    presignMock.mockResolvedValue({
      url: 'https://x.r2.cloudflarestorage.com/o',
      headers: {}
    })
    confirmMock.mockResolvedValue({ byteSize: 8 })
    global.fetch = vi.fn(async () => new Response(null, { status: 200 })) as typeof fetch
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('未 ack v7 → 零上传工作项', async () => {
    getPrivacyPrefsMock.mockResolvedValue({ noticeAckedVersion: 6 })
    const work = await collectMediaUploadWork(OWNER, 2)
    expect(work).toEqual([])
  })

  it('mediaPushBackoff 未到期 → 零上传工作项', async () => {
    const future = new Date(Date.now() + 60 * 60_000).toISOString()
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      mediaPushBackoff: { nextRetryAt: future, attemptCount: 2, lastErrorCode: 'r2_put_failed_403' }
    })
    const work = await collectMediaUploadWork(OWNER, 2)
    expect(work).toEqual([])
  })

  it('bypassMediaPushBackoff → 退避态仍收集工作项', async () => {
    const future = new Date(Date.now() + 60 * 60_000).toISOString()
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      mediaPushBackoff: { nextRetryAt: future, attemptCount: 2, lastErrorCode: 'r2_put_failed_403' }
    })
    const work = await collectMediaUploadWork(OWNER, 2, { bypassMediaPushBackoff: true })
    expect(work.length).toBe(1)
  })

  it('PUT R2 零自定义头', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 200 }))
    global.fetch = fetchMock as typeof fetch
    await uploadMediaVariant({ ownerId: OWNER, sha256: SHA, variant: 'web' })
    expect(fetchMock).toHaveBeenCalled()
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(init.method).toBe('PUT')
    expect(init.headers).toBeUndefined()
  })

  it('PUT 403 写入可归因 lastErrorCode 且 upload_failed 探针带 reasonCode', async () => {
    global.fetch = vi.fn(
      async () => new Response('<Error><Code>SignatureDoesNotMatch</Code></Error>', { status: 403 })
    ) as typeof fetch
    const outcome = await uploadMediaVariant({ ownerId: OWNER, sha256: SHA, variant: 'web' })
    expect(outcome).toBe('retry')
    expect(confirmMock).not.toHaveBeenCalled()
    expect(patchSyncPrefsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        mediaPushBackoff: expect.objectContaining({
          lastErrorCode: 'r2_put_SignatureDoesNotMatch'
        })
      })
    )
    expect(snapshotExtensionMediaSyncProbeCounts().upload_failed).toBe(1)
  })

  it('上传顺序：先 web，confirm 后写标记', async () => {
    global.fetch = vi.fn(async () => new Response(null, { status: 200 })) as typeof fetch
    const outcome = await uploadMediaVariant({ ownerId: OWNER, sha256: SHA, variant: 'web' })
    expect(outcome).toBe('ok')
    expect(presignMock).toHaveBeenCalled()
    expect(confirmMock).toHaveBeenCalled()
    expect(markUploadedMock).toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'web', sha256: SHA })
    )
  })

  it('P1-2：ref push 升序连续前缀推进水位', async () => {
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      mediaRefLastPushedAt: '2026-12-24T00:00:00.000Z'
    })
    listRefsMock.mockResolvedValue([
      {
        id: 'r-tomb',
        ownerId: OWNER,
        memoryItemId: '202',
        refKey: 't',
        status: 'ready',
        blobSha256: SHA,
        deletedAt: '2026-12-24T01:30:00.000Z',
        updatedAt: '2026-12-24T01:00:00.000Z'
      },
      {
        id: 'r-live',
        ownerId: OWNER,
        memoryItemId: '201',
        refKey: 'k',
        status: 'ready',
        blobSha256: SHA,
        deletedAt: null,
        updatedAt: '2026-12-24T03:00:00.000Z'
      }
    ])
    listBlobsMock.mockResolvedValue([
      {
        ownerId: OWNER,
        sha256: SHA,
        bytes: new ArrayBuffer(8),
        encodedKind: 'webp',
        mimeType: 'image/webp',
        originalMimeType: 'image/png',
        cloudUploadedWebAt: '2026-12-24T02:00:00.000Z',
        cloudUploadedOrigAt: null
      }
    ])
    await pushPendingMediaRefs(OWNER)
    const pushedOrder = (pushRefsMock.mock.calls[0]![1] as Array<{ updatedAt: string }>).map(
      p => p.updatedAt
    )
    expect(pushedOrder).toEqual(['2026-12-24T01:30:00.000Z', '2026-12-24T03:00:00.000Z'])
    expect(patchSyncPrefsMock).toHaveBeenCalledWith({
      mediaRefLastPushedAt: '2026-12-24T03:00:00.000Z'
    })
  })

  it('resetLocalMediaSyncState 清水位与标记', async () => {
    await resetLocalMediaSyncState(OWNER)
    expect(clearBackoffFieldsMock).toHaveBeenCalled()
    expect(patchSyncPrefsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        mediaRefLastPushedAt: undefined
      })
    )
  })
})
