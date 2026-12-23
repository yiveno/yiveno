import { beforeEach, describe, expect, it, vi } from 'vitest'

const pullMock = vi.hoisted(() => vi.fn())
const patchMock = vi.hoisted(() => vi.fn())
const getSyncPrefsMock = vi.hoisted(() => vi.fn())
const upsertMock = vi.hoisted(() => vi.fn())
const kickDownloadMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/messaging/media-sync-api-client', () => ({
  pullMediaRefs: (...args: unknown[]) => pullMock(...args)
}))
vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: (...args: unknown[]) => getSyncPrefsMock(...args),
  patchSyncPrefs: (...args: unknown[]) => patchMock(...args)
}))
vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  getPrivacyPrefs: vi.fn(async () => ({ noticeAckedVersion: 7 }))
}))
vi.mock('@/infrastructure/identity/subscription-service', () => ({
  isProActiveFromSnapshot: vi.fn(async () => true)
}))
vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: vi.fn(async () => ({ deviceToken: 'ydt_x' }))
}))
vi.mock('@/infrastructure/indexeddb/memory-media-repository', () => ({
  memoryMediaRepository: {
    upsertCloudPendingRefWithStub: (...args: unknown[]) => upsertMock(...args),
    applyRemoteMediaRefTombstone: vi.fn(async () => true)
  }
}))
vi.mock('@/application/sync/media-download-queue', () => ({
  kickMediaDownloadQueue: (...args: unknown[]) => kickDownloadMock(...args)
}))

import { runMediaRefPullRound } from '@/application/sync/media-byte-sync-pull'

const OWNER = '00000000-0000-4000-8000-000000000101'

describe('media-byte-sync-pull', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getSyncPrefsMock.mockResolvedValue({ enabled: true })
    pullMock.mockResolvedValue({
      refs: [
        {
          ownerId: OWNER,
          memoryItemId: '00000000-0000-4000-8000-000000000201',
          sha256: 'b'.repeat(64),
          sourceUrl: 'https://cdn.example/a.png',
          alt: '',
          width: 100,
          height: 80,
          mimeType: 'image/webp',
          byteSize: 1200,
          encodedKind: 'webp',
          isAnimated: false,
          hasAlpha: false,
          originalByteSize: 1200,
          originalMimeType: 'image/png',
          updatedAt: '2026-12-24T08:00:00.000Z'
        }
      ]
    })
    upsertMock.mockResolvedValue('written')
  })

  it('下拉成功写入 cloud_pending 并推进水位', async () => {
    await runMediaRefPullRound(OWNER)
    expect(upsertMock).toHaveBeenCalled()
    expect(patchMock).toHaveBeenCalledWith(
      expect.objectContaining({ mediaRefLastPulledAt: '2026-12-24T08:00:00.000Z' })
    )
    expect(kickDownloadMock).toHaveBeenCalled()
  })
})
