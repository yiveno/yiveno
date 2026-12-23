/**
 * 媒体字节同步状态聚合（GET_SYNC_STATUS / 同步状态面）。
 */

import type {
  MemoryMediaBlobRecord,
  MemoryMediaRefRecord
} from '@/infrastructure/indexeddb/memory-media-types'

export type MediaByteSyncBlockCode =
  'IMAGE_PRIVACY_NOT_ACKED' | 'SYNC_DISABLED' | 'MEDIA_QUOTA_EXCEEDED' | null

export type MediaByteSyncSurface = {
  /** 本机 ready 图，未满足云传条件（未登录 / 未开同步 / 未 ack 图片等） */
  localOnlyCount: number
  pendingUploadCount: number
  uploadingCount: number
  syncedCount: number
  failedCount: number
  blockCode: MediaByteSyncBlockCode
}

type SummarizeInput = {
  refs: readonly MemoryMediaRefRecord[]
  blobs: readonly MemoryMediaBlobRecord[]
  imagePrivacyAcked: boolean
  syncEnabled: boolean
  signedIn: boolean
  quotaBlocked: boolean
  /** 当前队列正在传的 sha256 集合 */
  uploadingSha256: ReadonlySet<string>
  deadLetterKeys: ReadonlySet<string>
}

function blobFullySynced(blob: MemoryMediaBlobRecord): boolean {
  return blob.cloudUploadedWebAt != null && blob.cloudUploadedOrigAt != null
}

function blobNeedsOrigOnly(blob: MemoryMediaBlobRecord): boolean {
  return blob.cloudUploadedWebAt != null && blob.cloudUploadedOrigAt == null
}

export function summarizeMediaByteSyncSurface(input: SummarizeInput): MediaByteSyncSurface {
  const out: MediaByteSyncSurface = {
    localOnlyCount: 0,
    pendingUploadCount: 0,
    uploadingCount: 0,
    syncedCount: 0,
    failedCount: 0,
    blockCode: null
  }

  if (!input.signedIn || !input.syncEnabled) {
    out.blockCode = 'SYNC_DISABLED'
  } else if (!input.imagePrivacyAcked) {
    out.blockCode = 'IMAGE_PRIVACY_NOT_ACKED'
  } else if (input.quotaBlocked) {
    out.blockCode = 'MEDIA_QUOTA_EXCEEDED'
  }

  const readyRefs = input.refs.filter(
    r => r.status === 'ready' && r.blobSha256 && r.deletedAt == null
  )
  const blobsBySha = new Map(input.blobs.map(b => [b.sha256, b]))

  const seenSha = new Set<string>()
  for (const ref of readyRefs) {
    const sha = ref.blobSha256!
    if (seenSha.has(sha)) {
      continue
    }
    seenSha.add(sha)
    const blob = blobsBySha.get(sha)
    if (!blob) {
      continue
    }
  }

  for (const sha of seenSha) {
    const blob = blobsBySha.get(sha)!
    const webDead = input.deadLetterKeys.has(`${sha}:web`)
    const origDead = input.deadLetterKeys.has(`${sha}:orig`)
    if (webDead || origDead) {
      out.failedCount += 1
      continue
    }
    if (input.uploadingSha256.has(sha)) {
      out.uploadingCount += 1
      continue
    }
    if (blobFullySynced(blob)) {
      out.syncedCount += 1
      continue
    }
    if (out.blockCode === 'IMAGE_PRIVACY_NOT_ACKED' || out.blockCode === 'SYNC_DISABLED') {
      out.localOnlyCount += 1
      continue
    }
    if (out.blockCode === 'MEDIA_QUOTA_EXCEEDED') {
      out.localOnlyCount += 1
      continue
    }
    if (blob.cloudUploadedWebAt == null || blobNeedsOrigOnly(blob)) {
      out.pendingUploadCount += 1
    }
  }

  return out
}
