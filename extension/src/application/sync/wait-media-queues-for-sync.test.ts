import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const collectMediaUploadWorkMock = vi.hoisted(() => vi.fn())
const uploadMediaVariantMock = vi.hoisted(() => vi.fn())
const pushPendingMediaRefsMock = vi.hoisted(() => vi.fn())
const runMediaRefPullRoundMock = vi.hoisted(() => vi.fn())
const listRefsByOwnerMock = vi.hoisted(() => vi.fn())
const claimCloudPendingRefsMock = vi.hoisted(() => vi.fn())
const downloadCloudMediaRefMock = vi.hoisted(() => vi.fn())
const getSyncPrefsMock = vi.hoisted(() => vi.fn())
const patchSyncPrefsMock = vi.hoisted(() => vi.fn())
const getAccountBindingMock = vi.hoisted(() => vi.fn())
const getPrivacyPrefsMock = vi.hoisted(() => vi.fn())
const isProActiveMock = vi.hoisted(() => vi.fn())
const snapshotUploadingMock = vi.hoisted(() => vi.fn())

vi.mock('@/application/sync/media-byte-sync', () => ({
  clearMediaUploadBackoffForUserRetry: vi.fn(async () => undefined),
  collectMediaUploadWork: collectMediaUploadWorkMock,
  isMediaQuotaBlocked: vi.fn(() => false),
  pushPendingMediaRefs: pushPendingMediaRefsMock,
  uploadMediaVariant: uploadMediaVariantMock
}))

vi.mock('@/application/sync/media-byte-sync-pull', () => ({
  runMediaRefPullRound: runMediaRefPullRoundMock
}))

vi.mock('@/application/sync/media-byte-download', () => ({
  downloadCloudMediaRef: downloadCloudMediaRefMock
}))

vi.mock('@/infrastructure/indexeddb/memory-media-repository', () => ({
  memoryMediaRepository: {
    listRefsByOwner: listRefsByOwnerMock,
    claimCloudPendingRefs: claimCloudPendingRefsMock
  }
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: getSyncPrefsMock,
  patchSyncPrefs: patchSyncPrefsMock
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock
}))

vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  getPrivacyPrefs: getPrivacyPrefsMock
}))

vi.mock('@/infrastructure/identity/subscription-service', () => ({
  isProActiveFromSnapshot: isProActiveMock
}))

vi.mock('@/application/sync/media-upload-queue', () => ({
  kickMediaUploadQueue: vi.fn(),
  scheduleMediaUploadAlarm: vi.fn(),
  snapshotMediaUploadingSha256: snapshotUploadingMock
}))

vi.mock('@/application/sync/media-download-queue', () => ({
  kickMediaDownloadQueue: vi.fn(),
  scheduleMediaDownloadAlarm: vi.fn()
}))

import {
  waitMediaQueuesForUserSync,
  type WaitMediaQueuesForSyncOptions
} from '@/application/sync/wait-media-queues-for-sync'

const OWNER = 'acct-1'

function baseOptions(
  overrides?: Partial<WaitMediaQueuesForSyncOptions>
): WaitMediaQueuesForSyncOptions {
  return {
    ownerId: OWNER,
    timeoutMs: 5_000,
    ...overrides
  }
}

