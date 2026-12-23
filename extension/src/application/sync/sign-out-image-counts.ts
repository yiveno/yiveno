/**
 * 退出登录图片三计数（H 批）：pending / localProfile / unpreservable。
 * cloud_pending 不计入任一桶；已 fully synced 的账号桶图不计入。
 */

import type {
  MemoryMediaBlobRecord,
  MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'
import { isCloudMediaPullRefStatus } from '@/infrastructure/indexeddb/memory-media-types'

export type SignOutImageBucketCounts = {
  /** 账号桶活摘录 ready、可上云、未传完（distinct sha256） */
  pendingImageCount: number
  /**
   * 账号桶 ready、路径已开同步且 Pro/配额/死信允许，仅缺图片隐私 ack v7。
   * 退出分支归入账号 pending（可同步后退出）；不计入 localOnly 的 unpreservable。
   */
  imagePrivacyBlockedImageCount: number
  /** localProfile 桶 ready distinct；恒 localOnly */
  localProfileImageCount: number
  /** 账号桶 ready 但因未开同步 / 配额 / 非 Pro / 死信等无法云保全（不含仅缺图片 ack） */
  unpreservableImageCount: number
}

type CountSignOutImageBucketsInput = {
  accountOwnerId: string | null
  localProfileOwnerId: string
  sameOwnerAsLocal: boolean
  /** 各 owner 下活摘录（text_excerpt、deletedAt == null）的 item id 列表 */
  accountLiveExcerptItems: ReadonlyArray<{ ownerId: string; id: string }>
  localProfileLiveExcerptItems: ReadonlyArray<{ ownerId: string; id: string }>
  refsByOwnerId: ReadonlyMap<string, readonly MemoryMediaRefRecord[]>
  blobsByOwnerId: ReadonlyMap<string, readonly MemoryMediaBlobRecord[]>
  signedIn: boolean
  syncEnabled: boolean
  imagePrivacyAcked: boolean
  proActive: boolean
  quotaBlocked: boolean
  deadLetterKeys: ReadonlySet<string>
}

function blobFullySynced(blob: MemoryMediaBlobRecord): boolean {
  return blob.cloudUploadedWebAt != null && blob.cloudUploadedOrigAt != null
}

function shaBlockedByDeadLetter(sha256: string, deadLetterKeys: ReadonlySet<string>): boolean {
  return deadLetterKeys.has(`${sha256}:web`) || deadLetterKeys.has(`${sha256}:orig`)
}

function collectReadyDistinctShaForItems(
  items: ReadonlyArray<{ ownerId: string; id: string }>,
  refsByOwnerId: ReadonlyMap<string, readonly MemoryMediaRefRecord[]>
): Set<string> {
  const shas = new Set<string>()
  for (const item of items) {
    const refs = refsByOwnerId.get(item.ownerId) ?? []
    for (const ref of refs) {
      if (ref.memoryItemId !== item.id || ref.deletedAt != null) {
        continue
      }
      if (isCloudMediaPullRefStatus(ref.status)) {
        continue
      }
      if (ref.status === 'ready' && ref.blobSha256) {
        shas.add(ref.blobSha256)
      }
    }
  }
  return shas
}

function accountImagePreservableByCloud(input: CountSignOutImageBucketsInput): boolean {
  return (
    input.signedIn &&
    input.syncEnabled &&
    input.imagePrivacyAcked &&
    input.proActive &&
    !input.quotaBlocked
  )
}

/**
 * 只读聚合三计数；`readyImageCount`（deprecated）= 三者之和（调用方填入 GET_SYNC_STATUS）。
 */
export function countSignOutImageBuckets(
  input: CountSignOutImageBucketsInput
): SignOutImageBucketCounts {
  let localProfileImageCount = 0
  if (!input.sameOwnerAsLocal && input.localProfileLiveExcerptItems.length > 0) {
    localProfileImageCount = collectReadyDistinctShaForItems(
      input.localProfileLiveExcerptItems,
      input.refsByOwnerId
    ).size
  }

  let pendingImageCount = 0
  let imagePrivacyBlockedImageCount = 0
  let unpreservableImageCount = 0

  if (input.accountOwnerId && input.accountLiveExcerptItems.length > 0) {
    const accountBlobs = input.blobsByOwnerId.get(input.accountOwnerId) ?? []
    const blobsBySha = new Map(accountBlobs.map(b => [b.sha256, b]))
    const accountShas = collectReadyDistinctShaForItems(
      input.accountLiveExcerptItems,
      input.refsByOwnerId
    )
    for (const sha of accountShas) {
      const blob = blobsBySha.get(sha)
      if (!blob || blob.bytesLocalPending) {
        continue
      }
      if (blobFullySynced(blob)) {
        continue
      }
      if (shaBlockedByDeadLetter(sha, input.deadLetterKeys)) {
        unpreservableImageCount += 1
        continue
      }
      if (accountImagePreservableByCloud(input)) {
        pendingImageCount += 1
        continue
      }
      const blockedOnlyByImagePrivacy =
        input.signedIn &&
        input.syncEnabled &&
        input.proActive &&
        !input.quotaBlocked &&
        !input.imagePrivacyAcked
      if (blockedOnlyByImagePrivacy) {
        imagePrivacyBlockedImageCount += 1
        continue
      }
      unpreservableImageCount += 1
    }
  }

  return {
    pendingImageCount,
    imagePrivacyBlockedImageCount,
    localProfileImageCount,
    unpreservableImageCount
  }
}
