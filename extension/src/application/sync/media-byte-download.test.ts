/**
 * 云字节下拉：门禁软退须放回 cloud_pending，禁止卡 cloud_fetching。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const getSyncPrefsMock = vi.hoisted(() => vi.fn())
const getPrivacyPrefsMock = vi.hoisted(() => vi.fn())
const isProMock = vi.hoisted(() => vi.fn())
const getDeviceSessionMock = vi.hoisted(() => vi.fn())
const releaseMock = vi.hoisted(() => vi.fn())
const markFailedMock = vi.hoisted(() => vi.fn())
const getBlobMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: (...args: unknown[]) => getSyncPrefsMock(...args)
}))
vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  getPrivacyPrefs: (...args: unknown[]) => getPrivacyPrefsMock(...args)
}))
vi.mock('@/infrastructure/identity/subscription-service', () => ({
  isProActiveFromSnapshot: (...args: unknown[]) => isProMock(...args)
}))
vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: (...args: unknown[]) => getDeviceSessionMock(...args)
}))
vi.mock('@/infrastructure/indexeddb/memory-media-repository', () => ({
  memoryMediaRepository: {
    releaseCloudFetchingToPending: (...args: unknown[]) => releaseMock(...args),
    markCloudRefFailed: (...args: unknown[]) => markFailedMock(...args),
    getBlob: (...args: unknown[]) => getBlobMock(...args),
    commitCloudDownloadedBlob: vi.fn()
  }
}))
vi.mock('@/infrastructure/messaging/media-sync-api-client', () => ({
  presignMediaGet: vi.fn()
}))
vi.mock('@/infrastructure/sync/media-sync-probe', () => ({
  recordExtensionMediaSyncProbe: vi.fn()
}))

import { downloadCloudMediaRef } from '@/application/sync/media-byte-download'
import type { MemoryMediaRefRecord } from '@/infrastructure/indexeddb/memory-media-types'

const REF: MemoryMediaRefRecord = {
  id: 'o\0i\0mdabc',
  ownerId: 'o',
  memoryItemId: 'i',
  refKey: 'mdabc',
  sourceKind: 'markdown_image',
  sourceUrl: 'https://cdn.example/a.png',
  sourceUrlHash: 'h'.repeat(32),
  urlLooksSigned: false,
  alt: '',
  status: 'cloud_fetching',
  blobSha256: 'b'.repeat(64),
  failureCode: null,
  firstFrameOnly: false,
  attemptCount: 1,
  lastAttemptAt: '2026-12-25T00:00:00.000Z',
  nextRetryAt: null,
  createdAt: '2026-12-25T00:00:00.000Z',
  updatedAt: '2026-12-25T00:00:00.000Z',
  deletedAt: null
}

describe('downloadCloudMediaRef 门禁软退', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    releaseMock.mockResolvedValue(undefined)
    markFailedMock.mockResolvedValue(undefined)
  })

  it('未 ack 图片隐私 → release 回 pending + retry', async () => {
    getSyncPrefsMock.mockResolvedValue({ enabled: true })
    getPrivacyPrefsMock.mockResolvedValue({ noticeAckedVersion: 6 })
    isProMock.mockResolvedValue(true)
    getDeviceSessionMock.mockResolvedValue({ deviceToken: 'ydt_x' })

    const outcome = await downloadCloudMediaRef(REF)
    expect(outcome).toBe('retry')
    expect(releaseMock).toHaveBeenCalledWith(REF.id)
    expect(markFailedMock).not.toHaveBeenCalled()
  })

  it('同步关闭 → release 回 pending', async () => {
    getSyncPrefsMock.mockResolvedValue({ enabled: false })
    getPrivacyPrefsMock.mockResolvedValue({ noticeAckedVersion: 7 })
    isProMock.mockResolvedValue(true)

    const outcome = await downloadCloudMediaRef(REF)
    expect(outcome).toBe('retry')
    expect(releaseMock).toHaveBeenCalledWith(REF.id)
  })
})
