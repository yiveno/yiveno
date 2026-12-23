/**
 * 图片字节隐私 ack v7：计数、退出分支、ACK 踢队列。
 */

import { describe, expect, it, vi } from 'vitest'

import { countSignOutImageBuckets } from '@/application/sync/sign-out-image-counts'
import { handleAckPrivacyNotice } from '@/background/handlers/account-vault-handlers'
import type {
  MemoryMediaBlobRecord,
  MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'
import { sumSignOutImageCounts } from '@/pages/settings/resolve-sign-out-dialog-branch'

const kickUploadMock = vi.hoisted(() => vi.fn())
const kickDownloadMock = vi.hoisted(() => vi.fn())
const ackPersistMock = vi.hoisted(() =>
  vi.fn(async () => ({
    noticeAckedVersion: 7,
    noticeAckedAt: '2026-12-24T00:00:00.000Z'
  }))
)

vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  ackCurrentPrivacyNotice: ackPersistMock
}))

vi.mock('@/application/sync/privacy-ack-media-kick', () => ({
  kickMediaByteQueuesAfterImagePrivacyAck: () => {
    kickUploadMock()
    kickDownloadMock()
  }
}))

vi.mock('@/infrastructure/logging/flow-log', () => ({
  flowStart: () => 0,
  flowOk: vi.fn(),
  flowFail: vi.fn()
}))

const ACCOUNT = '11111111-1111-4111-8111-111111111111'
const LOCAL = '22222222-2222-4222-8222-222222222222'
const ITEM_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const SHA = 'a'.repeat(64)

function ref(ownerId: string, memoryItemId: string, sha: string): MemoryMediaRefRecord {
  return {
    id: `${ownerId}\0${memoryItemId}\0k`,
    ownerId,
    memoryItemId,
    refKey: 'k',
    sourceKind: 'markdown_image',
    sourceUrl: 'https://example.com/x.png',
    sourceUrlHash: 'h',
    urlLooksSigned: false,
    alt: '',
    status: 'ready',
    blobSha256: sha,
    failureCode: null,
    firstFrameOnly: false,
    attemptCount: 0,
    lastAttemptAt: null,
    nextRetryAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
}

function blob(ownerId: string, sha: string): MemoryMediaBlobRecord {
  return {
    id: `${ownerId}\0${sha}`,
    ownerId,
    sha256: sha,
    mimeType: 'image/webp',
    byteSize: 10,
    width: 1,
    height: 1,
    originalByteSize: 10,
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
    cloudUploadedWebAt: null,
    cloudUploadedOrigAt: null,
    bytes: new ArrayBuffer(10),
    thumbBytes: null
  }
}

describe('image-sync-privacy-ack', () => {
  it('ACK_PRIVACY_NOTICE：先持久化 ack，再踢队列', async () => {
    kickUploadMock.mockClear()
    kickDownloadMock.mockClear()
    ackPersistMock.mockClear()
    const response = await handleAckPrivacyNotice()
    expect(ackPersistMock).toHaveBeenCalledOnce()
    expect(response.ok).toBe(true)
    if (response.ok) {
      expect(response.imagePrivacyNoticeAcked).toBe(true)
    }
    expect(kickUploadMock).toHaveBeenCalledOnce()
    expect(kickDownloadMock).toHaveBeenCalledOnce()
  })

  it('持久化失败时不踢队列', async () => {
    kickUploadMock.mockClear()
    ackPersistMock.mockRejectedValueOnce(new Error('storage-set-fail'))
    const response = await handleAckPrivacyNotice()
    expect(response.ok).toBe(false)
    if (!response.ok) {
      expect(response.errorCode).toBe('PRIVACY_ACK_FAILED')
    }
    expect(kickUploadMock).not.toHaveBeenCalled()
  })

  it('缺 ack 时 ready 图计入 privacyBlocked；三计数守恒', () => {
    const buckets = countSignOutImageBuckets({
      accountOwnerId: ACCOUNT,
      localProfileOwnerId: LOCAL,
      sameOwnerAsLocal: false,
      accountLiveExcerptItems: [{ ownerId: ACCOUNT, id: ITEM_A }],
      localProfileLiveExcerptItems: [],
      refsByOwnerId: new Map([[ACCOUNT, [ref(ACCOUNT, ITEM_A, SHA)]]]),
      blobsByOwnerId: new Map([[ACCOUNT, [blob(ACCOUNT, SHA)]]]),
      signedIn: true,
      syncEnabled: true,
      imagePrivacyAcked: false,
      proActive: true,
      quotaBlocked: false,
      deadLetterKeys: new Set()
    })
    expect(buckets.imagePrivacyBlockedImageCount).toBe(1)
    expect(buckets.unpreservableImageCount).toBe(0)
    expect(buckets.pendingImageCount).toBe(0)
    expect(sumSignOutImageCounts(buckets)).toBe(1)
  })
})
