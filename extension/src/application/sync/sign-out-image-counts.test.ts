import { describe, expect, it } from 'vitest'

import { countSignOutImageBuckets } from '@/application/sync/sign-out-image-counts'
import type {
  MemoryMediaBlobRecord,
  MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'

const ACCOUNT = '11111111-1111-4111-8111-111111111111'
const LOCAL = '22222222-2222-4222-8222-222222222222'
const ITEM_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ITEM_L = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const SHA_P = 'a'.repeat(64)
const SHA_U = 'b'.repeat(64)
const SHA_LP = 'c'.repeat(64)

function ref(
  ownerId: string,
  memoryItemId: string,
  sha: string,
  status: MemoryMediaRefRecord['status'] = 'ready'
): MemoryMediaRefRecord {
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
    status,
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

function blob(ownerId: string, sha: string, synced: boolean): MemoryMediaBlobRecord {
  const at = synced ? '2026-01-02T00:00:00.000Z' : null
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
    cloudUploadedWebAt: at,
    cloudUploadedOrigAt: at,
    bytes: new ArrayBuffer(10),
    thumbBytes: null
  }
}

describe('countSignOutImageBuckets', () => {
  it('cloud_pending 不计入任一桶', () => {
    const refs = new Map<string, MemoryMediaRefRecord[]>([
      [ACCOUNT, [ref(ACCOUNT, ITEM_A, SHA_P, 'cloud_pending')]]
    ])
    const blobs = new Map<string, MemoryMediaBlobRecord[]>([
      [ACCOUNT, [blob(ACCOUNT, SHA_P, false)]]
    ])
    const out = countSignOutImageBuckets({
      accountOwnerId: ACCOUNT,
      localProfileOwnerId: LOCAL,
      sameOwnerAsLocal: false,
      accountLiveExcerptItems: [{ ownerId: ACCOUNT, id: ITEM_A }],
      localProfileLiveExcerptItems: [],
      refsByOwnerId: refs,
      blobsByOwnerId: blobs,
      signedIn: true,
      syncEnabled: true,
      imagePrivacyAcked: true,
      proActive: true,
      quotaBlocked: false,
      deadLetterKeys: new Set()
    })
    expect(out).toEqual({
      pendingImageCount: 0,
      imagePrivacyBlockedImageCount: 0,
      localProfileImageCount: 0,
      unpreservableImageCount: 0
    })
  })

  it('账号 pending + localProfile + 未 ack 转 unpreservable', () => {
    const refs = new Map<string, MemoryMediaRefRecord[]>([
      [ACCOUNT, [ref(ACCOUNT, ITEM_A, SHA_P), ref(ACCOUNT, ITEM_A, SHA_U)]],
      [LOCAL, [ref(LOCAL, ITEM_L, SHA_LP)]]
    ])
    const blobs = new Map<string, MemoryMediaBlobRecord[]>([
      [ACCOUNT, [blob(ACCOUNT, SHA_P, false), blob(ACCOUNT, SHA_U, false)]],
      [LOCAL, [blob(LOCAL, SHA_LP, false)]]
    ])
    const pending = countSignOutImageBuckets({
      accountOwnerId: ACCOUNT,
      localProfileOwnerId: LOCAL,
      sameOwnerAsLocal: false,
      accountLiveExcerptItems: [{ ownerId: ACCOUNT, id: ITEM_A }],
      localProfileLiveExcerptItems: [{ ownerId: LOCAL, id: ITEM_L }],
      refsByOwnerId: refs,
      blobsByOwnerId: blobs,
      signedIn: true,
      syncEnabled: true,
      imagePrivacyAcked: true,
      proActive: true,
      quotaBlocked: false,
      deadLetterKeys: new Set()
    })
    expect(pending.pendingImageCount).toBe(2)
    expect(pending.localProfileImageCount).toBe(1)
    expect(pending.unpreservableImageCount).toBe(0)

    const blocked = countSignOutImageBuckets({
      accountOwnerId: ACCOUNT,
      localProfileOwnerId: LOCAL,
      sameOwnerAsLocal: false,
      accountLiveExcerptItems: [{ ownerId: ACCOUNT, id: ITEM_A }],
      localProfileLiveExcerptItems: [{ ownerId: LOCAL, id: ITEM_L }],
      refsByOwnerId: refs,
      blobsByOwnerId: blobs,
      signedIn: true,
      syncEnabled: true,
      imagePrivacyAcked: false,
      proActive: true,
      quotaBlocked: false,
      deadLetterKeys: new Set()
    })
    expect(blocked.pendingImageCount).toBe(0)
    expect(blocked.imagePrivacyBlockedImageCount).toBe(2)
    expect(blocked.unpreservableImageCount).toBe(0)
    expect(blocked.localProfileImageCount).toBe(1)
  })

  it('已同步账号图不计入三计数', () => {
    const refs = new Map<string, MemoryMediaRefRecord[]>([[ACCOUNT, [ref(ACCOUNT, ITEM_A, SHA_P)]]])
    const blobs = new Map<string, MemoryMediaBlobRecord[]>([
      [ACCOUNT, [blob(ACCOUNT, SHA_P, true)]]
    ])
    const out = countSignOutImageBuckets({
      accountOwnerId: ACCOUNT,
      localProfileOwnerId: LOCAL,
      sameOwnerAsLocal: false,
      accountLiveExcerptItems: [{ ownerId: ACCOUNT, id: ITEM_A }],
      localProfileLiveExcerptItems: [],
      refsByOwnerId: refs,
      blobsByOwnerId: blobs,
      signedIn: true,
      syncEnabled: true,
      imagePrivacyAcked: true,
      proActive: true,
      quotaBlocked: false,
      deadLetterKeys: new Set()
    })
    expect(out.pendingImageCount).toBe(0)
    expect(out.unpreservableImageCount).toBe(0)
  })
})