describe('waitMediaQueuesForUserSync', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getAccountBindingMock.mockResolvedValue({ accountId: OWNER })
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      mediaPushBackoff: undefined,
      mediaPullBackoff: undefined
    })
    getPrivacyPrefsMock.mockResolvedValue({ noticeAckedVersion: 7 })
    isProActiveMock.mockResolvedValue(true)
    snapshotUploadingMock.mockReturnValue(new Set())
    listRefsByOwnerMock.mockResolvedValue([])
    claimCloudPendingRefsMock.mockResolvedValue([])
    uploadMediaVariantMock.mockResolvedValue('ok')
    downloadCloudMediaRefMock.mockResolvedValue('ok')
    pushPendingMediaRefsMock.mockResolvedValue(undefined)
    runMediaRefPullRoundMock.mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('无待传工作 → 立即 ok', async () => {
    collectMediaUploadWorkMock.mockResolvedValue([])
    const result = await waitMediaQueuesForUserSync(baseOptions())
    expect(result.ok).toBe(true)
    expect(runMediaRefPullRoundMock).toHaveBeenCalled()
  })

  it('上传排空后 ok，onProgress 有分母', async () => {
    const onProgress = vi.fn()
    let pendingUpload = true
    collectMediaUploadWorkMock.mockImplementation(async (_o: string, limit: number) => {
      const item = { ownerId: OWNER, sha256: 'a', variant: 'web' as const }
      if (limit >= 10_000) {
        return pendingUpload ? [item] : []
      }
      if (pendingUpload && limit === 2) {
        pendingUpload = false
        return [item]
      }
      return []
    })
    const result = await waitMediaQueuesForUserSync(baseOptions({ onProgress }))
    expect(result.ok).toBe(true)
    expect(uploadMediaVariantMock).toHaveBeenCalledOnce()
    expect(onProgress).toHaveBeenCalled()
    const lastCall = onProgress.mock.calls.at(-1)
    expect(lastCall?.[1]).toBeGreaterThan(0)
  })

  it('退避态仍有待传：用户排空忽略退避门禁并尝试上传', async () => {
    const future = new Date(Date.now() + 3600_000).toISOString()
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      mediaPushBackoff: {
        nextRetryAt: future,
        attemptCount: 2,
        lastErrorCode: 'r2_put_failed_403'
      },
      mediaPullBackoff: undefined
    })
    let pendingUpload = true
    collectMediaUploadWorkMock.mockImplementation(
      async (_owner: string, limit: number, opts?: { bypassMediaPushBackoff?: boolean }) => {
        const item = { ownerId: OWNER, sha256: 'a', variant: 'web' as const }
        if (limit >= 10_000) {
          return pendingUpload ? [item] : []
        }
        if (opts?.bypassMediaPushBackoff === true && pendingUpload && limit === 2) {
          pendingUpload = false
          return [item]
        }
        return []
      }
    )
    uploadMediaVariantMock.mockResolvedValue('ok')
    const result = await waitMediaQueuesForUserSync(baseOptions())
    expect(result.ok).toBe(true)
    expect(uploadMediaVariantMock).toHaveBeenCalled()
  })

  it('上传全 retry → pending_after_errors 且带出 lastErrorCode', async () => {
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      mediaPushBackoff: {
        lastErrorCode: 'r2_put_InvalidArgument',
        attemptCount: 1,
        nextRetryAt: ''
      },
      mediaPullBackoff: undefined
    })
    const stuck = { ownerId: OWNER, sha256: 'a', variant: 'web' as const }
    collectMediaUploadWorkMock.mockImplementation(async (_o: string, limit: number) => {
      if (limit >= 10_000) {
        return [stuck]
      }
      return [stuck]
    })
    uploadMediaVariantMock.mockResolvedValue('retry')
    const result = await waitMediaQueuesForUserSync(baseOptions())
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toBe('pending_after_errors')
    }
    expect(uploadMediaVariantMock).toHaveBeenCalledOnce()
    if (!result.ok) {
      expect(result.lastErrorCode).toBe('r2_put_InvalidArgument')
    }
  })

  it('超时且仍有剩余 → timeout 且不假成功', async () => {
    const stuck = { ownerId: OWNER, sha256: 'a', variant: 'web' as const }
    collectMediaUploadWorkMock.mockImplementation(async (_o: string, limit: number) => {
      if (limit >= 10_000) {
        return [stuck]
      }
      return [stuck]
    })
    const result = await waitMediaQueuesForUserSync(baseOptions({ timeoutMs: 80 }))
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.reason).toBe('timeout')
      expect(result.remaining).toBeGreaterThan(0)
    }
  })
})
